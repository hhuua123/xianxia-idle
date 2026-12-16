import { describe, expect, it } from 'vitest';
import * as g from '../index';
import { deepFreeze } from './deepFreeze';
const seed = {keyLow: 14, keyHigh: 92};
function player(realm: g.RealmId = 'foundation') {
  let p=g.createInitialPlayerState();p.realm.realmId=realm;p.lifespan.base=g.getRealmConfig(realm).baseLifespan;
  p=g.joinSect(p,'qingyun').nextState;
  p=g.enableManualTribulation(g.migrateCultivationRulesV2(g.migrateCultivationV3(p,1),1));
  p.resources.spiritStone=g.unitsToMicros(100000);p.sect.contribution=100000;
  p=g.advanceSectDay(p,1_800_000_000);
  return p;
}
function give(p:g.PlayerState,id:string,n=1) {const r=g.addItem(p,id,n);expect(r.ok).toBe(true);return r.nextState;}
describe('宗门境界任务与交付',()=>{
 it('V2旧角色无需改数值版本即可做本境界新差事、交付和闭关，越阶仍拒绝',()=>{
  let p=g.createInitialPlayerState();p.realm.realmId='foundation';p.lifespan.base=220;
  p=g.joinSect(p,'qingyun').nextState;p.resources.spiritStone=g.unitsToMicros(10000);
  p=give(p,'pojing_pill_2',3);p=give(p,'retreat_1h');
  expect(p.numericVersion).toBe(2);
  const duty=g.startSectDuty(p,'foundation_basic');expect(duty.ok).toBe(true);
  expect(g.startSectDuty(p,'yuanying_earth').nextState).toBe(p);
  const delivered=g.completeSectBounty(p,'foundation_pill',seed);expect(delivered.ok).toBe(true);expect(delivered.nextState.sect.contribution-p.sect.contribution).toBe(150);
  const plan=g.getSectRetreatPlan(p),closed=g.doDailySectRetreat(p);expect(plan.reason).toBeNull();expect(closed.ok).toBe(true);
  expect(closed.nextState.numericVersion).toBe(2);expect(closed.nextState.age).toBe(p.age);expect(closed.nextState.resources).toEqual(p.resources);
  expect(g.validPlayerSaveState(closed.nextState)).toBe(true);expect(g.doDailySectRetreat(closed.nextState).ok).toBe(false);
  const token=p.inventory.find(i=>i.itemId==='retreat_1h')!,used=g.useRetreatToken(p,token.instanceId);expect(used.ok).toBe(true);expect(g.countUnlockedItem(used.nextState,'retreat_1h')).toBe(0);expect(used.nextState.numericVersion).toBe(2);
 });
 it('旧V2存档仅保留旧差事；预先排队的新版越阶目标在结算边界停下',()=>{
  let p=g.createInitialPlayerState();p.realm.realmId='qi';p=g.joinSect(p,'qingyun').nextState;
  expect(p.numericVersion).not.toBe(3);
  expect(g.startSectDuty(p,'yuanying_earth').nextState).toBe(p);
  p=g.startSectDuty(p,'patrol').nextState;
  expect(g.scheduleDutyChange(p,{type:'switch',nextDutyId:'yuanying_earth'},'now').nextState).toBe(p);
  p.sect.activeDuty!.pendingAction={type:'switch',nextDutyId:'yuanying_earth'};
  const after=g.settleSectDutyTick(p,1200);
  expect(after.sect.contribution-p.sect.contribution).toBe(12);
  expect(after.sect.activeDuty).toBeNull();
 });
 it.each(['qi','foundation','jindan','yuanying'] as const)('%s仅有本境界基础+五行进阶，灵根门槛与结算均强制',realm=>{
  const p=player(realm),rows=g.getCurrentSectDuties(p);
  expect(rows).toHaveLength(6);expect(new Set(rows.map(d=>d.realmId))).toEqual(new Set([realm]));
  const basic=rows.find(d=>d.element===null)!,advanced=rows.find(d=>d.element==='metal')!;
  expect(g.startSectDuty(p,basic.id).ok).toBe(true);
  expect(g.startSectDuty(p,advanced.id).nextState).toBe(p);
  p.spiritRoots.stages.metal=advanced.rootStage;
  const started=g.startSectDuty(p,advanced.id);expect(started.ok).toBe(true);
  const settled=g.settleSectDutyTick(started.nextState,600);
  expect(settled.sect.contribution-p.sect.contribution).toBe(advanced.contribution);
  expect(advanced.contribution/basic.contribution).toBe(1.5);
  for(const other of g.SECT_PROGRESSION.duties.filter(d=>d.realmId!==realm))expect(g.startSectDuty(p,other.id as g.SectDutyId).nextState).toBe(p);
  expect(g.startSectDuty(p,'patrol').nextState).toBe(p);
 });
 it('突破后已接差事持续，不自动停止，按原差事发贡献',()=>{
  const p=g.startSectDuty(player('qi'),'qi_basic').nextState;
  p.realm.realmId='foundation';p.lifespan.base=220;
  const after=g.settleSectDutyTick(p,3600);
  expect(after.sect.activeDuty?.dutyId).toBe('qi_basic');expect(after.sect.contribution-p.sect.contribution).toBe(72);
  expect(g.validSectState(after.sect)).toBe(true);
 });
 it('3颗筑基破境丹换150贡献，锁定不足拒绝，跨转派每日不能重复',()=>{
  let p=give(player(),'pojing_pill_2',3);deepFreeze(p);
  const r=g.completeSectBounty(p,'foundation_pill',seed);expect(r.ok).toBe(true);
  expect(r.nextState.sect.contribution-p.sect.contribution).toBe(150);
  expect(g.countUnlockedItem(r.nextState,'pojing_pill_2')).toBe(0);
  expect(p.inventory.some(i=>i.itemId==='pojing_pill_2'&&i.quantity===3)).toBe(true);
  const more=give(r.nextState,'pojing_pill_2',3);
  expect(g.completeSectBounty(more,'foundation_pill',seed).reason).toBe('bounty_already_completed');
  const other=g.joinSect(g.betraySect(more).nextState,'badao').nextState;
  expect(g.completeSectBounty(other,'foundation_pill',seed).nextState).toBe(other);
  const tomorrow=g.advanceSectDay(more,1_800_086_400);expect(g.completeSectBounty(tomorrow,'foundation_pill',seed).ok).toBe(true);
  p=give(player(),'pojing_pill_2',3);p.inventory.find(i=>i.itemId==='pojing_pill_2')!.locked=true;
  expect(g.completeSectBounty(p,'foundation_pill',seed).nextState).toBe(p);
 });
 it('全类副本掉落可交贡献、灵石或兽元券，不消耗洞府材料',()=>{
  for(const row of g.getCurrentSectBounties(player()).filter(b=>b.id!=='foundation_pill')) {
   let p=player();for(const c of row.costItems)p=give(p,c.itemId,c.quantity);
   const before={...p.resources};const r=g.completeSectBounty(p,row.id,seed);expect(r.ok).toBe(true);
   for(const key of ['food','wood','iron','herb','rawOre'] as const)expect(r.nextState.resources[key]).toBe(before[key]);
   expect(r.nextState.resources.spiritStone-before.spiritStone).toBe(g.unitsToMicros(row.spiritStoneReward));
   for(const item of row.itemRewards)expect(g.countUnlockedItem(r.nextState,item.itemId)).toBe(item.quantity);
  }
  const p=give(player('jindan'),'pojing_pill_2',3);expect(g.completeSectBounty(p,'foundation_pill',seed).nextState).toBe(p);
 });
 it.each([['jindan','pojing_pill_3','retreat_1h'],['yuanying','pojing_pill_4','retreat_2h']] as const)('%s交丹换闭关令；满包奖励失败整笔回滚', (realm,pill,token)=>{
  const p=give(player(realm),pill,2),r=g.completeSectBounty(p,`${realm}_retreat`,seed);
  expect(r.ok).toBe(true);expect(g.countUnlockedItem(r.nextState,token)).toBe(1);expect(g.countUnlockedItem(r.nextState,pill)).toBe(1);
  const full=give(p,'gift_sword',g.ITEM_CONFIG.limits.maxEntries-p.inventory.length);
  expect(full.inventory).toHaveLength(g.ITEM_CONFIG.limits.maxEntries);
  expect(g.completeSectBounty(full,`${realm}_retreat`,seed).nextState).toBe(full);
 });
 it('旧灵材捐献请求被权威重放拒绝',()=>{
  const p=player(),r=g.replayAction(p,{kind:'growth',command:{type:'donate',materialId:'herb',amount:1}},seed);
  expect(r).toMatchObject({ok:false,reason:'sect_donation_removed'});expect(r.nextState).toBe(p);
 });
});

