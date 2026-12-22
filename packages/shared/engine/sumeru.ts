/** 须弥渡：固定步长重放输入，客户端从不提供伤害、奖励或随机结果。 */
import { eyeValue, SPIRIT_POOL } from './spiritEyeRules';
import raw from '../config/sumeru.json';
import type { PlayerState, RealmId } from '../types/player';
import type { PetSpecies } from '../types/pet';
import type { BattleSeed } from '../types/combat';
import { REALMS } from './config';
import { computeCombatStats } from './stats';
import { getPetPanel } from './petStats';
import { petForm, petRealm } from './petConfig';
import { petV3Node, petV3OwnerNode } from './petV3';
import { clonePlayerState } from './state';
import { addItem } from './inventory';
import { getMapDayKey } from './stamina';
import { keyedUniform, isValidRngKeyPart } from './prng';
import { rejectAction, succeedAction } from './action';
import { deepFreeze } from './configValidate';

export const SUMERU = deepFreeze(raw);
export type SumeruBossId = 'jiao' | 'hou';
export type SumeruCommand = {type:'start';bossId:SumeruBossId;petIds:number[];serial:number}
  | {type:'finish';runId:number;hits:number[];elapsedMs:number};
export interface SumeruPet {petId:number;speciesId:PetSpecies;bloodStage:1|2|3|4;name:string;health:number;damage:number;intervalMs:number}
export interface SumeruFormation {autoPerSecond?:number;health:number;swordDamage:number;petDps:number;pets:SumeruPet[]}
export interface SumeruSession {rulesVersion?:2|3|4|5;runId:number;bossId:SumeruBossId;dayKey:number;startedAtMs:number;pattern:number[];formation:SumeruFormation}
export interface SumeruBattle {
  elapsedMs:number;bossHp:number;guardHp:number;playerDamage:number;petDamage:number;
  combo:number;maxCombo:number;perfect:number;good:number;miss:number;frenzyMs:number;roarMs:number;
  zone:number;cursor:number;tickets:number;result:'running'|'victory'|'defeat'|'timeout'|'withdraw';
  autoHits?:number;
  lastJudge:'perfect'|'good'|'miss'|null;lastHitMs:number;
}
export interface SumeruReceipt {rulesVersion?:4|5;runId:number;bossId:SumeruBossId;dayKey:number;rewardId:string;quantity:number;battle:SumeruBattle}
export interface SumeruState {version:1;serial:number;used:Partial<Record<SumeruBossId,number>>;session:SumeruSession|null;receipt:SumeruReceipt|null}
export const sumeruState = (p:PlayerState):SumeruState => p.sumeru ?? {version:1,serial:0,used:{},session:null,receipt:null};
export const sumeruBoss = (id:string) => SUMERU.bosses.find(b=>b.id===id);
// 开战后继续使用该场原有的血量、判定和咆哮，旧战报的伤害占比也以原血量为准。
export function sumeruSessionBoss({bossId,rulesVersion}: Pick<SumeruSession,'bossId'|'rulesVersion'>) {
  const boss = sumeruBoss(bossId)!;
  if (rulesVersion === 5) return boss;
  if (rulesVersion === 4) return {...boss, ...SUMERU.v4[bossId]};
  const timing = rulesVersion === 3 ? {} : rulesVersion === 2 ? SUMERU.previousRules[bossId] : SUMERU.legacyRules[bossId];
  return {...boss, ...SUMERU.preV2[bossId], ...timing};
}
export const sumeruReceiptBoss = (r: SumeruReceipt) => sumeruSessionBoss({bossId:r.bossId,rulesVersion:r.rulesVersion ?? 3});
export const sumeruTicket = (id:string) => SUMERU.tickets.find(t=>t.id===id);
const rank=(id:string)=>REALMS.findIndex(r=>r.id===id);
export const visibleSumeruBosses = (realm:RealmId) => SUMERU.bosses.filter(b=>rank(realm)>=rank(b.realmId));
export function eligibleSumeruPets(p:PlayerState) {
  return (p.pets?.owned??[]).filter(pet=>pet.v3 ? pet.v3.node<=petV3OwnerNode(p.realm) : rank(petRealm(pet))<=rank(p.realm.realmId));
}
export function sumeruFormation(p:PlayerState,ids:readonly number[]):SumeruFormation {
  const owner=computeCombatStats(p),tune=SUMERU.formation;
  const pets=ids.flatMap(id=>{
    const pet=eligibleSumeruPets(p).find(pet=>pet.petId===id);if(!pet)return [];
    const stats=getPetPanel(pet);
    return [{petId:id,speciesId:pet.speciesId,bloodStage:pet.bloodStage,name:pet.nickname||petForm(pet.speciesId,pet.bloodStage).formName,
      health:Math.max(1,Math.round(stats.health)),damage:Math.max(1,Math.round(stats.attack+stats.spirit*tune.petSpiritWeight)),
      intervalMs:Math.max(tune.petMinIntervalMs,Math.round(tune.petBaseIntervalMs-Math.min(tune.petSpeedCap,stats.speed)*tune.petSpeedMs))}];
  });
  const petDps=Math.round(pets.reduce((sum,pet)=>sum+pet.damage*1000/pet.intervalMs,0));
  const autoPerSecond=eyeValue(p,'beast');
  return {...(autoPerSecond?{autoPerSecond}:{}),health:Math.max(1,Math.round(owner.health+pets.reduce((sum,pet)=>sum+pet.health,0)*tune.petHealthWeight)),
    swordDamage:Math.max(1,Math.round((owner.attack+owner.spirit*tune.ownerSpiritWeight)*tune.ownerSwordMultiplier+petDps*tune.petSwordWeight)),petDps,pets};
}
export function sumeruCursor(bossId:SumeruBossId,ms:number,rulesVersion=5) {
  const speed=rulesVersion>=3?sumeruBoss(bossId)!.cursorSpeed:rulesVersion===2?SUMERU.previousRules[bossId].cursorSpeed:SUMERU.legacyRules[bossId].cursorSpeed;
  const phase=(6+speed*ms/1000)%192;
  return 2+(phase<=96?phase:192-phase);
}
/** Replays a bounded intent stream. Simulation time is supplied, never read from a clock. */
export function simulateSumeru(session:SumeruSession,hits:readonly number[],elapsedMs:number,withdraw=false):SumeruBattle {
  const boss=sumeruSessionBoss(session);
  const f=session.formation,step=SUMERU.stepMs,tune=SUMERU.strike;
  const b:SumeruBattle={elapsedMs:0,bossHp:boss.hp,guardHp:f.health,playerDamage:0,petDamage:0,combo:0,maxCombo:0,
    perfect:0,good:0,miss:0,frenzyMs:0,roarMs:0,zone:68,cursor:8,tickets:0,result:'running',lastJudge:null,lastHitMs:-1000};
  let hitIndex=0,zoneIndex=0,autoWork=0;
  const timers=f.pets.map((_,i)=>i*100);
  const damage=(amount:number,player:boolean)=>{
    const actual=Math.min(b.bossHp,Math.max(0,Math.round(amount)));b.bossHp-=actual;
    if(player)b.playerDamage+=actual;else b.petDamage+=actual;
    b.tickets=Math.min(10,Math.floor((boss.hp-b.bossHp)*10/boss.hp));
    if(!b.bossHp)b.result='victory';
  };
  const end=Math.min(boss.durationMs,Math.max(0,Math.floor(elapsedMs/step)*step));
  for(let ms=step;ms<=end&&b.result==='running';ms+=step){
    b.elapsedMs=ms;b.cursor=sumeruCursor(session.bossId,ms,session.rulesVersion??1);b.frenzyMs=Math.max(0,b.frenzyMs-step);
    while(hitIndex<hits.length&&hits[hitIndex]<=ms){
      const at=hits[hitIndex++];
      if(at!==ms||at-b.lastHitMs<SUMERU.strikeCooldownMs)continue;
      b.lastHitMs=at;autoWork=0;
      const distance=Math.abs(b.cursor-b.zone);
      if(distance<=boss.perfectWidth/2+tune.hitTolerance){
        b.perfect++;b.combo++;b.lastJudge='perfect';
        damage(f.swordDamage*tune.perfectMultiplier*Math.min(tune.perfectComboCap,1+(b.combo-1)*tune.perfectComboStep),true);
        b.frenzyMs=SUMERU.frenzyMs;b.roarMs=Math.max(0,b.roarMs-SUMERU.staggerMs);
      }else if(distance<=boss.goodWidth/2+tune.hitTolerance){
        b.good++;b.combo++;b.lastJudge='good';damage(f.swordDamage*tune.goodMultiplier*Math.min(tune.goodComboCap,1+(b.combo-1)*tune.goodComboStep),true);
      }else{
        b.miss++;b.combo=0;b.lastJudge='miss';b.guardHp=Math.max(0,b.guardHp-Math.round(boss.roarDamage*(session.rulesVersion?tune.missRoarFraction:SUMERU.legacyRules.missRoarFraction)));
      }
      b.maxCombo=Math.max(b.maxCombo,b.combo);
      if(b.lastJudge!=='miss'){const fraction=session.pattern[zoneIndex++%session.pattern.length]/10000;b.zone=b.cursor<50?58+fraction*24:18+fraction*24;}
      if(!b.guardHp&&b.result==='running')b.result='defeat';
    }
    if(b.result!=='running')break;
    // 手动出剑的冷却期内不叠加自动攻击。累计毫秒余量，保证每秒正好命中指定次数。
    if(f.autoPerSecond && ms-b.lastHitMs>SUMERU.strikeCooldownMs){
      autoWork+=step*f.autoPerSecond;
      if(autoWork>=1000){
        autoWork-=1000;
        b.autoHits=(b.autoHits??0)+1;
        damage(f.swordDamage,true);
        if(!b.bossHp)break;
      }
    }
    f.pets.forEach((pet,i)=>{
      timers[i]+=step*(b.frenzyMs>0?tune.frenzySpeed:1);
      if(timers[i]>=pet.intervalMs){timers[i]-=pet.intervalMs;damage(pet.damage,false);}
    });
    if(b.result!=='running')break;
    b.roarMs+=step;
    if(b.roarMs>=boss.roarIntervalMs){b.roarMs-=boss.roarIntervalMs;b.guardHp=Math.max(0,b.guardHp-boss.roarDamage);if(!b.guardHp)b.result='defeat';}
  }
  if(b.result==='running'&&end===boss.durationMs)b.result='timeout';
  if(b.result==='running'&&withdraw)b.result='withdraw';
  return b;
}
const uint=(v:unknown,max=Number.MAX_SAFE_INTEGER):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=max;
const rec=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
export function validSumeruState(value:unknown):value is SumeruState|undefined {
  if(value===undefined)return true;
  if(!rec(value)||value.version!==1||!uint(value.serial)||!rec(value.used)||Object.entries(value.used).some(([k,v])=>!sumeruBoss(k)||!uint(v,0xffffffff)))return false;
  if(value.session!==null){
    const s=value.session as SumeruSession;
    if(!rec(s)||(s.rulesVersion!==undefined&&s.rulesVersion!==2&&s.rulesVersion!==3&&s.rulesVersion!==4&&s.rulesVersion!==5)||!uint(s.runId)||s.runId!==value.serial||!sumeruBoss(s.bossId)||!uint(s.dayKey,0xffffffff)||value.used[s.bossId]!==s.dayKey||!uint(s.startedAtMs)||
      !Array.isArray(s.pattern)||s.pattern.length!==192||s.pattern.some(n=>!uint(n,9999))||!rec(s.formation))return false;
    const f=s.formation;
    if(f.autoPerSecond!==undefined&&!uint(f.autoPerSecond,SPIRIT_POOL.eyes.beast.values.length))return false;
    if(!uint(f.health,1e12)||f.health<1||!uint(f.swordDamage,1e12)||f.swordDamage<1||!uint(f.petDps,1e12)||!Array.isArray(f.pets)||f.pets.length>9)return false;
    if(f.pets.some(p=>!rec(p)||!uint(p.petId)||p.petId<1||!['wolf','snake','ape','tiger','turtle','peng'].includes(p.speciesId)||!uint(p.bloodStage,4)||p.bloodStage<1||typeof p.name!=='string'||!uint(p.health,1e12)||!uint(p.damage,1e12)||!uint(p.intervalMs,1500)||p.intervalMs<600)||new Set(f.pets.map(p=>p.petId)).size!==f.pets.length)return false;
  }
  if(value.receipt!==null){
    const r=value.receipt as SumeruReceipt;
    if(!rec(r)||(r.rulesVersion!==undefined&&r.rulesVersion!==4&&r.rulesVersion!==5)||!uint(r.runId)||r.runId>value.serial||!sumeruBoss(r.bossId)||!uint(r.dayKey,0xffffffff)||r.rewardId!==sumeruBoss(r.bossId)!.rewardId||!uint(r.quantity,10)||!rec(r.battle))return false;
    const b=r.battle,boss=sumeruReceiptBoss(r);
    if(b.autoHits!==undefined&&!uint(b.autoHits,boss.durationMs*SPIRIT_POOL.eyes.beast.values.length/1000))return false;
    if(!uint(b.elapsedMs,boss.durationMs)||!uint(b.bossHp,boss.hp)||!uint(b.guardHp,1e12)||!uint(b.playerDamage,boss.hp)||!uint(b.petDamage,boss.hp)||b.playerDamage+b.petDamage!==boss.hp-b.bossHp||!['victory','defeat','timeout','withdraw'].includes(b.result)||r.quantity!==Math.floor((boss.hp-b.bossHp)*10/boss.hp))return false;
    if(typeof b.cursor!=='number'||!Number.isFinite(b.cursor)||b.cursor<2||b.cursor>98||typeof b.zone!=='number'||!Number.isFinite(b.zone)||b.zone<18||b.zone>82||!Number.isInteger(b.lastHitMs)||b.lastHitMs < -1000||b.lastHitMs>b.elapsedMs||![null,'perfect','good','miss'].includes(b.lastJudge)||b.tickets!==r.quantity||(b.result==='victory')!==(b.bossHp===0)||(b.result==='defeat'&&b.guardHp!==0)||(b.result==='timeout'&&b.elapsedMs!==boss.durationMs))return false;
    if(['combo','maxCombo','perfect','good','miss','frenzyMs','roarMs','tickets'].some(k=>!uint(b[k as keyof SumeruBattle],100000)))return false;
  }
  return true;
}
export function executeSumeru(p:PlayerState,c:SumeruCommand,seed:BattleSeed,nowMs?:number) {
  if(!validSumeruState(p.sumeru))return rejectAction(p,'sumeru_invalid');
  if(!uint(nowMs))return rejectAction(p,'sumeru_clock');
  const old=sumeruState(p);
  if(c.type==='start'){
    const boss=sumeruBoss(c.bossId);
    if(!boss||!visibleSumeruBosses(p.realm.realmId).some(b=>b.id===boss.id))return rejectAction(p,'sumeru_realm');
    if(old.session)return rejectAction(p,'sumeru_active');
    const day=getMapDayKey(Math.floor(nowMs/1000));
    if((old.used[c.bossId]??-1)>=day)return rejectAction(p,'sumeru_daily');
    if(c.serial!==old.serial+1||!uint(c.serial)||c.serial<1)return rejectAction(p,'sumeru_stale');
    if(!Array.isArray(c.petIds)||c.petIds.length>9||new Set(c.petIds).size!==c.petIds.length||c.petIds.some(id=>!eligibleSumeruPets(p).some(pet=>pet.petId===id)))return rejectAction(p,'sumeru_pets');
    if(!seed||!isValidRngKeyPart(seed.keyLow)||!isValidRngKeyPart(seed.keyHigh))return rejectAction(p,'invalid_seed');
    const session:SumeruSession={rulesVersion:5,runId:c.serial,bossId:c.bossId,dayKey:day,startedAtMs:nowMs+SUMERU.countdownMs,
      pattern:Array.from({length:192},(_,i)=>Math.floor(keyedUniform(seed.keyLow,seed.keyHigh,i)*10000)),formation:sumeruFormation(p,c.petIds)};
    const next=clonePlayerState(p);next.sumeru={version:1,serial:c.serial,used:{...old.used,[c.bossId]:day},session,receipt:old.receipt};
    return succeedAction(next,{source:'sumeru',type:'start',runId:session.runId});
  }
  const s=old.session;
  if(!s||c.runId!==s.runId)return rejectAction(p,'sumeru_stale');
  const boss=sumeruSessionBoss(s);
  if(!uint(c.elapsedMs,boss.durationMs)||c.elapsedMs%SUMERU.stepMs!==0||c.elapsedMs>Math.max(0,nowMs-s.startedAtMs)||!Array.isArray(c.hits)||c.hits.length>188||c.hits.some((ms,i)=>!uint(ms,boss.durationMs)||ms<SUMERU.stepMs||ms%SUMERU.stepMs!==0||ms>c.elapsedMs||(i>0&&ms-c.hits[i-1]<SUMERU.strikeCooldownMs)))return rejectAction(p,'sumeru_inputs');
  const battle=simulateSumeru(s,c.hits,c.elapsedMs,true);
  const receipt:SumeruReceipt={...(s.rulesVersion===4||s.rulesVersion===5?{rulesVersion:s.rulesVersion}:{}),runId:s.runId,bossId:s.bossId,dayKey:s.dayKey,rewardId:boss.rewardId,quantity:battle.tickets,battle};
  const awarded=battle.tickets?addItem(p,boss.rewardId,battle.tickets):succeedAction(clonePlayerState(p),undefined);
  if(!awarded.ok)return awarded;
  const next=awarded.nextState;next.sumeru={...old,used:{...old.used},session:null,receipt};
  return succeedAction(next,{source:'sumeru',type:'finish',...receipt});
}
