import { expect, it } from 'vitest';
import * as g from '../index';
import { deepFreeze } from './deepFreeze';

const epoch = 1_800_000_000;
const seed = (keyLow: number) => ({ keyLow, keyHigh: 92 });
function player() {
  let p = g.createInitialPlayerState();
  p.realm.realmId = 'jindan';
  p.lifespan.base = g.getRealmConfig('jindan').baseLifespan;
  p = g.joinSect(p, 'yingyue').nextState;
  p = g.enableManualTribulation(g.migrateCultivationRulesV2(g.migrateCultivationV3(p, 1), 1));
  p = g.advanceSectDay(p, epoch);
  const ids = ['gf_yingyue_attack_blue_b', 'gf_yingyue_attack_blue_a', 'gf_yingyue_attack_green'];
  for (const id of ids) {
    g.grantGongfa(p, id);
    p.skills.learned[id].level = p.sect.manuals[id].level = 9;
  }
  return g.setActiveSkillOrder(p, ids).nextState;
}
const fight = (p: g.PlayerState, floor: number, key: number) =>
  g.challengeHeartBarrier(p, p.sect.dayIndex, floor, seed(key));

it('深度闭关逐层结算共六小时，普通闭关、闭关令及其他生产独立，跨日重置', () => {
  let p = player();
  const before = structuredClone(p);
  const gains: string[] = [];
  for (const [i, key] of [0, 3, 157].entries()) {
    const floor = i + 1;
    const plan = g.getDeepRetreatPlan(p);
    expect(plan.stage).toEqual({ strength: 100 + i * 30, seconds: floor * 3600 });
    gains.push(g.getTimedCultivationPlan(p, floor * 3600, false).gainMicro);
    deepFreeze(p);
    const r = fight(p, floor, key);
    expect(r.ok).toBe(true);
    const q = r.nextState;
    expect(q.sect.deepRetreat?.report.winner).toBe('player');
    expect(q.sect.deepRetreat?.gains).toEqual(gains);
    expect(q.cultivationV3!.ledger.retreatMicro).toBe(String(gains.reduce((n,x) => n + BigInt(x), 0n)));
    expect(g.validPlayerSaveState(q)).toBe(true);
    p = g.prepareCloudPlayerSave(q).state;
    expect(fight(p, floor, key).nextState).toBe(p);
  }
  expect(g.getDeepRetreatPlan(p).stage).toBeUndefined();
  expect(fight(p, 4, 0).ok).toBe(false);
  expect(g.doDailySectRetreat(p).ok).toBe(true);
  expect(g.retreatTokensLeft(p)).toBe(g.retreatTokensLeft(before));
  for (const k of ['age','resources','inventory','stamina','equipmentSlots'] as const) expect(p[k]).toEqual(before[k]);
  const next = g.advanceSectDay(p, epoch + 86400);
  expect(g.getDeepRetreatPlan(next).floor).toBe(1);
  expect(g.challengeHeartBarrier(next,p.sect.dayIndex,1,seed(0)).ok).toBe(false);
  expect(fight(next,1,0).ok).toBe(true);
});

it('首层失利和次层失利都终止当日挑战，前层收益不回退，换门派不能刷新', () => {
  const initial = player();
  for (const [p, floor, key] of [[initial, 1, 1], [fight(initial, 1, 0).nextState, 2, 0]] as const) {
    const failed = fight(p, floor, key).nextState;
    expect(g.getDeepRetreatPlan(failed).failed).toBe(true);
    expect(failed.cultivationV3).toEqual(p.cultivationV3);
    expect(failed.realm).toEqual(p.realm);
    expect(failed.sect.deepRetreat?.gains).toHaveLength(floor - 1);
    expect(fight(failed, floor, 3).ok).toBe(false);
    const rejoined = g.joinSect(g.betraySect(failed).nextState, 'qingyun').nextState;
    expect(rejoined.sect.currentSectId).toBe('qingyun');
    expect(fight(rejoined, 1, 0).ok).toBe(false);
    expect(g.getDeepRetreatPlan(rejoined).failed).toBe(true);
  }
});

it('玩家保留装备加成，心障只有裸装面板，双方移除灵兽和助战，功法与本命法宝完整镜像', () => {
  let p = player();
  p.resources.spiritStone = g.unitsToMicros(20000);
  for (const id of g.ART.raw) p = g.addItem(p,id,3).nextState;
  p = g.executeArtifact(p,1,{type:'craft',form:0,prefix:0,middle:0},seed(1),1).nextState;
  p = g.executeArtifact(p,2,{type:'equip',id:1},seed(1),1).nextState;
  const naked = g.createPlayerCombatUnit(p);
  expect(naked.artifact).toBeDefined();
  for (const slot of g.EQUIPMENT_SLOT_IDS) {
    p = g.addItem(p,'commerce_jindan_'+slot).nextState;
    p = g.equipGear(p,p.inventory.at(-1)!.instanceId).nextState;
    p.equipmentSlots[slot]!.enhanceLevel = 10;
  }
  expect(g.computeCombatStats(p).attack).toBeGreaterThan(naked.stats.attack);
  const geared = g.createPlayerCombatUnit(p);
  p.companions.activeIds = ['test'];
  if (p.pets) p.pets.activePetId = 1;
  deepFreeze(p);
  for (const {strength} of g.HEART_BARRIERS) {
    const duel = g.heartBarrierDuel(p, strength);
    expect(duel.player).toEqual(geared);
    const health = naked.health * (strength / 100);
    expect(duel.enemy).toEqual({...naked, id:'heart_barrier', name:'心障', health,
      stats:{...naked.stats, health, attack:naked.stats.attack * (strength/100)}});
    expect(g.runBattle(duel.player,duel.enemy,seed(1)).roster?.map(x=>x.id)).toEqual(['player','heart_barrier']);
  }
});

it('拒绝越层、未入门、境界不足、伪造回执和储备溢出，不消耗当日机会', () => {
  const p = player();
  expect(fight(p,2,0).ok).toBe(false);
  expect(fight(g.betraySect(p).nextState,1,0).ok).toBe(false);
  const command = {type:'deepRetreat',day:p.sect.dayIndex,floor:1} as const;
  expect(g.clientActionSchema.safeParse({kind:'sect',command:{...command,won:true}}).success).toBe(false);
  const q = fight(p,1,0).nextState;
  q.sect.deepRetreat!.gains = [];
  expect(g.validPlayerSaveState(q)).toBe(false);
  const lower = structuredClone(p);
  lower.realm.realmId = 'foundation';
  expect(fight(lower,1,0).reason).toBe('deep_retreat_unavailable');
  p.realm.cultivationMicro = String(BigInt(g.getCultivationPeriodCapPoints(p))*BigInt(g.CULTIVATION_MICROS_PER_POINT));
  p.cultivationV3!.ledger.openingMicro = p.realm.cultivationMicro;
  expect(fight(p,1,0).reason).toBe('retreat_storage_full');
  expect(fight(p,1,0).nextState).toBe(p);
});

it('旧存档移除收藏与旧底蕴，保留满级功法和配招', () => {
  const p = player();
  const old = {...p, daoCodex:['gf_yingyue_attack_blue_b:blue'], legacyCodexGrants:{old:{attack:500}}};
  const next = g.prepareCloudPlayerSave(old).state;
  expect(next).not.toHaveProperty('daoCodex');
  expect(next).not.toHaveProperty('legacyCodexGrants');
  expect(next.skills).toEqual(p.skills);
  expect(g.computeCombatStats(next)).toEqual(g.computeCombatStats(p));
});