describe('闭关修为与炉鼎',()=>{
 it.each([['foundation',5400],['jindan',7200],['yuanying',9000]] as const)('%s每日静室时长与账本，其他产出不推进', (realm,seconds)=>{
  const p=player(realm),before=structuredClone(p);deepFreeze(p);
  const plan=g.getSectRetreatPlan(p);expect(plan.seconds).toBe(seconds);expect(plan.reason).toBeNull();
  const r=g.doDailySectRetreat(p);expect(r.ok).toBe(true);
  expect(BigInt(r.nextState.realm.cultivationMicro)).toBe(BigInt(plan.gainMicro));
  expect(r.nextState.cultivationV3!.ledger.retreatMicro).toBe(plan.gainMicro);
  expect(g.validPlayerSaveState(r.nextState)).toBe(true);
  for(const key of ['age','resources','stamina','sect','cultivationV3'] as const) {
   if(key==='sect'||key==='cultivationV3')continue;expect(r.nextState[key]).toEqual(before[key]);
  }
  expect(g.doDailySectRetreat(r.nextState).reason).toBe('retreat_already_claimed');
  const other=g.joinSect(g.betraySect(r.nextState).nextState,'badao').nextState;
  expect(g.doDailySectRetreat(other).reason).toBe('retreat_already_claimed');
 });
 it('闭关令按使用时效率给修为、消耗1枚；满储备或锁定时不消耗',()=>{
  let p=give(player(),'retreat_1h',2);const item=p.inventory.find(i=>i.itemId==='retreat_1h')!;
  const plan=g.getTimedCultivationPlan(p,3600),r=g.useCraftedPill(p,item.instanceId);
  expect(r.ok).toBe(true);expect(g.countUnlockedItem(r.nextState,'retreat_1h')).toBe(1);
  expect(r.nextState.realm.cultivationMicro).toBe(plan.gainMicro);expect(r.nextState.sect.retreatDay).toBe(p.sect.retreatDay);
  expect(g.validPlayerSaveState(g.prepareCloudPlayerSave(r.nextState).state)).toBe(true);
  p=give(player(),'retreat_2h');const entry=p.inventory.find(i=>i.itemId==='retreat_2h')!;entry.locked=true;
  expect(g.useRetreatToken(p,entry.instanceId).nextState).toBe(p);entry.locked=false;
  const cap=BigInt(g.getCultivationPeriodCapPoints(p))*BigInt(g.CULTIVATION_MICROS_PER_POINT);p.realm.cultivationMicro=cap.toString();p.cultivationV3!.ledger.retreatMicro=cap.toString();
  expect(g.useRetreatToken(p,entry.instanceId).nextState).toBe(p);expect(g.doDailySectRetreat(p).nextState).toBe(p);
 });
 it('练气全套以灵石购买、筑基全套仅本门贡献购买，万宝阁不能用灵石绕过',()=>{
  const qi=player('qi'),p=player();
  for(const slot of g.EQUIPMENT_SLOT_IDS) {
   const id=`commerce_qi_${slot}`,offer=g.getSectShopOffer(qi,'qingyun',id)!;
   expect(offer.currency).toBe('spiritStone');expect(offer.price).toBe(slot==='weapon'?1200:1000);
   const high=`commerce_foundation_${slot}`,o=g.getSectShopOffer(p,'qingyun',high)!;
   expect(o.currency).toBe('contribution');expect(o.price).toBe(slot==='weapon'?600:500);
   const r=g.buySectShopItem(p,'qingyun',high);expect(r.ok).toBe(true);expect(r.nextState.resources.spiritStone).toBe(p.resources.spiritStone);
   expect(g.buySectShopItem(p,'badao',high).nextState).toBe(p);
   expect(g.buyCommerceItem(p,'foundation',high).nextState).toBe(p);
  }
  expect(g.SECTS.every(s=>s.shop.every(i=>g.getItemConfig(i.itemId)?.realmGrade!==0))).toBe(true);
 });
 it('工具境界强制、购入一次并锁定仍生效；炼丹租火与强化实际扣费减免',()=>{
  let p=player();const qi=player('qi');
  for(const t of g.SECT_PROGRESSION.tools) {
   expect(g.buyWorkshopTool(qi,t.profession,t.itemId).nextState).toBe(qi);
   const r=g.buyWorkshopTool(p,t.profession,t.itemId);expect(r.ok).toBe(true);p=r.nextState;
   expect(g.buyWorkshopTool(p,t.profession,t.itemId).reason).toBe('workshop_tool_owned');
   p.inventory.find(i=>i.itemId===t.itemId)!.locked=true;
  }
  expect(g.workshopSpiritStoneCost(p,'alchemy',100)).toBe(80);
  expect(g.workshopSpiritStoneCost(p,'forging',100)).toBe(90);
  p=give(give(p,'lingcao_2',20),'jingpo_2',4);p.resources.herb=g.unitsToMicros(800);p.alchemy={...g.freshAlchemy(),apprenticed:true,rank:1,learnedRecipes:['foundation_breakthrough']};
  const intent:g.AlchemyIntent={type:'craft',recipeId:'foundation_breakthrough',batches:1};
  const crafted=g.executeAlchemy(p,{intent,actionId:1,quote:g.alchemyQuote(p,intent)},seed);expect(crafted.ok).toBe(true);
  expect(p.resources.spiritStone-crafted.nextState.resources.spiritStone).toBe(g.unitsToMicros(80));
  p.resources.iron=g.unitsToMicros(100);p=give(p,'commerce_foundation_weapon');p=g.equipGear(p,p.inventory.at(-1)!.instanceId).nextState;
  p.realm.periodIndex=2;
  p=give(p,'secret_sha_pearl');
  const cost=g.getEquipmentEnhancePlan(p,'weapon')!,up=g.enhanceEquipment(p,'weapon',seed);expect(up.ok).toBe(true);
  expect(cost.spiritStone).toBe(18);expect(p.resources.spiritStone-up.nextState.resources.spiritStone).toBe(g.unitsToMicros(18));
 });
 it('炼丹长老从练气出售练气破境丹，限售及次数在同一权威状态中保存',()=>{
  const p=player('qi'),offer=g.getAlchemyPillOffers(p).find(o=>o.itemId==='pojing_pill_1')!;
  expect(offer.price).toBe(80);const intent:g.AlchemyIntent={type:'buyPill',itemId:'pojing_pill_1',quantity:6};
  const r=g.executeAlchemy(p,{intent,actionId:1,quote:g.alchemyQuote(p,intent)},seed);expect(r.ok).toBe(true);
  expect(p.resources.spiritStone-r.nextState.resources.spiritStone).toBe(g.unitsToMicros(480));expect(g.validPlayerSaveState(r.nextState)).toBe(true);
  const more:g.AlchemyIntent={type:'buyPill',itemId:'pojing_pill_1',quantity:1};
  expect(g.executeAlchemy(r.nextState,{intent:more,actionId:2,quote:g.alchemyQuote(r.nextState,more)},seed).nextState).toBe(r.nextState);
 });
});

