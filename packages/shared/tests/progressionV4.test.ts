import { describe, expect, it } from 'vitest';
import * as g from '../index';
const seed={keyLow:112,keyHigh:339};
function player(realm:g.RealmId='foundation') {
 let p=g.applyDailyStaminaReset(g.createInitialPlayerState(),100);
 p.realm={...p.realm,realmId:realm,periodIndex:0,layer:1};p.lifespan.base=g.getRealmConfig(realm).baseLifespan;
 p=g.joinSect(p,'qingyun').nextState;p.resources.spiritStone=g.unitsToMicros(100000);p.resources.iron=g.unitsToMicros(100000);return p;
}
function craft(p:g.PlayerState,intent:g.ForgingIntent) {return g.executeForging(p,{intent,actionId:g.getForging(p).actionId+1,quote:g.forgingQuote(p,intent)},seed);}
function equipped() {
 let p=player();p.forging={...g.freshForging(),apprenticed:true,rank:1};
 for(const m of g.FORGING.recipes[0].materials)p=g.addItem(p,m.itemId,m.quantity).nextState;
 const result=craft(p,{type:'craft',recipeId:g.FORGING.recipes[0].id});return {...result,nextState:g.advanceForgingTime(result.nextState,5000)};
}
describe('每日物资限购与存档',()=>{
 it('筑基50金丹100；六材料各3，每日恢复而转派不重置',()=>{
  let p=player();expect(g.getSupplyOffers(p,'market').find(o=>o.itemId==='tower_token')?.limit).toBe(50);
  p=g.buyProgressionSupply(p,'tower_token',50).nextState;
  expect(g.buyProgressionSupply(p,'tower_token',1)).toMatchObject({ok:false,nextState:p});
  p.sect.currentSectId='badao';expect(g.buyProgressionSupply(p,'tower_token',1).ok).toBe(false);
  p.realm.realmId='jindan';expect(g.getSupplyOffers(p,'market').find(o=>o.itemId==='tower_token')?.remaining).toBe(50);
  p=g.buyProgressionSupply(p,'forge_weapon_core',3).nextState;expect(g.buyProgressionSupply(p,'forge_weapon_core',1).ok).toBe(false);
  const next=g.applyDailyStaminaReset(p,101);expect(g.buyProgressionSupply(next,'forge_weapon_core',3).ok).toBe(true);
  p.sect.currentSectId='qingyun';expect(g.validPlayerSaveState(g.prepareCloudPlayerSave(p).state)).toBe(true);
 });
 it('满包、负数量、余额不足均原子拒绝，篡改计数不能加载',()=>{
  const p=player();p.sect.contribution=20;const full=g.addItem(p,'gift_sword',48-p.inventory.length).nextState;
  expect(g.buyProgressionSupply(full,'map_token',1)).toMatchObject({ok:false,nextState:full});
  expect(g.buyProgressionSupply(p,'map_token',-1).ok).toBe(false);p.resources.spiritStone=0;
  p.sect.contribution=0;
  expect(g.buyProgressionSupply(p,'map_token',1).reason).toBe('insufficient_contribution');
  p.dailySupplies={dayKey:100,counts:{tower_token:101}};expect(g.validPlayerSaveState(p)).toBe(false);
 });
});
describe('99层每日问鼎',()=>{
 it('金丹守关层的每日灵石从180递增至372，扫荡按相同标准结算',()=>{
  let p=player('yuanying');
  p.trials.wendingMaxFloor=99;
  p.trials.wendingDayKey=100;
  p.trials.wendingDailyFloor=50;
  p=g.addItem(p,'tower_token',49).nextState;
  expect(g.TRIAL_CONFIG.tower.floors.slice(50).map(f=>f.dailyReward!.spiritStones))
    .toEqual(Array.from({length:49},(_,i)=>180+4*i));
  expect(g.sweepWendingTower(p,49).detail!.reward.spiritStones).toBe(13524);
 });
 it('筑基开放、每日进度与历史最高独立，扫荡一次每层一令、不可重复领奖',()=>{
  expect(g.TRIAL_CONFIG.tower.floors).toHaveLength(99);expect(g.TRIAL_CONFIG.tower.requiredRealm).toBe('foundation');
  let p=player();p.trials.wendingMaxFloor=20;p=g.addItem(p,'tower_token',20).nextState;
  const before=structuredClone(p),r=g.sweepWendingTower(p,20);expect(r.ok).toBe(true);expect(p).toEqual(before);
  expect(r.nextState.trials).toMatchObject({wendingDailyFloor:20,wendingMaxFloor:20,wendingSweepDay:100});expect(g.countUnlockedItem(r.nextState,'tower_token')).toBe(0);
  expect(g.sweepWendingTower(r.nextState,1).reason).toBe('tower_sweep_claimed');expect(r.detail!.reward.items).toEqual([]);
  const next=g.applyDailyStaminaReset(r.nextState,101);expect(g.getWendingDailyFloor(next)).toBe(0);expect(next.trials.wendingMaxFloor).toBe(20);
  expect(g.validPlayerSaveState(g.prepareCloudPlayerSave(next).state)).toBe(true);
  expect(g.sweepWendingTower(next,1)).toMatchObject({ok:false,nextState:next});
  const qi=player('qi');expect(g.challengeWendingTower(qi,1,seed).reason).toBe('trial_realm_required');
 });
 it('每日只扫尚未登临部分，首通宝物仅领取一次，失败与溢出不扣令',()=>{
  let p=player('yuanying');p.trials.wendingMaxFloor=8;p.trials.wendingDayKey=100;p.trials.wendingDailyFloor=3;p=g.addItem(p,'tower_token',5).nextState;
  const r=g.sweepWendingTower(p,5);expect(r.ok).toBe(true);expect(r.detail!.reward.spiritStones).toBe(g.TRIAL_CONFIG.tower.floors.slice(3,8).reduce((n,f)=>n+f.dailyReward!.spiritStones,0));
  expect(g.sweepWendingTower(p,6).reason).toBe('tower_sweep_floor');
  p.resources.spiritStone=Number.MAX_SAFE_INTEGER;expect(g.sweepWendingTower(p,5)).toMatchObject({ok:false,nextState:p});
 });
 it('旧20层记录保留且今日从0开始，非法层数与伪造客户端种子被拒绝',()=>{
  const p=player();p.trials={sectForbiddenFloor:0,wendingMaxFloor:20,wendingLastRewardDay:-1,swordArenaClearedSects:[],dajinPortalReady:false};
  expect(g.getWendingDailyFloor(g.prepareCloudPlayerSave(p).state)).toBe(0);
  expect(g.challengeWendingTower(p,21,seed).reason).toBe('trial_floor_order');
  expect(g.clientActionSchema.safeParse({kind:'world',command:{type:'tower',floor:99,seed}}).success).toBe(false);
 });
});
describe('打造浮动与洗练',()=>{
 it('六部位对应专材，每次消耗一个；确定性属性独立80–120%，真正进入战斗属性',()=>{
  expect(new Set(g.FORGING.recipes.map(r=>r.materials.at(-1)!.itemId)).size).toBe(6);
  const r=equipped();expect(r.ok).toBe(true);let p=r.nextState;const gear=p.inventory.find(i=>i.forgedRolls)!;
  expect(Object.values(gear.forgedRolls!).every(n=>n>=8000&&n<=12000)).toBe(true);
  expect(g.countUnlockedItem(p,'forge_weapon_core')).toBe(0);
  const base=g.getGearConfig(gear.itemId)!.statBonuses;
  expect(g.getEquipmentStatContribution(gear.itemId,0,gear.forgedRolls).base.attack).toBe(base.attack! * gear.forgedRolls!.attack!/10000);
  p=g.equipGear(p,gear.instanceId).nextState;expect(g.validPlayerSaveState(g.prepareCloudPlayerSave(p).state)).toBe(true);
 });
 it('洗练只升不降不改强化，装备和背包均可，封顶不扣石；输入和重试不重复消费',()=>{
  let p=equipped().nextState;const gear=p.inventory.find(i=>i.forgedRolls)!;const id=gear.instanceId;
  p=g.addItem(p,'refine_stone',30).nextState;p=g.equipGear(p,id).nextState;p.equipmentSlots.weapon!.enhanceLevel=2;
  const original=structuredClone(p),intent:g.ForgingIntent={type:'refine',instanceId:id},cmd={intent,actionId:g.getForging(p).actionId+1,quote:g.forgingQuote(p,intent)};
  const r=g.executeForging(p,cmd,seed);expect(r.ok).toBe(true);expect(p).toEqual(original);
  for(const [key,n]of Object.entries(r.nextState.equipmentSlots.weapon!.forgedRolls!))expect(n).toBe(Math.min(12000,gear.forgedRolls![key as g.CombatStatId]!+200));
  expect(r.nextState.equipmentSlots.weapon!.enhanceLevel).toBe(2);expect(g.executeForging(r.nextState,cmd,seed).nextState).toEqual(r.nextState);
  p=r.nextState;for(let i=0;i<25;i++)p=craft(p,intent).nextState;
  expect(craft(p,intent)).toMatchObject({ok:false,reason:'forging_refine_max',nextState:p});
  expect(g.validPlayerSaveState(g.prepareCloudPlayerSave(p).state)).toBe(true);
 });
 it('缺少服务端随机源拒绝打造；越界和非装备roll拒绝存档；旧装备保持100%',()=>{
  let p=player();p.forging={...g.freshForging(),apprenticed:true,rank:1};for(const m of g.FORGING.recipes[0].materials)p=g.addItem(p,m.itemId,m.quantity).nextState;
  const intent:g.ForgingIntent={type:'craft',recipeId:g.FORGING.recipes[0].id};expect(g.executeForging(p,{intent,actionId:1,quote:g.forgingQuote(p,intent)}).reason).toBe('invalid_seed');
  p=equipped().nextState;p.inventory.find(i=>i.forgedRolls)!.forgedRolls!.attack=12001;expect(g.validInventoryState(p)).toBe(false);
  const old=g.addItem(player(),'commerce_foundation_weapon').nextState;expect(g.getEquipmentStatContribution(old.inventory[0].itemId,0).base).toEqual(g.getGearConfig(old.inventory[0].itemId)!.statBonuses);
 });
});
describe('地图扫荡与自动战斗',()=>{
 it('地图扫荡每日每图50、每次一令一点精力；自动历练真实战斗只耗精力，不吃令但共享额度',()=>{
  let p=player('yuanying');p.mapProgress.currentMapNodeId='qingshilin';p.mapProgress.realms.qingshilin={exploration:30,bossDefeated:true,claimedMilestones:[]};p=g.addItem(p,'map_token',31).nextState;
  const r=g.sweepSecretRealm(p,'qingshilin',30,seed);expect(r.ok).toBe(true);expect(r.nextState.stamina.current).toBe(p.stamina.current-30);expect(g.countUnlockedItem(r.nextState,'map_token')).toBe(1);
  expect(g.getRemainingRealmSweeps(r.nextState,'qingshilin')).toBe(20);
  const auto=g.autoRunSecretRealm(r.nextState,'qingshilin',seed);expect(auto.ok).toBe(true);expect(auto.detail!.battles).toHaveLength(1);expect(auto.nextState.stamina.current).toBe(r.nextState.stamina.current-1);expect(g.countUnlockedItem(auto.nextState,'map_token')).toBe(1);
  expect(g.getRemainingRealmSweeps(auto.nextState,'qingshilin')).toBe(19);
  expect(g.getRemainingRealmSweeps(g.applyDailyStaminaReset(r.nextState,101),'qingshilin')).toBe(50);
 });
});
describe('先天亲和永久培养减耗',()=>{
 it('当前灵气V2从废品到上品均为对应行永久12%，同报价实际扣费一致',()=>{
  let p=g.migrateQiEconomyV2(g.migrateCultivationRulesV2(g.migrateCultivationV3(player('yuanying'),1),1),1,true);
  p.spiritArrayLevel=60;p.qiV2!.rootTested=true;p.spiritQi=g.getSpiritArrayLevel(60,p.qiEconomyRulesVersion).poolCapacity;
  for(const stage of [1,9,10,19,20,29,30,39]){
   p.spiritRoots.stages.earth=stage;p.spiritRoots.affinity=[];const neutral=g.getSpiritRootUpgradePlan(p,'earth');
   p.spiritRoots.affinity=['earth'];const discounted=g.getSpiritRootUpgradePlan(p,'earth');
   expect(discounted.qiCost).toBe(Math.ceil(neutral.baseCost*.88));expect(discounted.discountRate).toBe(.12);
   const raised=g.upgradeSpiritRoot(p,'earth');expect(raised.ok).toBe(true);expect(p.spiritQi-raised.nextState.spiritQi).toBe(discounted.qiCost);
  }
 });
});

