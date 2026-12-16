import { describe, expect, it } from 'vitest';
import {
  applyCultivationTime, applyDailyStaminaReset, assignServants, cavePayrollAfter, CAVE_V2_LEVELS, createInitialPlayerState,
  exchangeQiPool, getCavePayroll, getCaveV2Forecast, getRootAllowance, getServantRecruitPlan, getSpiritRootUpgradePlan,
  migrateCultivationRulesV2, migrateCultivationV3, migrateQiEconomyV1, migrateQiEconomyV2, PET_QI_V2_PRICES, qiV2Array,
  QI_V2_ARRAY, qiV2GongfaPrice, GONGFA, ITEM_CONFIG, releaseHistoricalQi, recruitCaveServant, settleQiV2Cutover, testSpiritRoots,
  unitsToMicros, upgradeSpiritArray, upgradeSpiritRoot, validPlayerSaveState, withdrawQiEconomy, type PlayerState,
} from '../index';

const now = 1700000000000;
const micros = unitsToMicros;
const legacy = () => migrateCultivationRulesV2(migrateCultivationV3(createInitialPlayerState(),now),now);
// Historical V2 goldens remain frozen; joint rules have their own economic/migration suite.
const fresh = () => {
  const p=applyDailyStaminaReset(migrateQiEconomyV2(legacy(),now,true),20000);
  delete p.qiV2!.balanceVersion; delete p.qiV2!.poolEscrow; delete p.qiV2!.balanceMigration;
  return p;
};
function future(level: number) {
  const player = fresh();
  player.worldLayer = 'dajin';
  player.spiritArrayLevel = level;
  return player;
}
function qiRealm(player: PlayerState) {
  player.realm = {realmId:'qi',periodIndex:0,layer:1,cultivationMicro:'0'};
  player.lifespan.base = 130;
}

