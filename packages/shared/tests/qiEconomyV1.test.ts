import { describe, expect, it } from 'vitest';
import * as g from '..';
import vectors from './fixtures/qiEconomyAcceptanceVectors.json';

const NUMERIC_AT = 1_800_000_000_000;
const RULES_AT = NUMERIC_AT + 1000;
const QI_AT = RULES_AT + 1000;
const HOUR = 3_600_000;

function beforeQi(index?: number) {
  const p = g.createInitialPlayerState();
  if (index !== undefined) {
    const { realmId, periodIndex, layer } = g.CULTIVATION_CURVE_V12[index];
    p.realm = { realmId, periodIndex, layer, cultivationMicro: 0 };
    p.lifespan.base = g.getRealmConfig(realmId).baseLifespan;
  }
  return g.migrateCultivationRulesV2(g.migrateCultivationV3(p, NUMERIC_AT), RULES_AT);
}
function active(index?: number, level = 1) {
  const state = g.migrateQiEconomyV1(beforeQi(index), QI_AT);
  state.spiritArrayLevel = level;
  return state;
}
function fill(p: g.PlayerState, amount: number) {
  for (const key of g.WAREHOUSE_MATERIALS) p.resources[key] = g.unitsToMicros(amount);
  return p;
}

describe('Qi economy V1 runtime', () => {
  it('loads the frozen levels and exact capacity gates, with separate provisional costs', () => {
    const { arrayLevels, rootStages, facilities } = g.QI_ECONOMY;
    expect(arrayLevels).toHaveLength(60);
    expect(arrayLevels[1].qiCentiPer5s).toBe(275);
    expect(rootStages.slice(1).filter(row => row.enabledInChuanguo)).toHaveLength(40);
    expect(rootStages).toHaveLength(71);
    expect(rootStages[70]).toMatchObject({costToEnter:null,bonusBp:7200,enabledInChuanguo:false});
    expect(facilities.levels).toHaveLength(6);
    for (const [cost, level] of Object.entries(vectors.capacityMinArrayLevelsNoDiscount))
      expect(g.minimumQiArrayLevel(Number(cost))).toBe(level);
    expect([10,20,30,40].map(stage =>
      rootStages.slice(1,stage+1).reduce((total,row)=>total+row.costToEnter!,0))).toEqual(vectors.rootCostsCumulative);
    for (const material of g.WAREHOUSE_MATERIALS) {
      const array = arrayLevels.reduce((sum, row) => sum + (row.costToEnterProvisional?.[material] ?? 0), 0);
      const three = facilities.levels.reduce((sum,row)=>sum + (row.nextUpgradeCostProvisional?.[material] ?? 0), 0) * 3;
      expect(array + three).toBe(vectors.combinedConstructionCostProvisional[material]);
    }
    const invalid = structuredClone(g.QI_ECONOMY);
    invalid.arrayLevels[1].level = 1;
    expect(() => g.validateQiEconomyConfig(invalid)).toThrow();
  });

  it.each(vectors.incomeExamples)('applies the real shared tick for array $level', ({level,baseBefore,reserveBefore,newWholeQi,expected})=>{
    const player = active(level >= 50 ? 120 : level >= 35 ? 60 : level >= 20 ? 30 : undefined, level);
    player.spiritQi = baseBefore;
    player.qiEconomy!.reserve = reserveBefore;
    const ms = level === 35 ? 12*HOUR : level === 60 ? 48*HOUR : 5000;
    const {nextState,summary} = g.applyCultivationTime(player,ms);
    expect(nextState.spiritQi).toBe(expected.baseAfter);
    expect(nextState.qiEconomy!.reserve).toBe(expected.reserveAfter);
    expect(summary.qiIncome).toEqual({base:expected.baseGain,reserve:expected.reserveGain,lost:expected.lost,produced:newWholeQi});
    expect(g.validPlayerSaveState(nextState)).toBe(true);
    if (level === 60) {
      expect(summary.nonCultivationElapsedMs).toBe(24*HOUR);
      const partial = g.applyCultivationTime(player,23*HOUR);
      expect(g.applyCultivationTime(partial.nextState,25*HOUR, HOUR).nextState).toEqual(nextState);
    }
  });

  it('posts only on 5000ms, preserves partial work across actual upgrades and integrates decay', () => {
    const starting = fill(active(0),1200);
    const before = g.applyCultivationTime(starting,4999);
    expect(before.nextState.spiritQi).toBe(0);
    expect(before.nextState.cultivationV3!.phaseMs).toBe(4999);
    expect(g.applyCultivationTime(before.nextState,1).summary.qiIncome?.base).toBe(2);
    let player = g.applyCultivationTime(starting,2000).nextState;
    for (let level=2;level<=5;level++) {
      const upgrade = g.upgradeSpiritArray(player);
      expect(upgrade.ok).toBe(true);
      player = upgrade.nextState;
    }
    expect(player.spiritQi).toBe(0);
    expect(player.qiEconomy?.roundWork).toBe(1600000);
    const finished = g.applyCultivationTime(player,3000);
    expect(finished.nextState.spiritQi).toBe(vectors.partialRoundExample.expected.wholeQi);
    expect(finished.nextState.qiEconomy?.carry).toBe(vectors.partialRoundExample.expected.carryNumerator);
    const aged = active();
    aged.age = aged.lifespan.base;
    aged.injury = {active:true,healAtAge:aged.age+1};
    const one = g.applyCultivationTime(aged,5000);
    expect(one.nextState.qiEconomy!.carry).toBe(1000000);
    expect(one.nextState.spiritQi).toBe(0);
    expect(g.applyCultivationTime(one.nextState,5000).nextState.spiritQi).toBe(1);
    const boundary = active();
    boundary.age = boundary.lifespan.base - 2500/7200000;
    const split = g.applyCultivationTime(boundary,5000);
    expect(split.nextState.qiEconomy!.carry).toBe(500000);
    expect(split.nextState.spiritQi).toBe(1);
    expect(g.applyCultivationTime(g.applyCultivationTime(boundary,1234).nextState,3766).nextState).toEqual(split.nextState);
  });

  it('batches over two hundred million rounds with a work numerator beyond the safe Number range', () => {
    const p = active(120,60);
    p.lifespan.base = 2_000_000;
    const elapsed = 1_000_000_000_000;
    const tick = g.applyCultivationTime(p,elapsed);
    expect(tick.summary.qiIncome).toEqual({base:500000,reserve:1500000,lost:17_998_000_000,produced:18_000_000_000});
    expect(tick.summary.nonCultivationElapsedMs).toBe(24*HOUR);
    expect(tick.nextState.qiEconomy!.carry).toBe(0);
  });

  it('checks realm caps, root eligibility, discount and single-payment capacity', () => {
    expect([undefined,0,30,60,110,120].map(n=>g.getQiRealmCaps(active(n)).array)).toEqual([1,15,25,40,50,60]);
    expect([undefined,0,30,60,110,120].map(n=>g.getQiRealmCaps(active(n)).root)).toEqual([10,10,20,30,40,40]);
    const p = active(120,35);
    expect(g.upgradeSpiritRoot(p,'metal').reason).toBe('untested');
    expect(g.upgradeSpiritArray(fill(active(),1200)).reason).toBe('realm_cap');
    expect(g.upgradeSpiritArray(active(120,60)).reason).toBe('world_cap');
    p.spiritRoots.affinity = ['metal'];
    p.spiritRoots.fateRemark = '已测';
    p.spiritQi = 10000;
    p.qiEconomy!.reserve = 200000;
    expect(g.getSpiritRootUpgradePlan(p,'metal')).toMatchObject({qiCost:88,discountSource:'affinity'});
    const filled = g.withdrawQiEconomy(p,'pool','qi',80000);
    expect(filled).toMatchObject({ok:true,nextState:{spiritQi:90000,qiEconomy:{reserve:120000}}});
    expect(g.withdrawQiEconomy(p,'pool','qi',80001).nextState).toBe(p);
    expect(g.withdrawQiEconomy(active(0,19),'pool','qi',1).reason).toBe('pool_locked');
    for (const [stage,cost] of [[10,3430],[20,19200]]) {
      for (const element of g.SPIRIT_ELEMENTS) p.spiritRoots.stages[element.id] = stage;
      expect(g.getSpiritRootUpgradePlan(p,'metal')).toMatchObject({qiCost:Math.round(g.QI_ECONOMY.rootStages[stage+1].costToEnter!*.88),discountSource:'affinity'});
    }
    p.migrationStudyQiCredit = 108000;
    expect(g.getGongfaPayment(p,108000)).toMatchObject({capacityBlocked:true,qiSpent:0,affordable:false});
    const old = beforeQi(0);
    old.spiritRoots.stages.metal = 20;
    const inherited = g.migrateQiEconomyV1(old,QI_AT);
    expect(g.getSpiritRootUpgradePlan(inherited,'metal')).toMatchObject({inherited:true,insufficientReason:'realm_cap'});
  });

  it('adds the array bonus on the real indexed rate and changes from the next segment', () => {
    for (const {arrayLevel,n,expectedBp} of vectors.realmBonusExamples) {
      const p = active(n,arrayLevel);
      expect(g.getQiCultivationBonusBp(p)).toBe(expectedBp);
      const progress = g.getCultivationProgress(p);
      const expected = BigInt(Number(progress.basePerRoundPoints) * 57600) * BigInt(10000+expectedBp) / 10000n;
      expect(g.applyCultivationTime(p,5000).summary.cultivationGainedMicro).toBe(String(expected));
    }
    expect(g.getQiCultivationBonusBp(active())).toBe(0);
    const p = active(9,5);
    const expense = BigInt(g.getCultivationProgress(p).nextCostMicro!);
    p.realm.cultivationMicro = (expense - 1n).toString();
    p.cultivationV3!.ledger.openingMicro = p.realm.cultivationMicro;
    const first = g.applyCultivationTime(p,5000);
    expect(first.summary.layersAdvanced).toBe(1);
    expect(g.getQiCultivationBonusBp(first.nextState)).toBe(400);
    expect(g.applyCultivationTime(p,10000).nextState).toEqual(g.applyCultivationTime(first.nextState,5000).nextState);
  });

  it('uses the shared stat chain for relative roots and removes old all-stat resonance', () => {
    const p = active(120,55);
    const fixed = g.computeCombatStats(p);
    for (const element of g.SPIRIT_ELEMENTS) p.spiritRoots.stages[element.id] = 40;
    const changed = g.computeCombatStats(p);
    for (const stat of ['evade','accuracy','physicalResist','magicResist'] as const)
      expect(changed[stat]).toBeCloseTo(fixed[stat] * 1.3, 10);
    for (const stat of ['spirit','qiRecovery','speed','crit'] as const)
      expect(changed[stat]).toBe(fixed[stat]);
    const stat = g.getLearnedGongfa(p,p.skills.originSkillId!)!.row.originPercent!.stat;
    const { steps } = g.computeCombatStatsWithBreakdown(p,stat);
    const root = steps.find(source=>source.kind==='root')!;
    const origin = steps.find(source=>source.kind==='origin' && source.relativeBonusBp !== undefined)!;
    expect(origin.after).toBeCloseTo(root.raw*(1+root.factor+origin.factor),8);
    expect(g.createPlayerCombatUnit(p).stats.health).toBe(changed.health);
  });

  it('clamps all ordinary material production and reward paths while preserving exact micro balances', () => {
    const p = fill(active(60,30),4200);
    p.caveFacilityLevels = {farm:1,forest:3,mine:3,garden:3,vein:1};
    expect(g.upgradeSpiritArray(p).reason).toBe('insufficient_capacity');
    expect(g.getSpiritArrayUpgradePlan(p).materials.every(row=>row.minimumLevel===4)).toBe(true);
    for (const id of ['forest','mine','garden'] as const) {
      const upgrade = g.upgradeCaveFacility(p,id);
      expect(upgrade.ok).toBe(true);
      Object.assign(p,upgrade.nextState);
    }
    fill(p,4300);
    expect(g.upgradeSpiritArray(p).nextState.resources).toMatchObject({wood:0,iron:0,herb:0});
    p.caveServants.farm = 10; p.caveServants.forest = 1;
    p.resources.wood = g.warehouseCapacityMicro(p,'wood') - 1;
    const mine = g.settleCaveProduction(p,3600);
    expect(mine.gainedMicro.wood).toBe(1);
    expect(mine.lostMicro!.wood).toBe(g.unitsToMicros(264)-1);
    p.resources.herb = g.warehouseCapacityMicro(p,'herb')-1;
    p.encounter = {elapsedCaveSeconds:18000,triggerCount:1,pending:[{encounterId:'crane',instanceId:1,triggeredAtElapsedSeconds:18000}]};
    expect(g.resolveEncounterChoice(p,1,0,123).detail).toMatchObject({
      resourcesGainedMicro:{herb:1}, resourcesLostMicro:{herb:g.unitsToMicros(3)-1},
    });
    expect(g.facilityMaxLevel(g.getFacilityConfig('farm'),1)).toBe(3);
    expect(g.facilityMaxLevel(g.getFacilityConfig('vein'),1)).toBe(3);
  });

  it('settles legacy prefix once, protects old values and extracts a one-micro tail', () => {
    const old = beforeQi(0);
    old.spiritQi = 199990;
    old.resources.wood = g.unitsToMicros(1200)+1;
    const r = g.settleQiEconomyCutover(old,5000,{effectiveAt:QI_AT,prefixMs:2000});
    const p = r.nextState;
    expect(p.qiEconomy).toMatchObject({reserve:0,carry:400000,roundWork:0,escrow:{qi:198998,wood:1}});
    expect(r.summary.qiIncome).toMatchObject({base:8,reserve:0,lost:1,produced:9});
    expect(p.spiritQi + p.qiEconomy!.escrow.qi).toBe(199998);
    expect(g.migrateQiEconomyV1(p,QI_AT)).toBe(p);
    p.resources.wood -= 1;
    expect(g.withdrawQiEconomy(p,'escrow','wood',1)).toMatchObject({ok:true,nextState:{resources:{wood:g.unitsToMicros(1200)},qiEconomy:{escrow:{wood:0}}}});
    expect(g.validPlayerSaveState(p)).toBe(true);
  });
});
