import {describe,it,expect} from 'vitest';
import * as g from '../index';
import {deepFreeze} from './deepFreeze';
const seed={keyLow:12,keyHigh:34};
function player(realm:g.RealmId='jindan',layer=10){
 let p=g.createInitialPlayerState();p.realm.realmId=realm;p.realm.layer=layer;p.realm.periodIndex=realm==='jindan'?2:0;p.lifespan.base=g.getRealmConfig(realm).baseLifespan;
 p=g.migrateCultivationRulesV2(g.migrateCultivationV3(p,1),1);p=g.applyDailyStaminaReset(p,100);
 for(const slot of g.EQUIPMENT_SLOT_IDS){p=g.addItem(p,`starter_${realm==='qi'?1:realm==='jindan'?3:2}_${slot}`).nextState;p=g.equipGear(p,p.inventory.at(-1)!.instanceId).nextState;}
 return g.addItem(p,'tower_token',50).nextState;
}
function clear(p:g.PlayerState,floors=12){for(let floor=1;floor<=floors;floor++){const r=g.challengeXuanlu(p,floor,g.getXuanluState(p).actionId+1,seed);expect(r.ok).toBe(true);expect(r.detail?.won,`floor ${floor}`).toBe(true);p=r.nextState;}return p;}
function winCount(p:g.PlayerState,floor:number){
 let won=0;
 for(let k=1;k<=40;k++){
  const report=g.runTeamBattle({allies:[g.createPlayerCombatUnit(p)],enemies:[g.createEnemyUnit(g.getXuanluEnemy(floor),0,{kind:'puppet'})]},{keyLow:k,keyHigh:34});
  if(report.winner==='player')won++;
 }
 return won;
}
function developed(realm:'foundation'|'jindan',period:number,enhance=0){
 let p=player(realm,10);p.realm.periodIndex=period;p=g.joinSect(p,'qingyun').nextState;
 for(const slot of g.EQUIPMENT_SLOT_IDS){p=g.addItem(p,`commerce_${realm}_${slot}`).nextState;p=g.equipGear(p,p.inventory.at(-1)!.instanceId).nextState;p.equipmentSlots[slot]!.enhanceLevel=enhance;}
 const tier=realm==='jindan'?'blue':'green',attack=`gf_qingyun_attack_${tier}${tier==='blue'?'_a':''}`;
 for(const id of [`gf_qingyun_origin_${tier}`,attack,`gf_qingyun_defense_${tier}`]){g.grantGongfa(p,id);p.skills.learned[id].level=9;p.sect.manuals[id].level=9;p.daoCodex.push(`${id}:${tier}`);}
 p=g.equipOriginSkill(p,`gf_qingyun_origin_${tier}`).nextState;p=g.setActiveSkillOrder(p,[attack]).nextState;return g.togglePassiveSkill(p,`gf_qingyun_defense_${tier}`).nextState;
}
describe('玄炉配置、准入和旧档',()=>{
 it('筑基初期可起步，十二层跨越筑基三期与金丹，金丹参考角色可全通',()=>{
  expect(g.XUANLU.floors.map(f=>f.floor)).toEqual(Array.from({length:12},(_,i)=>i+1));
  const first=g.challengeXuanlu(player('foundation',1),1,1,seed);expect(first.ok).toBe(true);expect(first.detail?.won).toBe(true);
  const p=clear(player());expect(g.getXuanluState(p).maxFloor).toBe(12);expect(g.validPlayerSaveState(p)).toBe(true);
 });
 it('难度随境界和层数增长，命中等概率不随强度倍率失真',()=>{
  expect(g.XUANLU.floors.map(f=>`${f.realmId}/${f.periodIndex}`)).toEqual(['foundation/0','foundation/0','foundation/0','foundation/1','foundation/1','foundation/1','foundation/2','foundation/2','foundation/2','jindan/0','jindan/0','jindan/1']);
  for(const f of g.XUANLU.floors){const stats=g.getXuanluEnemy(f.floor).stats,base=g.getRealmBaseAttributes(f);expect(stats.accuracy).toBe(base.accuracy);expect(stats.evade).toBe(base.evade);if(f.floor>1){const previous=g.getXuanluEnemy(f.floor-1).stats;expect(stats.health).toBeGreaterThan(previous.health);expect(stats.attack).toBeGreaterThan(previous.attack);}}
  for(const patch of [{realmId:'qi'},{periodIndex:5},{layer:11},{realmId:'foundation',periodIndex:0,layer:1},{scaleBp:1}]){
   const bad=JSON.parse(JSON.stringify(g.XUANLU));Object.assign(bad.floors[11],patch);expect(()=>g.validateXuanluConfig(bad)).toThrow();
  }
 });
 it('实际战斗覆盖成长门槛：初期起步、中后期推进、筑基培养角色无法轻松打穿金丹守尊',()=>{
  expect(winCount(player('foundation',1),1)).toBe(40);
  const early=player('foundation',10),mid=player('foundation',10),late=player('foundation',10);mid.realm.periodIndex=1;late.realm.periodIndex=2;
  expect(winCount(mid,6)).toBeGreaterThan(winCount(early,6));expect(winCount(late,9)).toBeGreaterThan(winCount(mid,9));
  expect(winCount(late,12)).toBe(0);
  const trained=developed('foundation',2,10);expect(g.validLoadoutState(trained)).toBe(true);expect(winCount(trained,12)).toBe(0);
  const golden=developed('jindan',1);expect(g.validLoadoutState(golden)).toBe(true);expect(winCount(golden,12)).toBeGreaterThanOrEqual(25);
 });
 it('旧档缺字段安全默认，云档准备不抹进度或旧玩法记录',()=>{
  const p=player();expect(p.trials.xuanlu).toBeUndefined();expect(g.getXuanluState(p).maxFloor).toBe(0);
  expect(g.validPlayerSaveState(p)).toBe(true);
  const next=clear(p,5),restored=g.prepareCloudPlayerSave(JSON.parse(JSON.stringify(next))).state;
  expect(restored.trials).toEqual(next.trials);expect(restored.worldLayer).toBe(next.worldLayer);expect(restored.reincarnationCount).toBe(next.reincarnationCount);
 });
 it('提难不回退旧筑基十二层记录，原已通关层仍可按每日规则扫荡',()=>{
  const cleared=clear(player()),old=player('foundation',10);old.trials.xuanlu=cleared.trials.xuanlu;
  const restored=g.prepareCloudPlayerSave(JSON.parse(JSON.stringify(old))).state;expect(g.validPlayerSaveState(restored)).toBe(true);expect(g.getXuanluState(restored).maxFloor).toBe(12);
  const swept=g.sweepXuanlu(restored,12,100,13,seed);expect(swept.ok).toBe(true);expect(g.getXuanluState(swept.nextState).maxFloor).toBe(12);expect(g.countUnlockedItem(swept.nextState,'tower_token')).toBe(38);
 });
 it('炼气不能挑战或扫荡，跳层、超层、旧actionId和伪造日期均拒绝',()=>{
  const qi=player('qi');expect(g.challengeXuanlu(qi,1,1,seed).reason).toBe('xuanlu_realm_required');expect(g.sweepXuanlu(qi,1,100,1,seed).reason).toBe('xuanlu_realm_required');
  const p=player();for(const floor of [0,2,13,1.5,NaN])expect(g.challengeXuanlu(p,floor,1,seed).nextState).toBe(p);
  expect(g.challengeXuanlu(p,1,0,seed).reason).toBe('xuanlu_stale_action');
  const cleared=clear(p,2);expect(g.challengeXuanlu(cleared,1,3,seed).reason).toBe('xuanlu_floor_order');
  expect(g.sweepXuanlu(cleared,2,101,3,seed).reason).toBe('xuanlu_day_mismatch');
 });
 it('非法版本、计数与回执拒绝，不接受半坏新状态',()=>{
  const p=clear(player(),1);
  for(const patch of [{version:2},{maxFloor:13},{actionId:NaN},{sweepDay:101},{lastReceipt:null}]){
   const bad=JSON.parse(JSON.stringify(p)) as g.PlayerState;Object.assign(bad.trials.xuanlu!,patch);expect(g.validXuanluState(bad)).toBe(false);expect(g.validPlayerSaveState(bad)).toBe(false);
  }
 });
});
describe('玄炉挑战与随机掉落',()=>{
 it('冻结输入，同状态同种子权威重放一致；胜利扣精力但不扣令，拒绝重复首通',()=>{
  const p=player();deepFreeze(p);const r=g.challengeXuanlu(p,1,1,seed);expect(r.ok).toBe(true);
  expect(r.detail?.report).toBeDefined();expect(r.nextState.stamina.current).toBe(p.stamina.current-1);expect(g.countUnlockedItem(r.nextState,'tower_token')).toBe(50);
  expect(g.replayAction(p,{kind:'world',command:{type:'xuanluChallenge',floor:1,actionId:1}},seed)).toEqual(r);
  expect(g.challengeXuanlu(r.nextState,1,1,seed).nextState).toBe(r.nextState);
  expect(g.validPlayerSaveState(r.nextState)).toBe(true);
 });
 it('失败扣一点精力，不进层不掉落，可以换新actionId重试',()=>{
  const p=player('foundation',1);p.age=p.lifespan.base;
  const r=g.challengeXuanlu(p,1,1,seed);expect(r.ok).toBe(true);expect(r.detail?.won).toBe(false);expect(r.detail?.reward.items).toEqual([]);
  expect(g.getXuanluState(r.nextState).maxFloor).toBe(0);expect(r.nextState.stamina.current).toBe(p.stamina.current-1);expect(g.challengeXuanlu(r.nextState,1,2,seed).ok).toBe(true);
 });
 it('精力不足拒绝；不同种子有不同随机材料，六种部位材料均能出现',()=>{
  const p=player(),seen=new Set<string>(),rewards=new Set<string>();
  for(let k=1;k<=180;k++){const r=g.challengeXuanlu(p,1,1,{keyLow:k,keyHigh:71});expect(r.ok).toBe(true);r.detail!.reward.items.forEach(i=>seen.add(i.itemId));rewards.add(JSON.stringify(r.detail!.reward));}
  expect(rewards.size).toBeGreaterThan(8);for(const id of g.XUANLU.coreItemIds)expect(seen.has(id)).toBe(true);
  p.stamina.current=0;p.stamina.reserve=0;expect(g.challengeXuanlu(p,1,1,seed).nextState).toBe(p);
 });
});
describe('玄炉每日一轮扫荡',()=>{
 it('全程逐层随机，按层扣令不扣精力，跨日再扫且永久进度保留',()=>{
  const p=clear(player(),5);deepFreeze(p);const r=g.sweepXuanlu(p,5,100,6,seed);expect(r.ok).toBe(true);
  expect(g.countUnlockedItem(r.nextState,'tower_token')).toBe(45);expect(r.nextState.stamina).toEqual(p.stamina);expect(g.getXuanluState(r.nextState).maxFloor).toBe(5);
  expect(g.replayAction(p,{kind:'world',command:{type:'xuanluSweep',floors:5,dayKey:100,actionId:6}},seed)).toEqual(r);
  expect(g.sweepXuanlu(r.nextState,1,100,7,seed).reason).toBe('xuanlu_swept');
  const tomorrow=g.applyDailyStaminaReset(JSON.parse(JSON.stringify(r.nextState)),101);expect(g.getXuanluState(tomorrow).maxFloor).toBe(5);expect(g.sweepXuanlu(tomorrow,5,101,7,seed).ok).toBe(true);
  expect(g.validPlayerSaveState(r.nextState)).toBe(true);
 });
 it('未通关、越层、令牌不足或锁定均整笔不变；扫一层也占用当天机会',()=>{
  const p=player();expect(g.sweepXuanlu(p,1,100,1,seed).reason).toBe('xuanlu_sweep_floor');const cleared=clear(p,2);
  expect(g.sweepXuanlu(cleared,3,100,3,seed).nextState).toBe(cleared);
  cleared.inventory.find(i=>i.itemId==='tower_token')!.locked=true;expect(g.sweepXuanlu(cleared,2,100,3,seed).nextState).toBe(cleared);
  cleared.inventory.find(i=>i.itemId==='tower_token')!.locked=false;
  const once=g.sweepXuanlu(cleared,1,100,3,seed);expect(once.ok).toBe(true);expect(g.sweepXuanlu(once.nextState,1,100,4,seed).reason).toBe('xuanlu_swept');
 });
 it('满包导致奖励入账失败时，令牌、当日资格、actionId一起回滚',()=>{
  const p=clear(player(),2);p.inventory=p.inventory.filter(i=>!g.XUANLU.coreItemIds.includes(i.itemId)&&!['yaogu_2','yaodan_2'].includes(i.itemId));
  const full=g.addItem(p,'gift_sword',500-p.inventory.length).nextState;deepFreeze(full);
  let failed=false;for(let k=1;k<=30;k++){const r=g.sweepXuanlu(full,2,100,3,{keyLow:k,keyHigh:88});if(!r.ok){expect(r.reason).toBe('inventory_full');expect(r.nextState).toBe(full);failed=true;break;}}
  expect(failed).toBe(true);
 });
 it('严格协议不接受自报奖励，两种随机事务都立即同步并保留身份',()=>{
  for(const command of [{type:'xuanluChallenge',floor:1,actionId:1},{type:'xuanluSweep',floors:1,actionId:1,dayKey:100}]){
   const action=g.clientActionSchema.parse({kind:'world',command});expect(g.requiresImmediateSync(action)).toBe(true);expect(g.isDailyProgressionAction(action)).toBe(true);
   expect(g.clientActionSchema.safeParse({kind:'world',command:{...command,reward:{items:[]}}}).success).toBe(false);
  }
 });
 it('协议与引擎的uint32 actionId边界一致，达到上限后不回绕',()=>{
  for(const actionId of [1_000_001,0xffffffff])expect(g.clientActionSchema.safeParse({kind:'world',command:{type:'xuanluChallenge',floor:1,actionId}}).success).toBe(true);
  for(const actionId of [0,0x100000000,1.5])expect(g.clientActionSchema.safeParse({kind:'world',command:{type:'xuanluChallenge',floor:1,actionId}}).success).toBe(false);
  const p=clear(player(),1);p.trials.xuanlu!.actionId=0xffffffff;p.trials.xuanlu!.lastReceipt!.actionId=0xffffffff;
  expect(g.validXuanluState(p)).toBe(true);expect(g.challengeXuanlu(p,2,0x100000000,seed).nextState).toBe(p);
 });
});