it.each([['retreat_30m',1800], ['retreat_1h',3600], ['retreat_2h',7200]] as const)(
  '练气可在纳戒使用 %s，按秒记入修为且不占每日静室', (id, seconds) => {
    const p = give(player('qi'), id);
    const result = g.useCraftedPill(p, p.inventory.find(item => item.itemId === id)!.instanceId);
    expect(result.ok).toBe(true);
    expect(result.nextState.realm.cultivationMicro).toBe(g.getTimedCultivationPlan(p, seconds).gainMicro);
    expect(result.nextState.sect.retreatDay).toBe(p.sect.retreatDay);
    expect(g.countUnlockedItem(result.nextState, id)).toBe(0);
    expect(g.validPlayerSaveState(result.nextState)).toBe(true);
  });

it('练气旧档保留绿色功法投入，卸下越阶功法，筑基恢复使用', () => {
  const p = player('qi');
  const id = 'gf_qingyun_origin_green';
  p.skills.learned[id] = {level: 3, manualTier:'green'};
  p.sect.manuals[id].level = 3;
  p.skills.originSkillId = id;
  const saved = g.prepareCloudPlayerSave(p).state;
  expect(saved.skills.originSkillId).toBe('gf_common_origin');
  expect(saved.skills.learned[id].level).toBe(3);
  expect(g.upgradeSkill(saved,id).reason).toBe('skill_realm_required');
  expect(g.canEquipGongfa(saved,id,'origin')).toBe(false);
  saved.realm.realmId = 'foundation';
  expect(g.canEquipGongfa(saved,id,'origin')).toBe(true);
});