describe('历史灵气与洞府V2合同', () => {
  it('精确曲线、价格与安全范围', () => {
    const expected = [
      [1,150,1,1,50,40,80],[2,159,2,2,55,44,88],[3,169,2,4,60,48,95],
      [15,340,3,22,165,132,263],[40,1456,10,62,1376,1101,2201],
      [60,4669,32,93,7526,6021,12042],[87,22512,151,136,74659,59727,119454],
      [88,23862,160,137,81281,65025,130049],[220,52248732,348325,345],
    ];
    for (const [level,cap,rate,uses,iron,wood,herb] of expected) {
      const row = qiV2Array(level);
      expect([row.capacity,row.perRound,row.rootUses]).toEqual([cap,rate * 3,uses]);
      expect(row.upgradeCost).toEqual(iron === undefined ? null : {iron,wood,herb});
    }
    expect(QI_V2_ARRAY.every((row,i)=>!i || row.capacity>QI_V2_ARRAY[i-1].capacity &&
      row.perRound>=QI_V2_ARRAY[i-1].perRound)).toBe(true);
    expect(CAVE_V2_LEVELS.every(row=>Object.values(row).every(x=>Number.isSafeInteger(micros(x.capacity))))).toBe(true);
    expect(PET_QI_V2_PRICES.map(x=>x.feedQi)).toEqual([29,69,164,392]);
    expect(PET_QI_V2_PRICES.map(x=>x.breakthroughQi)).toEqual([95,227,544,null]);
    expect(PET_QI_V2_PRICES.map(x=>x.minimumArrayLevelByCapacityForFeed)).toEqual([1,1,3,18]);
    const prices = [
      ['white',[12,24]],['green',[90,135,155,165,180,201,229,274]],
      ['blue',[190,212,249,296,363,473,613,818]],['purple',[407,525,690,914,1209,1621,2280,3419]],
    ] as const;
    for (const [tier,expected] of prices) {
      const form=GONGFA.flatMap(skill=>skill.forms).find(entry=>entry.tier===tier)!;
      expect(form.levels.flatMap(row=>row.upgradeToNextQiCost===null ? [] : [qiV2GongfaPrice(row.upgradeToNextQiCost)])).toEqual(expected);
    }
    expect(qiV2GongfaPrice(GONGFA.find(skill=>skill.evolution)!.evolution!.spiritQi)).toBe(813);
  });

  it('公共五秒与洞府十秒保留相位，首阵满后准确散失', () => {
    const p = fresh();
    expect(validPlayerSaveState(p)).toBe(true);
    const almost = applyCultivationTime(p,4999).nextState;
    expect(almost.spiritQi).toBe(0);
    expect(applyCultivationTime(almost,1).nextState.spiritQi).toBe(3);
    expect(applyCultivationTime(p,9999).nextState.resources.food).toBe(0);
    expect(applyCultivationTime(p,10000).nextState.resources.food).toBe(micros(35));
    const full = applyCultivationTime(p,250000).nextState;
    expect([full.spiritQi,full.qiV2?.lost]).toEqual([150,'0']);
    expect(applyCultivationTime(full,5000).nextState.qiV2?.lost).toBe('3');
  });

  it('开局第23轮备齐升阵，缺粮自动续产且ETA使用实际付薪轮', () => {
    const state = fresh();
    qiRealm(state);
    expect(getCaveV2Forecast(state,'garden').eta).toEqual({status:'waiting',milliseconds:350000});
    const tail = applyCultivationTime(state,3000).nextState;
    expect(getCaveV2Forecast(tail,'garden').eta).toEqual({status:'waiting',milliseconds:347000});
    const one = applyCultivationTime(state,10000).nextState;
    expect(getCavePayroll(one)).toMatchObject({gross:35,wages:50,canPay:true});
    expect(one.caveHalted).toBe(true);
    const two = applyCultivationTime(one,10000).nextState;
    expect([two.caveHalted,two.resources.food,two.resources.wood]).toEqual([false,micros(20),micros(5)]);
    const { nextState,summary } = applyCultivationTime(state,230000);
    expect([summary.cavePaidRounds,nextState.resources.food,nextState.resources.wood]).toEqual([16,micros(5),micros(80)]);
    const upgraded = upgradeSpiritArray(nextState);
    expect(upgraded.ok).toBe(true);
    expect(upgraded.nextState.resources).toMatchObject({wood:micros(40),herb:0,iron:micros(30)});
  });

  it('批量发薪与逐轮对拍，覆盖满仓、持平和工资高于仓容', () => {
    for (const capacity of [20,50,480])
      for (const gross of [0,5,35,40,100])
        for (const wages of [0,20,40,50,600])
          for (const start of [0,Math.floor(capacity/2),capacity]) {
            let food=start,paid=0;
            for (let k=1;k<=64;k++) {
              if (Math.min(capacity,food+gross)>=wages) {
                paid++;
                food=Math.min(capacity,food+gross-wages);
              } else food=Math.min(capacity,food+gross);
              expect(cavePayrollAfter(start,capacity,gross,wages,k)).toEqual({food,paid});
            }
          }
    const state = fresh();
    state.caveServants = {farm:8,garden:1,mine:1,forest:0,vein:0};
    state.resources.herb = micros(120);
    expect(getCaveV2Forecast(state,'garden').eta.status).toBe('full');
    const result = applyCultivationTime(state,10000);
    expect(result.summary.cavePaidRounds).toBe(1);
    expect(result.summary.materialsLostMicro?.herb).toBe(micros(5));
    expect(result.nextState.resources).toMatchObject({food:0,herb:micros(120),iron:micros(5)});
  });

  it('招募在花费前校验库存与粮仓，旧固定岗位上限失效', () => {
    const p = fresh();
    p.caveServants = {farm:10,forest:0,garden:0,mine:0,vein:0};
    expect(getServantRecruitPlan(p)).toMatchObject({cost:100,reason:'insufficient_food'});
    expect(applyCultivationTime(p,90000).nextState.resources.food).toBe(micros(450));
    const after = applyCultivationTime(p,20000).nextState;
    const recruited = recruitCaveServant(after);
    expect(recruited).toMatchObject({ok:true,detail:{owned:11,cost:100}});
    expect(getServantRecruitPlan(recruited.nextState)).toMatchObject({cost:200,idle:1,available:0});
    const placed = assignServants(recruited.nextState,'vein',1);
    expect(placed.ok).toBe(true);
    expect(getCaveV2Forecast(placed.nextState,'vein').eta).toEqual({status:'waiting',milliseconds:1920000});
    recruited.nextState.qiV2!.recruited = 4;
    expect(getServantRecruitPlan(recruited.nextState)).toMatchObject({cost:500,reason:'insufficient_capacity'});
  });

  it('独立储池、整轮溢出与跨日结算，下架丹药不可兑换', () => {
    const prior = future(87);
    prior.spiritQi=qiV2Array(87).capacity;
    expect(applyCultivationTime(prior,5000).summary.qiIncome).toEqual({base:0,reserve:0,lost:453,produced:453});
    const p = future(88);
    p.spiritQi=23859;
    const after=applyCultivationTime(p,5000);
    expect(after.summary.qiIncome).toEqual({base:3,reserve:477,lost:0,produced:480});
    const batch=applyCultivationTime(after.nextState,3600000).nextState;
    expect(batch.qiV2?.pool).toBe('346077');
    let online=after.nextState;
    for(let k=0;k<720;k++) online=applyCultivationTime(online,5000).nextState;
    expect(online.qiV2?.pool).toBe(batch.qiV2?.pool);
    const long=applyCultivationTime(batch,90000000);
    expect(long.summary.qiIncome?.produced).toBe(8640000);
    expect(long.summary.caveRounds).toBe(8640);
    expect(withdrawQiEconomy(batch,'pool','qi',1).nextState).toBe(batch);
    batch.qiV2!.pool='900000';
    const trade=exchangeQiPool(batch,'healing_pill',3);
    expect(trade).toMatchObject({ok:false,reason:'item_unavailable'});
    expect(trade.nextState).toBe(batch);
    expect(trade.nextState.qiV2?.pool).toBe('900000');
    expect(exchangeQiPool(trade.nextState,'healing_pill',1).nextState).toBe(trade.nextState);
    const full = {...batch, inventory:Array.from({length:ITEM_CONFIG.limits.maxEntries},(_,i)=>({
      instanceId:i+1,itemId:'healing_pill',quantity:1,locked:true,enhanceLevel:0,
    })),inventoryNextId:ITEM_CONFIG.limits.maxEntries+1};
    expect(exchangeQiPool(full,'healing_pill',1).nextState).toBe(full);
    const tomorrow=applyDailyStaminaReset(trade.nextState,20001);
    expect(exchangeQiPool(tomorrow,'healing_pill',1)).toMatchObject({ok:false,reason:'item_unavailable'});
    expect(exchangeQiPool(tomorrow,'insight_pill',1).nextState).toBe(tomorrow);
  });

  it('首次测灵和首升独立，不限培养次数只受主阵上限，各系一阶升二阶基础价150', () => {
    const untested=fresh();
    expect(Object.values(untested.spiritRoots.stages)).toEqual([1,1,1,1,1]);
    expect(getSpiritRootUpgradePlan(untested,'earth').insufficientReason).toBe('untested');
    const measured=testSpiritRoots(untested,7,3).nextState;
    expect(testSpiritRoots(measured,7,3).nextState).toBe(measured);
    measured.spiritQi=150;
    for(const id of ['earth','wood','fire','water','metal'] as const)
      expect(getSpiritRootUpgradePlan(measured,id).qiCost).toBe(measured.spiritRoots.affinity.includes(id)?132:150);
    measured.spiritRoots.affinity=[];
    const raised=upgradeSpiritRoot(measured,'earth').nextState;
    raised.spiritQi=150;
    // 额度已用完也不再拦截：其他根的一阶→二阶仍按 150 可培养
    expect(getRootAllowance(raised).available).toBe(0);
    expect(getSpiritRootUpgradePlan(raised,'wood')).toMatchObject({qiCost:150,upgradeable:true,insufficientReason:null});
    // 二阶升三阶基础价 159，超出 1 级主阵上限 150 → 只由灵气上限拦截
    expect(getSpiritRootUpgradePlan(raised,'earth')).toMatchObject({qiCost:159,insufficientReason:'insufficient_capacity'});
    raised.spiritArrayLevel=2;
    raised.spiritRoots.affinity=[];
    expect(getSpiritRootUpgradePlan(raised,'earth').qiCost).toBe(159);
    expect(getSpiritRootUpgradePlan(raised,'wood').qiCost).toBe(150);
  });

  it('土六阶和水七阶分别报价、扣款，培养顺序不改变总花费', () => {
    const p=testSpiritRoots(fresh(),7,3).nextState;
    qiRealm(p);
    p.spiritArrayLevel=20;
    p.spiritQi=qiV2Array(20).capacity;
    p.spiritRoots.stages={metal:3,wood:3,water:7,fire:3,earth:6};
    p.spiritRoots.affinity=['fire'];
    expect(getSpiritRootUpgradePlan(p,'earth').qiCost).toBe(201);
    expect(getSpiritRootUpgradePlan(p,'water').qiCost).toBe(213);
    const soil=upgradeSpiritRoot(p,'earth');
    const water=upgradeSpiritRoot(p,'water');
    expect(soil).toMatchObject({ok:true,detail:{qiCost:201,stageAfter:7}});
    expect(water).toMatchObject({ok:true,detail:{qiCost:213,stageAfter:8}});
    expect(getSpiritRootUpgradePlan(soil.nextState,'water').qiCost).toBe(213);
    expect(getSpiritRootUpgradePlan(water.nextState,'earth').qiCost).toBe(201);
    expect(getSpiritRootUpgradePlan(soil.nextState,'earth').qiCost).toBe(213);
    const both=upgradeSpiritRoot(soil.nextState,'water').nextState;
    expect(both.spiritQi).toBe(p.spiritQi-414);
    expect(upgradeSpiritRoot(water.nextState,'earth').nextState).toEqual(both);
  });

  it('各系逐阶查价，其他根只通过共鸣影响折扣，亲和与共鸣取高', () => {
    const p=testSpiritRoots(fresh(),7,3).nextState;
    p.spiritRoots.affinity=['fire'];
    for(let stage=1;stage<40;stage++){
      p.spiritRoots.stages.water=stage;
      expect(getSpiritRootUpgradePlan(p,'water').baseCost).toBe(qiV2Array(stage).capacity);
      expect(qiV2Array(stage+1).capacity).toBeGreaterThan(qiV2Array(stage).capacity);
    }
    p.spiritRoots.stages={metal:10,wood:10,water:10,fire:10,earth:9};
    const baseCost=qiV2Array(10).capacity;
    expect(getSpiritRootUpgradePlan(p,'water').qiCost).toBe(baseCost);
    p.spiritRoots.stages.earth=10;
    expect(getSpiritRootUpgradePlan(p,'water')).toMatchObject({baseCost,qiCost:Math.ceil(baseCost*98/100)});
    expect(getSpiritRootUpgradePlan(p,'fire')).toMatchObject({baseCost,qiCost:Math.ceil(baseCost*88/100)});
  });

  it('旧档保留历史额度，报价仍只按单根当前阶数', () => {
    const old=migrateQiEconomyV1(legacy(),now);
    qiRealm(old);
    old.spiritArrayLevel=15;
    old.spiritRoots.stages={metal:7,wood:7,water:7,fire:7,earth:7};
    old.spiritRoots.affinity=['fire'];
    const p=migrateQiEconomyV2(old,now+1000);
    expect(p.qiV2).toMatchObject({rootTested:true,rootAllowance:8});
    expect(getRootAllowance(p)).toMatchObject({used:30,total:22,available:0});
    p.spiritArrayLevel=16;
    expect(getRootAllowance(p)).toMatchObject({used:30,total:24,available:2,nextUse:23});
    const base=getSpiritRootUpgradePlan(p,'metal');
    const discounted=getSpiritRootUpgradePlan(p,'fire');
    expect(base.baseCost).toBe(qiV2Array(7).capacity);
    expect(discounted.qiCost).toBe(Math.ceil(base.baseCost*88/100));
    expect(discounted.discountSource).toBe('affinity');
  });

  it('保留独立V1切点、旧余额、负粮与微单位尾数并可重放', () => {
    const old=migrateQiEconomyV1(legacy(),now);
    old.spiritQi=1000;
    old.qiEconomy!.escrow.qi=199000;
    old.resources.food=-79;
    old.resources.wood=micros(240)+93;
    const converted=migrateQiEconomyV2(old,now+1000);
    expect(converted.spiritQi).toBe(150);
    expect(converted.qiV2).toMatchObject({frozen:'199850',pool:'0',warehouseEscrow:{wood:93},
      migration:{sourceRules:1,sourceWarehouses:{food:-79}}});
    expect(migrateQiEconomyV2(converted,now+5000)).toBe(converted);
    const futureWorld={...converted,worldLayer:'dajin' as const,spiritArrayLevel:88,qiV2:structuredClone(converted.qiV2!)};
    releaseHistoricalQi(futureWorld);
    releaseHistoricalQi(futureWorld);
    expect(futureWorld.qiV2).toMatchObject({pool:'199850',frozen:'0',migration:{transferredHistorical:'199850'}});
    expect(validPlayerSaveState(JSON.parse(JSON.stringify(converted)))).toBe(true);
    const transition=settleQiV2Cutover(legacy(),15000,{prefixMs:4999,effectiveAt:now+4999});
    const manual = applyCultivationTime(migrateQiEconomyV2(applyCultivationTime(legacy(),4999).nextState,now+4999),10001);
    expect(transition.nextState).toEqual(manual.nextState);
  });
});
