import { describe, it, expect } from 'vitest';
import {
  ART,
  advanceArtifactTime,
  artifactBonuses,
  artifactName,
  artifactStock,
  artifactRefund,
  artifactIntentSchema,
  validArtifacts,
  executeArtifact,
  createInitialPlayerState,
  unitsToMicros,
  addItem,
  artifactStrengthMaterials,
  freeWashes,
  getRealmBaseAttributes,
  getRealmConfig,
  clonePlayerState,
  applyTimeTick,
  validPlayerSaveState,
  prepareCloudPlayerSave,
  clientActionSchema,
  type ArtifactIntent,
  type PlayerState,
} from '../index';
const seed = { keyLow: 101, keyHigh: 32 };
const base = { form: 0, prefix: 0, middle: 21, skill: 0, passive: 0, trigger: 1, branch: -1 };
const make = { type: 'craft' as const, form: 0, prefix: 0, middle: 21 };
const wash = { type: 'wash' as const, id: 1, count: 1, target: -1, minimum: 0, locks: [], budget: 0 };
function init(count = 300) {
  let p = createInitialPlayerState();
  p.realm = { ...p.realm, realmId: 'jindan' };
  p.lifespan.base = getRealmConfig('jindan').baseLifespan;
  p.resources.spiritStone = unitsToMicros(300000);
  p.resources.iron = unitsToMicros(6000);
  p.spiritQi = 10000;
  for (const id of [...ART.raw, ...ART.fuel]) p = addItem(p, id, count).nextState;
  return p;
}
function run(p: PlayerState, intent: ArtifactIntent, now = 1000) {
  const r = executeArtifact(p, p.artifacts.serial + 1, intent, seed, now);
  if (!r.ok) throw Error(r.reason);
  expect(validArtifacts(r.nextState)).toBe(true);
  return r.nextState;
}
function full() {
  let p = run(init(), make);
  for (let n = 1; n <= 10; n++)
    p = run(p, { type: 'strength', id: 1, raw: artifactStrengthMaterials(p.artifacts.list[0]) });
  return p;
}
function purple() {
  let p = full();
  expect(executeArtifact(p, 12, { type: 'ascend', id: 1 }, seed, 0).ok).toBe(false);
  p.realm.realmId = 'yuanying';
  p.lifespan.base = getRealmConfig('yuanying').baseLifespan;
  p = run(p, { type: 'fire' });
  expect(executeArtifact(p, 13, { type: 'ascend', id: 1 }, seed, 0).ok).toBe(false);
  p.forging = {
    version: 1,
    apprenticed: true,
    rank: 2,
    manualRanks: [1, 2],
    crafted: {},
    actionId: 0,
    lastReceipt: null,
  };
  return run(p, { type: 'ascend', id: 1 });
}
describe('本命法宝', () => {
  it('金丹前无实例，严格验证词库、序号、材料、六件上限', () => {
    const p = init(18);
    expect(executeArtifact(createInitialPlayerState(), 1, make, seed, 1).ok).toBe(false);
    expect(artifactIntentSchema.safeParse({ ...make, prefix: 50 }).success).toBe(false);
    expect(
      clientActionSchema.safeParse({ kind: 'artifact', serial: 1, intent: make, level: 5 }).success,
    ).toBe(false);
    expect(artifactIntentSchema.safeParse({ ...make, form: 16 }).success).toBe(false);
    expect(artifactIntentSchema.safeParse({ ...make, skill: 2 }).success).toBe(false);
    const before = structuredClone(p);
    p.inventory[0].locked = true;
    expect(executeArtifact(p, 1, make, seed, 1).nextState).toBe(p);
    p.inventory[0].locked = false;
    let q = run(p, make);
    expect(p).toEqual(before);
    expect(executeArtifact(q, 1, make, seed, 1).ok).toBe(false);
    expect(artifactName(q.artifacts.list[0])).toBe('太虚聚灵剑');
    for (let i = 1; i < 6; i++) q = run(q, { ...make, form: i });
    expect(artifactStock(q)).toEqual([0, 0, 0, 0]);
    expect(executeArtifact(q, 7, make, seed, 1).ok).toBe(false);
    expect(
      new Set(ART.forms.flatMap((f) => ART.prefix.flatMap((a) => ART.middle.map((b) => a + b + f)))).size,
    ).toBe(40800);
  });
  it('四料逐级等量增长，错配、过期报价或任一不足均不扣费', () => {
    expect(ART.strengthSets.flat()).toEqual(Array.from({ length: 20 }, (_, i) => i + 3));
    const p = run(init(6), make);
    const strengthen = (raw: number[]) => executeArtifact(p, 2, { type: 'strength', id: 1, raw }, seed, 1);
    for (const wrong of [[1, 0, 0, 0], [2, 3, 3, 4], [4, 4, 4, 4]]) {
      expect(strengthen(wrong).ok).toBe(false);
    }
    p.inventory.find((i) => i.itemId === ART.raw[3])!.locked = true;
    const snapshot = structuredClone(p);
    expect(strengthen([3, 3, 3, 3]).ok).toBe(false);
    expect(p).toEqual(snapshot);
    p.inventory.find((i) => i.itemId === ART.raw[3])!.locked = false;
    const q = run(p, { type: 'strength', id: 1, raw: [3, 3, 3, 3] });
    expect(artifactStock(q)).toEqual([0, 0, 0, 0]);
    expect(q.artifacts.list[0].paid).toEqual([6, 6, 6, 6]);
  });
  it('旧蓝阶和紫阶沿用历史实付，后续按新级别扣费，分解不虚增', () => {
    for (const p of [full(), purple()]) {
      const x = p.artifacts.list[0];
      x.plus = 6;
      x.paid = x.grade ? [13, 13, 13, 12] : [10, 3, 3, 3];
      x.paidSpirit[1] = x.grade ? 6 : 0;
      if (x.grade) p.artifacts.spirits[1] = 1;
      expect(validArtifacts(p)).toBe(true);
      const saved = prepareCloudPlayerSave(p).state;
      const raw = ART.raw.map(() => x.grade ? 19 : 9);
      const q = run(saved, { type: 'strength', id: 1, raw });
      const y = q.artifacts.list[0];
      expect(y.paid).toEqual(x.grade ? [32, 32, 32, 31] : [19, 12, 12, 12]);
      expect(artifactRefund(y).raw).toEqual(x.grade ? [25, 25, 25, 24] : [15, 9, 9, 9]);
      expect(prepareCloudPlayerSave(q).state.artifacts.list[0]).toEqual(y);
      y.paid[0] += 10;
      y.paid[1] -= 10;
      expect(validArtifacts(q)).toBe(false);
    }
  });
  it('蓝紫全流程对账、开炉、跨档、返还', () => {
    let p = purple();
    expect(p.resources.spiritStone).toBe(unitsToMicros(300000 - 22500 - 5000));
    expect(artifactStock(p, ART.fuel)).toEqual([295, 295, 295, 295]);
    expect(p.artifacts.list[0].runes[0]).toEqual(full().artifacts.list[0].runes[0]);
    p = run(p, { type: 'forge', grade: 1, count: 10 });
    advanceArtifactTime(p, 4999);
    expect(p.artifacts.spirits[1]).toBe(0);
    advanceArtifactTime(p, 45001);
    expect(p.artifacts.spirits[1]).toBe(10);
    for (let i = 0; i < 10; i++) p = run(p, { type: 'strength', id: 1, raw: artifactStrengthMaterials(p.artifacts.list[0]) });
    expect(p.resources.spiritStone).toBe(unitsToMicros(300000 - 44500));
    expect(artifactStock(p)).toEqual([31, 31, 31, 31]);
    expect(artifactRefund(p.artifacts.list[0]).raw).toEqual([207, 207, 207, 207]);
    p = run(p, { type: 'salvage', id: 1 });
    expect(artifactStock(p)).toEqual([238, 238, 238, 238]);
    expect(p.artifacts.spirits[1]).toBe(8);
    expect(executeArtifact(p, p.artifacts.serial + 1, { type: 'salvage', id: 1 }, seed, 2).ok).toBe(false);
  });
  it('材料不足时下一炉暂停，恢复不追溯', () => {
    let p = purple();
    p.resources.spiritStone = unitsToMicros(200);
    p = run(p, { type: 'forge', grade: 1, count: 2 });
    advanceArtifactTime(p, 1e6);
    expect(p.artifacts.job).toMatchObject({ left: 1, remainingMs: 0 });
    expect(p.artifacts.spirits[1]).toBe(1);
    p.resources.spiritStone = unitsToMicros(200);
    advanceArtifactTime(p, 5000);
    expect(p.artifacts.spirits[1]).toBe(1);
    p = run(p, { type: 'resumeForge' });
    advanceArtifactTime(p, 5000);
    expect(p.artifacts.job).toBeNull();
    expect(p.artifacts.spirits[1]).toBe(2);
  });
  it('佩戴与卸下共用冷却，温养只算主件，按日截断', () => {
    const p = run(run(run(init(), make), make), { type: 'equip', id: 1 });
    const frozen = structuredClone(p);
    expect(executeArtifact(p, 4, { type: 'equip', id: 2 }, seed, 900999).ok).toBe(false);
    expect(executeArtifact(p, 4, { type: 'salvage', id: 1 }, seed, 901000).ok).toBe(false);
    const q = applyTimeTick(p, 108000).nextState;
    expect(q.artifacts.list.map((v) => v.warmMs)).toEqual([86400000, 0]);
    expect(p).toEqual(frozen);
    const r = run(q, { type: 'equip', id: 1 }, 901000);
    expect(executeArtifact(r, 5, { type: 'equip', id: 2 }, seed, 901001).ok).toBe(false);
    expect(run(r, { type: 'equip', id: 2 }, 1801000).artifacts.equipped).toBe(2);
  });
  it('两件独立开槽、共用首悟、分解不重发，未觉醒无法偷升或重塑', () => {
    let p = run(run(init(), make), make);
    const deny = (intent: ArtifactIntent) =>
      expect(executeArtifact(p, p.artifacts.serial + 1, intent, seed, 1).nextState).toBe(p);
    const skill = { type: 'awaken', id: 1, slot: 'skill', choice: 0 } as const;
    const passive = { ...skill, slot: 'passive' } as const;
    const change = { ...base, type: 'reshape' as const, id: 1, trigger: 0, raw: [0, 0, 0, 0] };
    expect(p.artifacts.learned).toEqual([]);
    deny({ type: 'learn', skill: 0 });
    deny(wash);
    deny(change);
    const early = run(p, { type: 'equip', id: 1 });
    expect(early.artifacts.list[0]).toMatchObject({
      level: 0,
      passiveLevel: 0,
      skill: -1,
      passive: -1,
      runes: [],
    });
    for (const id of [1, 2]) {
      for (let i = 1; i <= 8; i++) {
        deny({ ...skill, id });
        if (i <= 5) deny({ ...passive, id });
        p = run(p, { type: 'strength', id, raw: artifactStrengthMaterials(p.artifacts.list[id - 1]) });
        expect(p.artifacts.list[id - 1].runes.length).toBe(Number(i >= 3));
        if (i === 5) {
          deny({ ...passive, id, choice: 16 });
          p = run(p, { ...passive, id });
          p = run(p, { type: 'passive', id });
          deny({ type: 'passive', id });
        }
      }
      deny({ ...change, id });
      deny({ type: 'skill', id });
      deny({ ...skill, id, choice: id === 1 ? 1 : 6 });
      p = run(p, { ...skill, id });
      expect(p.artifacts.learned).toEqual([0]);
      deny({ ...change, id, trigger: 1 });
      deny({ ...skill, id });
      if (id === 1) p = run(p, { type: 'skill', id });
    }
    expect(p.artifacts.list.map((x) => x.level)).toEqual([2, 1]);
    deny({ type: 'skill', id: 1 });
    p = run(run(p, { type: 'salvage', id: 1 }), { type: 'salvage', id: 2 });
    expect(p.artifacts.learned).toEqual([0]);
    deny({ type: 'learn', skill: 6 });
  });
  it('蓝满双槽上限三级，升紫可重塑一次，紫 +5 四级，紫满五级选分支', () => {
    const awake = (p: PlayerState) =>
      run(run(p, { type: 'awaken', id: 1, slot: 'passive', choice: 0 }), {
        type: 'awaken',
        id: 1,
        slot: 'skill',
        choice: 0,
      });
    const train = (p: PlayerState) => run(run(p, { type: 'skill', id: 1 }), { type: 'passive', id: 1 });
    let p = train(train(awake(full())));
    expect(p.resources.spiritStone).toBe(unitsToMicros(300000 - 15000));
    const capped = () => {
      for (const type of ['skill', 'passive'] as const)
        expect(executeArtifact(p, p.artifacts.serial + 1, { type, id: 1 }, seed, 1).ok).toBe(false);
    };
    capped();
    const b = getRealmBaseAttributes({ ...p.realm, periodIndex: 4, layer: 10 });
    const x = p.artifacts.list[0];
    x.warmMs = 432000000;
    x.runes = [{ id: 0, grade: 0 }];
    const hit = artifactBonuses(x, b, { ...b, attack: 2000 });
    expect(hit.body.attack! + hit.runes.attack! + hit.passive.attack! + 2000).toBeCloseTo(2676.100685308);
    const change = { ...base, type: 'reshape' as const, id: 1, raw: [0, 0, 0, 0] };
    p.artifacts.list[0].locked = true;
    const beforeReshape = structuredClone(p);
    expect(executeArtifact(p, p.artifacts.serial + 1, change, seed, 1)).toMatchObject({
      ok: false, reason: '请先解锁法宝再重塑', nextState: beforeReshape,
    });
    expect(p).toEqual(beforeReshape);
    p.artifacts.list[0].locked = false;
    p = run(p, change);
    expect(executeArtifact(p, p.artifacts.serial + 1, { ...change, passive: 6 }, seed, 1).ok).toBe(false);
    p = train(train(awake(purple())));
    capped();
    p = run(p, { type: 'learn', skill: 1 });
    const free = { ...change, skill: 1, passive: 6, trigger: 5 };
    const before = p;
    p = run(p, free);
    expect(p.resources).toEqual(before.resources);
    expect(p.inventory).toEqual(before.inventory);
    expect(p.artifacts.list[0].freeReshape).toBe(false);
    expect(executeArtifact(p, p.artifacts.serial + 1, change, seed, 1).ok).toBe(false);
    p = run(p, { ...change, raw: [1, 1, 0, 0] });
    p = run(p, { type: 'forge', grade: 1, count: 10 });
    advanceArtifactTime(p, 50000);
    for (let i = 1; i <= 10; i++) {
      p = run(p, { type: 'strength', id: 1, raw: artifactStrengthMaterials(p.artifacts.list[0]) });
      if (i === 5 || i === 10) p = train(p);
      capped();
    }
    p = run(p, { ...change, branch: 1 });
    p = run(p, { ...free, raw: [0, 1, 1, 0] });
    p = run(p, { ...change, branch: 1, raw: [1, 0, 1, 0] });
    expect(p.artifacts.list[0]).toMatchObject({
      level: 5,
      passiveLevel: 5,
      branch: 1,
      paid: [259, 259, 259, 259],
    });
  });
  it('洗炼次数、预览、锁定、保底和跨日', () => {
    let p = purple();
    p.stamina.lastResetDayKey = 2;
    p.artifacts.list[0].runes[0].grade = 1;
    p.artifacts.list[0].pity = 19;
    const q = run(p, { ...wash, locks: [0], budget: 100 });
    expect(q.artifacts.list[0].candidate![1].grade).toBe(1);
    expect(q.artifacts.list[0].runes).toEqual(p.artifacts.list[0].runes);
    expect(executeArtifact(q, q.artifacts.serial + 1, wash, seed, 0).ok).toBe(false);
    p = run(q, { type: 'discard', id: 1 });
    for (let i = 1; i < 12; i++) p = run(run(p, wash), { type: 'discard', id: 1 });
    expect(freeWashes(p)).toBe(0);
    expect(executeArtifact(p, p.artifacts.serial + 1, wash, seed, 0).ok).toBe(false);
    p.stamina.lastResetDayKey++;
    expect(freeWashes(p)).toBe(12);
    const batch = run(p, { ...wash, count: 30, target: 0, minimum: 1, budget: 0 });
    expect(batch.artifacts.freeUsed).toBeLessThanOrEqual(12);
    expect(run(batch, { type: 'accept', id: 1 }).artifacts.list[0].runes).toEqual(
      batch.artifacts.list[0].candidate,
    );
  });
  it('领悟与本件可用阶段分开，升紫后未觉醒仍须初选，改名不损失赠礼', () => {
    let p = purple();
    const blank = {
      type: 'reshape' as const,
      id: 1,
      form: 0,
      prefix: 1,
      middle: 21,
      passive: -1,
      skill: -1,
      trigger: -1,
      branch: -1,
      raw: [0, 0, 0, 0],
    };
    const before = p.resources.spiritStone;
    p = run(p, blank);
    expect(p.resources.spiritStone).toBe(before - unitsToMicros(500));
    expect(p.artifacts.list[0].freeReshape).toBe(true);
    p = run(p, { type: 'learn', skill: 13 });
    const learn = { type: 'awaken', slot: 'skill', id: 1, choice: 13 } as const;
    expect(executeArtifact(p, p.artifacts.serial + 1, learn, seed, 1).ok).toBe(false);
    p = run(p, { ...learn, choice: 14 });
    p = run(p, { ...blank, skill: 13 });
    expect(p.artifacts.list[0]).toMatchObject({ skill: 13, trigger: -1, freeReshape: false, level: 1 });
    p = run(p, make);
    for (let i = 1; i <= 8; i++)
      p = run(p, { type: 'strength', id: 2, raw: artifactStrengthMaterials(p.artifacts.list[1]) });
    expect(executeArtifact(p, p.artifacts.serial + 1, { ...learn, id: 2 }, seed, 1).ok).toBe(false);
    p = run(p, { ...learn, id: 2, choice: 14 });
    expect(p.artifacts.list[1]).toMatchObject({ skill: 14, trigger: -1, level: 1 });
  });
  it('游历资格和领悟记录必须逐项对应，贡献不能代替首悟', () => {
    let p = init();
    p.sect.currentSectId = 'qingyun';
    p.sect.contribution = 3000;
    expect(executeArtifact(p, 1, { type: 'learn', skill: 6 }, seed, 1).ok).toBe(false);
    expect(validArtifacts({ ...p, artifacts: { ...p.artifacts, learned: [17] } })).toBe(false);
    p.artifacts.trips = 5;
    p = run(p, { type: 'learn', skill: 17 });
    expect(p.artifacts.travelPicks).toBe(1);
    expect(executeArtifact(p, 2, { type: 'learn', skill: 19 }, seed, 1).ok).toBe(false);
    p.artifacts.learned = [];
    expect(validArtifacts(p)).toBe(false);
  });
  it('重载与篡改防护', () => {
    const p = run(init(), make);
    p.spiritQi = 0;
    expect(validPlayerSaveState(p)).toBe(true);
    expect(prepareCloudPlayerSave(p).state.artifacts).toEqual(p.artifacts);
    const malformed = clonePlayerState(p);
    malformed.artifacts.list[0].paid[0] += 100;
    expect(validPlayerSaveState(malformed)).toBe(false);
    const missing = clonePlayerState(p);
    Reflect.deleteProperty(missing, 'artifacts');
    expect(prepareCloudPlayerSave(missing).state.artifacts.list).toEqual([]);
  });
});