it.each([['qi','pojing_pill_1','retreat_30m'],['foundation','pojing_pill_2','retreat_1h']] as const)(
  '%s 丹堂济急随贡献一并发放闭关令', (realm, pill, token) => {
    const p = give(player(realm),pill,3);
    const r = g.completeSectBounty(p,realm+'_pill',seed);
    expect(r.ok).toBe(true);
    expect(g.countUnlockedItem(r.nextState,token)).toBe(1);
    expect(g.completeSectBounty(r.nextState,realm+'_pill',seed).nextState).toBe(r.nextState);
  });

it('批量用令和逐枚使用等价，各时长共享每日十枚，超量整笔回滚',()=>{
  let p=give(give(give(player('yuanying'),'retreat_30m',9),'retreat_1h',2),'retreat_2h');
  const [a,b,c]=['retreat_30m','retreat_1h','retreat_2h'].map(id=>p.inventory.find(i=>i.itemId===id)!.instanceId);
  const batch=g.replayAction(p,{kind:'growth',command:{type:'usePill',instanceId:a,quantity:9}},seed);
  expect(batch.ok,batch.reason).toBe(true);
  for(let i=0;i<9;i++) p=g.useRetreatToken(p,a).nextState;
  expect(batch.nextState).toEqual(p);
  expect(g.useCraftedPill(p,b,2)).toMatchObject({ok:false,reason:'retreat_token_limit',nextState:p});
  p=g.useRetreatToken(p,c).nextState;
  expect(g.retreatTokensLeft(p)).toBe(0);
  expect(g.useRetreatToken(p,b).nextState).toBe(p);
  expect(g.retreatTokensLeft(g.prepareCloudPlayerSave(JSON.parse(JSON.stringify(p))).state)).toBe(0);
  expect(g.retreatTokensLeft(g.betraySect(p).nextState)).toBe(0);
  expect(g.retreatTokensLeft(g.advanceSectDay(p,1800086400))).toBe(10);
});

it('属性丹批量服用遵循单品总上限，失败不消耗',()=>{
  const id='alchemy_foundation_health',p=give(player(),id,21);
  const key=p.inventory.find(i=>i.itemId===id)!.instanceId;
  expect(g.useCraftedPill(p,key,21).nextState).toBe(p);
  const q=g.useCraftedPill(p,key,20).nextState;
  expect(q.alchemy?.used[id]).toBe(20);
  expect(g.countUnlockedItem(q,id)).toBe(1);
  expect(g.validPlayerSaveState(q)).toBe(true);
});
