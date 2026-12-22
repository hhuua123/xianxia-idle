import {describe,it,expect} from 'vitest';
import * as g from '../index';
import {migrateExpeditionProgress} from '../engine/mapMigration';
import {settleSectDutyTime} from '../engine/sectDuty';
const seed={keyLow:12,keyHigh:34};
function player(realm:g.RealmId='foundation') {
  let p=g.createInitialPlayerState();p.realm.realmId=realm;p.lifespan.base=g.getRealmConfig(realm).baseLifespan;
  p=g.joinSect(p,'qingyun').nextState;p=g.migrateCultivationRulesV2(g.migrateCultivationV3(p,1),1);
  p.resources.iron=g.unitsToMicros(100000);p.resources.spiritStone=g.unitsToMicros(100000);for(const slot of g.EQUIPMENT_SLOT_IDS)p=g.addItem(p,`forge_${slot}_core`,3).nextState;return p;
}
function forge(p:g.PlayerState,intent:g.ForgingIntent) {
  const command={type:'forging' as const,intent,actionId:g.getForging(p).actionId+1,quote:g.forgingQuote(p,intent)};
  return g.replayAction(p,{kind:'growth',command},seed);
}
describe('30轮与旧档',()=>{
 it('10/20精英、30守关；分期对应后碾压但不生成战报，正常给奖励',()=>{
  const p=player(),cfg=g.SECRET_REALMS[0];p.mapProgress.currentMapNodeId=cfg.id;
  p.mapProgress.realms[cfg.id].exploration=9;
  expect(g.getExpeditionStep(p,cfg.id)).toEqual({step:10,guardian:'elite'});
  const r=g.exploreSecretRealm(p,cfg.id,seed);expect(r.ok).toBe(true);expect(r.detail?.domination).toBe(true);
  expect(r.detail?.battles).toEqual([]);expect(r.detail?.text).toContain('气势碾压');expect(r.detail!.reward.spiritStones).toBeGreaterThan(0);
  expect(r.nextState.mapProgress.realms[cfg.id].exploration).toBe(10);
  const middle={...cfg,requiredPeriod:1};expect(g.canDominateExpedition(p,middle)).toBe(false);p.realm.periodIndex=1;expect(g.canDominateExpedition(p,middle)).toBe(true);
  for(const [n,kind] of [[19,'elite'],[29,'boss']] as const){p.mapProgress.realms[cfg.id].exploration=n;expect(g.getExpeditionStep(p,cfg.id)?.guardian).toBe(kind);}
 });
 it('旧轮数只迁移一次，已领宝箱不重领，第一步未决奇遇仍有效',()=>{
  const p=player();delete p.mapProgress.expeditionRulesVersion;
  p.mapProgress.realms.qingshilin={exploration:50,bossDefeated:true,claimedMilestones:[15,30,50]};
  const next=migrateExpeditionProgress(p);expect(next.mapProgress.realms.qingshilin).toMatchObject({exploration:30,claimedMilestones:[10,20,30]});
  expect(migrateExpeditionProgress(next)).toBe(next);expect(g.validPlayerSaveState(next)).toBe(true);
  const first=player();delete first.mapProgress.expeditionRulesVersion;first.mapProgress.realms.qingshilin.exploration=1;
  first.mapProgress.actionNonce=1;first.mapProgress.pendingSecretEncounter={instanceId:1,realmId:'qingshilin',encounterId:'chain_1'};
  expect(g.validMapState(migrateExpeditionProgress(first))).toBe(true);expect(g.prepareCloudPlayerSave(first).state.mapProgress.realms.qingshilin.exploration).toBe(1);
 });
});
describe('持续差事与闭关',()=>{
 it('跨旧修为、修为V3、灵气V1/V2多条生效线时差事不漏结或重结',()=>{
  let p=g.createInitialPlayerState();p.realm.realmId='qi';p.lifespan.base=130;p=g.joinSect(p,'qingyun').nextState;p=g.startSectDuty(p,'qi_basic').nextState;
  const historical={pendingMs:0,numeric:{prefixMs:1200000,effectiveAt:1200000},rules:{prefixMs:1800000,effectiveAt:1800000}};
  const result=g.settleQiEconomyCutover(p,3600000,{prefixMs:2400000,effectiveAt:2400000},historical);
  expect(result.nextState.sect.contribution-p.sect.contribution).toBe(72);
  const v2=g.settleQiV2Cutover(p,3600000,{prefixMs:3000000,effectiveAt:3000000},{...historical,qi:{prefixMs:2400000,effectiveAt:2400000}});
  expect(v2.nextState.sect.contribution-p.sect.contribution).toBe(72);
 });
 it('完整72小时差事收益与分段相同；旧暂停自动恢复，毫秒不丢失',()=>{
  const p=g.startSectDuty(player(),'foundation_basic').nextState,def=g.getSectDuty('foundation_basic')!;
  const next=g.applyCultivationTime(p,72*3600000).nextState;
  expect(next.sect.contribution-p.sect.contribution).toBe(Math.floor(72*3600/def.roundSeconds)*def.contribution);
  expect(next.sect.activeDuty?.paused).toBeNull();
  const split=g.applyCultivationTime(g.applyCultivationTime(p,24*3600000).nextState,48*3600000).nextState;
  expect(split.sect).toEqual(next.sect);
  p.sect.activeDuty!.paused='offline_cap';const a=settleSectDutyTime(p,599),b=settleSectDutyTime(a,401);
  expect(b.sect.activeDuty).toMatchObject({paused:null,elapsedSec:1,pendingMs:0});
 });
 it('筑基金丹元婴三档仅授修为，越阶与重复拒绝；可以选择较低档',()=>{
  expect(g.getSectRetreatPlan(player('qi')).reason).toBe('retreat_realm_required');
  for(const [realm,seconds] of [['foundation',5400],['jindan',7200],['yuanying',9000]] as const){
    const p=player(realm),r=g.doDailySectRetreat(p);expect(r.ok).toBe(true);expect(r.detail?.seconds).toBe(seconds);
    expect(r.nextState.resources).toEqual(p.resources);expect(r.nextState.age).toBe(p.age);expect(r.nextState.sect.retreatReceipt?.gainMicro).toBe(r.detail?.gainMicro);
    expect(g.doDailySectRetreat(r.nextState).ok).toBe(false);
  }
  expect(g.getSectRetreatPlan(player(),'jindan').reason).toBe('retreat_realm_required');
  expect(g.doDailySectRetreat(player('yuanying'),'foundation').detail?.seconds).toBe(5400);
 });
});
describe('炼器制作与晋级',()=>{
 it.each(['foundation','jindan','yuanying'] as const)('%s六部位均扣对应品级妖丹，缺少或锁定时整笔不变，旧报价拒绝',realm=>{
  for(const recipe of g.FORGING.recipes.filter(r=>r.realmId===realm)) {
   let p=player(realm);p.forging={...g.freshForging(),apprenticed:true,rank:recipe.rank};
   if(recipe.rank>1){
    p=g.addItem(p,'xuanhuo_cauldron').nextState;
    p.inventory.at(-1)!.itemId=g.vessels.forging[recipe.rank];
   }
   const core=recipe.materials.find(m=>m.itemId.startsWith('yaodan_'))!,bone=recipe.materials.find(m=>m.itemId.startsWith('yaogu_'))!;
   expect(core.itemId).toBe(`yaodan_${recipe.rank+1}`);expect(core.quantity).toBe(recipe.rank*(['armor','ring'].includes(recipe.slot)?2:1));
   p=g.addItem(p,bone.itemId,bone.quantity).nextState;
   if(recipe.rank===3)p=g.addItem(p,'soul_sand_mo_4',30).nextState;
   const intent:g.ForgingIntent={type:'craft',recipeId:recipe.id,...(recipe.rank===3&&{sand:g.sandPlan(p).counts})};
   const missing=forge(p,intent);expect(missing.reason).toBe('forging_material_missing');expect(missing.nextState).toBe(p);
   p=g.addItem(p,core.itemId,core.quantity).nextState;p.inventory.at(-1)!.locked=true;
   const locked=forge(p,intent);expect(locked.reason).toBe('forging_material_missing');expect(locked.nextState).toBe(p);
   p.inventory.at(-1)!.locked=false;
   const oldQuote=JSON.parse(g.forgingQuote(p,intent)) as unknown[];oldQuote[0]=1;
   expect(g.executeForging(p,{intent,actionId:1,quote:JSON.stringify(oldQuote)}).reason).toBe('stale_forging_quote');
   const r=forge(p,intent);expect(r.ok).toBe(true);expect(g.countUnlockedItem(r.nextState,core.itemId)).toBe(0);expect(g.countUnlockedItem(r.nextState,bone.itemId)).toBe(0);
   expect(p.resources.iron-r.nextState.resources.iron).toBe(g.unitsToMicros(recipe.iron));
  }
 });
 it('整套制作加下一阶心得才晋级；重试不重复扣费，旧档缺字段安全默认',()=>{
  let p=player('yuanying');expect(g.validForging(p)).toBe(true);
  p=forge(p,{type:'apprentice'}).nextState;p=forge(p,{type:'buyManual',rank:1}).nextState;p=forge(p,{type:'promote'}).nextState;
  expect(g.getForging(p).rank).toBe(1);expect(forge(p,{type:'promote'}).reason).toBe('forging_manual_required');
  p=forge(p,{type:'buyManual',rank:2}).nextState;expect(forge(p,{type:'promote'}).reason).toBe('forging_set_required');
  p=g.addItem(p,'yaogu_2',100).nextState;p=g.addItem(p,'yaodan_2',100).nextState;
  for(const recipe of g.FORGING.recipes.filter(r=>r.rank===1)){
    const intent:g.ForgingIntent={type:'craft',recipeId:recipe.id};const command={intent,actionId:g.getForging(p).actionId+1,quote:g.forgingQuote(p,intent)};
    const before=structuredClone(p),r=g.executeForging(p,command,seed);expect(r.ok).toBe(true);expect(p).toEqual(before);
    expect(g.executeForging(r.nextState,command,seed).nextState).toEqual(r.nextState);p=g.advanceForgingTime(r.nextState,5000);
  }
  expect(g.forgingPromotion(p).ready).toBe(true);p=forge(p,{type:'promote'}).nextState;expect(g.getForging(p).rank).toBe(2);
  expect(g.validPlayerSaveState(g.prepareCloudPlayerSave(p).state)).toBe(true);
 });
 it('锁定材料、满包与越阶不能扣费，配方成本可扩展且不需要图纸',()=>{
  let p=player();p.forging={...g.freshForging(),rank:1,apprenticed:true};p=g.addItem(p,'yaogu_2',50).nextState;p.inventory.at(-1)!.locked=true;
  const before=structuredClone(p);expect(forge(p,{type:'craft',recipeId:'foundation_weapon'}).reason).toBe('forging_material_missing');expect(p).toEqual(before);
  expect(forge(p,{type:'craft',recipeId:'jindan_weapon'}).reason).toBe('forging_realm_required');
  p.inventory.at(-1)!.locked=false;p=g.addItem(p,'yaodan_2',10).nextState;p=g.addItem(p,'gift_sword',g.ITEM_CONFIG.limits.maxEntries-p.inventory.length).nextState;
  expect(forge(p,{type:'craft',recipeId:'foundation_weapon'}).reason).toBe('inventory_full');
  expect(g.clientActionSchema.safeParse({kind:'growth',command:{type:'forging',intent:{type:'craft',recipeId:'foundation_weapon'},actionId:1,quote:'x',reward:999}}).success).toBe(false);
 });
});