it('扫荡自动出售只折算本次装备，按商店售价入账并保持原库存',()=>{

 let p=player('yuanying');
 p.mapProgress.currentMapNodeId='qingshilin';p.mapProgress.realms.qingshilin={exploration:30,bossDefeated:true,claimedMilestones:[]};
 p=g.addItem(p,'map_token',30).nextState;
 p=g.addItem(p,'gift_sword',1).nextState;
 const oldGear=p.inventory.find(i=>i.itemId==='gift_sword')!;oldGear.locked=true;
 const original=structuredClone(p);
 let totalGear=0;
 for(let keyLow=1000;keyLow<1020;keyLow++){
 const seed={keyLow,keyHigh:7};
 const kept=g.sweepSecretRealm(p,'qingshilin',30,seed);
 const sold=g.sweepSecretRealm(p,'qingshilin',30,seed,true);
 expect(kept.ok).toBe(true);expect(sold.ok).toBe(true);
 const gear=kept.detail!.reward.items.filter(i=>g.getItemConfig(i.itemId)?.category==='equipment');
 totalGear+=gear.length;
 const price=gear.reduce((n,i)=>n+g.getItemConfig(i.itemId)!.sellPrice*i.quantity,0);
 expect(sold.detail!.reward.spiritStones).toBe(kept.detail!.reward.spiritStones+price);
 expect(sold.nextState.resources.spiritStone).toBe(kept.nextState.resources.spiritStone+g.unitsToMicros(price));
 expect(sold.detail!.reward.items).toEqual(kept.detail!.reward.items.filter(i=>g.getItemConfig(i.itemId)?.category!=='equipment'));
 expect(sold.nextState.inventory.find(i=>i.instanceId===oldGear.instanceId)).toEqual(oldGear);
 expect(p).toEqual(original);
 const action={kind:'map',command:{type:'sweep',realmId:'qingshilin',times:30,autoSellEquipment:true}} as const;
 expect(g.clientActionSchema.safeParse(action).success).toBe(true);
 expect(g.replayAction(p,action,seed)).toEqual(sold);
 expect(g.sweepSecretRealm(p,'qingshilin',51,seed,true).nextState).toBe(p);
 }
 expect(totalGear).toBeGreaterThan(0);
});
