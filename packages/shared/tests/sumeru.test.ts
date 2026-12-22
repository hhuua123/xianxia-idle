import { describe,it,expect } from 'vitest';
import * as g from '../index';
const seed={keyLow:11,keyHigh:17},now=1800000000000;
function player(realm:g.RealmId='jindan',periodIndex=4){const p=g.createInitialPlayerState();p.realm={...p.realm,realmId:realm,periodIndex,layer:10};p.lifespan.base=g.getRealmConfig(realm).baseLifespan;return p;}
function begin(p=player(),bossId:g.SumeruBossId='jiao'){const r=g.executeSumeru(p,{type:'start',bossId,petIds:[],serial:g.sumeruState(p).serial+1},seed,now-3000);expect(r.ok).toBe(true);return r.nextState;}
function formationPlayer(realm:'jindan'|'yuanying',periodIndex:number){const p=player(realm,periodIndex),grade=realm==='jindan'?3:4;const node=Math.min(g.petV3OwnerNode(p.realm),g.PET_V3.gradeCaps[grade-1]);const owned:g.PetInstance[]=Array.from({length:9},(_,i)=>({petId:i+1,speciesId:g.PET_SPECIES[i%6],nickname:'',bloodStage:grade,periodIndex:0,progress:0,blood:0,paidEssence:0,aptitudes:{attack:0,health:0,accuracy:0,crit:0,physicalResist:0,magicResist:0},king:false,emperor:false,locked:false,v3:{...g.newPetV3Progress(grade,()=>.5),node}}));p.pets={owned,nextPetId:10,activePetId:null,pendingStarter:null,codex:[],claims:[],rewardEligible:{king:false,emperor:false},day:{key:0,rewardRealm:null,hunts:0,purchases:{}},pendingHuntWins:0,totalHuntWins:0,actionSerial:0};return p;}
function perfectRun(s:g.SumeruSession){const hits:number[]=[];let battle=g.simulateSumeru(s,[],0);for(let ms=20;ms<=45000;ms+=20){if(ms-(hits.at(-1)??-1000)>=240&&Math.abs(g.sumeruCursor(s.bossId,ms)-battle.zone)<2)hits.push(ms);battle=g.simulateSumeru(s,hits,ms);if(battle.result!=='running')break;}return {hits,battle};}
describe('须弥渡权威结算',()=>{
 it('入场三秒不占战斗时间且拒绝提前出剑结算',()=>{
 const r=g.executeSumeru(player(),{type:'start',bossId:'jiao',petIds:[],serial:1},seed,now);
 expect(r.ok).toBe(true);expect(r.nextState.sumeru!.session!.startedAtMs).toBe(now+3000);
 const c:g.SumeruCommand={type:'finish',runId:1,hits:[20],elapsedMs:20};
 expect(g.executeSumeru(r.nextState,c,seed,now+2999).reason).toBe('sumeru_inputs');
 expect(g.executeSumeru(r.nextState,c,seed,now+3020).ok).toBe(true);
 });

 it('旧场次按开战血量结算，战报不会按新血量重算',()=>{
   const p=begin();
   p.sumeru!.session!.rulesVersion=3;
   const end=g.executeSumeru(p,{type:'finish',runId:1,hits:[],elapsedMs:0},seed,now);
   expect(end.ok).toBe(true);
   const state=end.nextState.sumeru!;
   expect(g.validSumeruState(state)).toBe(true);
   expect(g.sumeruReceiptBoss(state.receipt!).hp).toBe(750000);
   expect(state.receipt!.battle.bossHp).toBe(750000);
   expect(g.validSumeruState({...state,receipt:{...state.receipt,rulesVersion:4}})).toBe(false);
 });

 it.each(['jiao','hou'] as const)('%s 第四版旧场次保留原生命与咆哮伤害，结算后可正常读档', bossId=>{
   const p=begin(player('yuanying'),bossId),s=p.sumeru!.session!;
   const latest=g.sumeruSessionBoss(s);
   s.rulesVersion=4;
   const prior=g.sumeruSessionBoss(s);
   expect(latest.hp).toBeGreaterThan(prior.hp);
   expect(latest.roarDamage).toBeGreaterThan(prior.roarDamage);
   const elapsedMs=prior.roarIntervalMs;
   const result=g.executeSumeru(p,{type:'finish',runId:1,hits:[],elapsedMs},seed,now+elapsedMs);
   expect(result.ok).toBe(true);
   const state=result.nextState.sumeru!;
   expect(state.receipt).toMatchObject({rulesVersion:4,battle:{bossHp:prior.hp,guardHp:s.formation.health-prior.roarDamage}});
   expect(g.validSumeruState(state)).toBe(true);
   expect(g.sumeruReceiptBoss(state.receipt!)).toEqual(prior);
 });

 it('第二版会话保留判定区与咆哮强度，第三版仅小幅提高难度',()=>{
 const s={...begin().sumeru!.session!,rulesVersion:3 as const};
 const previous={...s,rulesVersion:2 as const};
 expect(g.sumeruSessionBoss(previous).perfectWidth).toBe(13);
 expect(g.sumeruSessionBoss(s).perfectWidth).toBe(12);
 const old=g.simulateSumeru(previous,[],6000),current=g.simulateSumeru(s,[],6000);
 expect(old.guardHp-current.guardHp).toBe(120);
 });
 it('旧会话保留旧判定和反噬，新挑战使用第五版难度',()=>{
   const p=begin(),session=p.sumeru!.session!;expect(session.rulesVersion).toBe(5);
   delete session.rulesVersion;
   expect(g.validSumeruState(p.sumeru)).toBe(true);
   const old=g.simulateSumeru(session,[880],880);expect(old.lastJudge).toBe('perfect');
   expect(old.playerDamage).toBe(Math.round(session.formation.swordDamage*2.2));
   const next=g.simulateSumeru({...session,rulesVersion:2},[880],880);expect(next.lastJudge).toBe('good');
   const result=g.executeSumeru(p,{type:'finish',runId:session.runId,hits:[880],elapsedMs:880},seed,now+880);
   expect(result.ok).toBe(true);expect(result.nextState.sumeru!.receipt!.battle.perfect).toBe(1);
   expect(g.validSumeruState(result.nextState.sumeru)).toBe(true);
 });
 it('隐藏高境界目标，拒绝越级、无权威时间、重复宠物与不存在宠物',()=>{expect(g.visibleSumeruBosses('foundation')).toHaveLength(0);expect(g.visibleSumeruBosses('jindan').map(b=>b.id)).toEqual(['jiao']);const p=player();expect(g.executeSumeru(p,{type:'start',bossId:'hou',petIds:[],serial:1},seed,now).reason).toBe('sumeru_realm');expect(g.executeSumeru(p,{type:'start',bossId:'jiao',petIds:[],serial:1},seed).reason).toBe('sumeru_clock');for(const ids of [[1],[1,1],Array(10).fill(1)])expect(g.executeSumeru(p,{type:'start',bossId:'jiao',petIds:ids,serial:1},seed,now).reason).toBe('sumeru_pets');});
 it('开始即扣次，未完成会话跨日保留，结算不重复发奖，次日开放',()=>{const original=player(),before=structuredClone(original),p=begin(original);expect(original).toEqual(before);expect(g.validSumeruState(p.sumeru)).toBe(true);expect(p.sumeru!.used.jiao).toBe(g.getMapDayKey(now/1000));expect(g.executeSumeru(p,{type:'start',bossId:'jiao',petIds:[],serial:2},seed,now+86400000).reason).toBe('sumeru_active');const c:g.SumeruCommand={type:'finish',runId:1,hits:[],elapsedMs:45000};const r=g.executeSumeru(p,c,seed,now+45000);expect(r.ok).toBe(true);expect(g.validSumeruState(r.nextState.sumeru)).toBe(true);expect(g.executeSumeru(r.nextState,c,seed,now+45000).reason).toBe('sumeru_stale');expect(g.executeSumeru(r.nextState,{type:'start',bossId:'jiao',petIds:[],serial:2},seed,now+45000).reason).toBe('sumeru_daily');expect(g.executeSumeru(r.nextState,{type:'start',bossId:'jiao',petIds:[],serial:2},seed,now+86400000).ok).toBe(true);});
 it('拒绝未来时间、乱序、超频、不整步和过长输入；协议无扫荡或伤害字段',()=>{const p=begin();for(const [elapsedMs,hits] of [[1000,[]],[40,[40,20]],[40,[20,40]],[21,[]],[40,[21]]] as [number,number[]][]){expect(g.executeSumeru(p,{type:'finish',runId:1,hits,elapsedMs},seed,now+40).reason).toBe('sumeru_inputs');}expect(g.clientActionSchema.safeParse({kind:'sumeru',command:{type:'sweep',bossId:'jiao'}}).success).toBe(false);expect(g.clientActionSchema.safeParse({kind:'sumeru',command:{type:'finish',runId:1,hits:[],elapsedMs:0,damage:100}}).success).toBe(false);});
 it.each(['jiao','hou'] as const)('%s 每10%%一卷，击杀总共十卷，低于10%%无奖励',bossId=>{const p=begin(player('yuanying'),bossId),s=p.sumeru!.session!,boss=g.sumeruBoss(bossId)!;for(let n=0;n<=10;n++){s.formation={health:1e8,swordDamage:1,petDps:0,pets:[{petId:1,speciesId:'wolf',bloodStage:3,name:'测试',health:100,damage:Math.max(1,Math.round(boss.hp*n/10)),intervalMs:600}]};const r=g.executeSumeru(p,{type:'finish',runId:1,hits:[],elapsedMs:600},seed,now+600);expect(r.ok).toBe(true);expect(r.nextState.sumeru!.receipt!.quantity).toBe(n);expect(g.countUnlockedItem(r.nextState,boss.rewardId)).toBe(n);expect(g.validSumeruState(r.nextState.sumeru)).toBe(true);}});
 it('纳戒满原子失败保留会话，整理后重试只入账一次',()=>{const p=begin(),session=p.sumeru!.session!;session.formation={health:100000,swordDamage:1,petDps:0,pets:[{petId:1,speciesId:'wolf',bloodStage:3,name:'测试',health:100,damage:g.sumeruSessionBoss(session).hp/10,intervalMs:600}]};p.inventory=Array.from({length:g.ITEM_CONFIG.limits.maxEntries},(_,i)=>({instanceId:i+1,itemId:'healing_pill',quantity:1,locked:false,enhanceLevel:0}));p.inventoryNextId=p.inventory.length+1;const c:g.SumeruCommand={type:'finish',runId:1,hits:[],elapsedMs:600};const r=g.executeSumeru(p,c,seed,now+600);expect(r.reason).toBe('inventory_full');expect(r.nextState).toBe(p);expect(p.sumeru!.session).not.toBeNull();p.inventory.pop();const retried=g.executeSumeru(p,c,seed,now+600);expect(retried.ok).toBe(true);expect(g.countUnlockedItem(retried.nextState,'disciple_recruit_blue')).toBe(1);expect(g.executeSumeru(retried.nextState,c,seed,now+600).reason).toBe('sumeru_stale');});
 it('损坏快照不抛异常；完整战报必填字段及状态一致性',()=>{const p=begin(),bad=structuredClone(p.sumeru) as unknown as {session:{formation:{pets:unknown[]}}};bad.session.formation.pets=[null];expect(()=>g.validSumeruState(bad)).not.toThrow();expect(g.validSumeruState(bad)).toBe(false);const r=g.executeSumeru(p,{type:'finish',runId:1,hits:[],elapsedMs:0},seed,now);for(const key of ['zone','cursor','lastJudge','lastHitMs']){const broken=structuredClone(r.nextState.sumeru)!;delete (broken.receipt!.battle as unknown as Record<string,unknown>)[key];expect(g.validSumeruState(broken)).toBe(false);}expect(g.validSumeruState(undefined)).toBe(true);});
 it.each(['jindan','yuanying'] as const)('%s 标准九宠：金丹或元婴巅峰十层起可会心通关',realm=>{for(const period of [0,1,2,3,4]){const p=formationPlayer(realm,period),bossId=realm==='jindan'?'jiao':'hou';const r=g.executeSumeru(p,{type:'start',bossId,petIds:p.pets!.owned.map(p=>p.petId),serial:1},seed,now);expect(r.ok).toBe(true);const s=r.nextState.sumeru!.session!,{hits,battle}=perfectRun(s);expect(battle.result).toBe(period>=3?'victory':'timeout');expect(g.simulateSumeru(s,hits,battle.elapsedMs)).toEqual(battle);expect(g.simulateSumeru(s,[],45000).tickets).toBeLessThan(10);}});
});
