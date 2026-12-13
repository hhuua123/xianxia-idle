/**
 * pnpm --filter @xianxia/server exec tsx ../../scripts/artifact-combat-balance.ts 1000
 * Isolated, deterministic combat fixtures only. No account, storage, time or network access.
 */
import assert from 'node:assert/strict';
import * as g from '../packages/shared/index';

const samples = Number(process.argv[2] ?? 1000);
assert(Number.isSafeInteger(samples) && samples > 0 && samples <= 10000);
const now = 1800000000000;
const stages = [
  ['jindan', 2, 1],
  ['jindan', 4, 10],
  ['yuanying', 0, 1],
] as const;
function fixture([realmId, periodIndex, layer]: (typeof stages)[number]) {
  let p = g.migrateQiEconomyV2(
    g.migrateCultivationRulesV2(g.migrateCultivationV3(g.createInitialPlayerState(), now), now),
    now,
    true,
  );
  p.realm = { ...p.realm, realmId, periodIndex, layer };
  p.lifespan.base = g.getRealmConfig(realmId).baseLifespan;
  p = g.joinSect(p, 'qingyun').nextState;
  p.qiV2!.rootTested = true;
  for (const slot of ['weapon', 'armor', 'helm', 'boots', 'necklace', 'ring']) {
    const add = g.addItem(p, 'commerce_' + realmId + '_' + slot);
    assert(add.ok);
    const eq = g.equipGear(add.nextState, add.nextState.inventory.at(-1)!.instanceId);
    assert(eq.ok);
    p = eq.nextState;
  }
  assert(Object.values(p.equipmentSlots).every((slot) => !slot || !slot.enhanceLevel));
  for (const { id } of g.SPIRIT_ELEMENTS) p.spiritRoots.stages[id] = g.getQiRealmCaps(p).root;
  const slots = g.getSkillCapacity(p);
  const skills = g.GONGFA.filter(
    (s) => s.sectId === 'qingyun' && g.meetsGongfaRealm(realmId, s.forms[0].realmGate),
  );
  for (const s of skills) {
    const level = s.forms[0].maxLevel;
    p.skills.learned[s.id] = { level, manualTier: s.manualTier };
    p.sect.manuals[s.id] = { sectId: 'qingyun', level, cultivationMicro: 0 };
    p.daoCodex.push(s.id + ':' + s.manualTier);
  }
  const ids = (c: string, n: number) =>
    skills
      .filter((s) => s.category === c)
      .slice(-n)
      .reverse()
      .map((s) => s.id);
  p.skills.originSkillId = ids('origin', 1)[0];
  p.skills.activeSkillIds = ids('attack', slots.attack);
  p.skills.passiveSkillIds = ids('defense', slots.defense);
  assert(g.validLoadoutState(p));
  const got = g.executePetAction(
    p,
    g.createPetAction(p, { type: 'starter', speciesId: 'wolf' }),
    {},
    { keyLow: 4, keyHigh: 9 },
  );
  assert(got.ok);
  p = got.nextState;
  const wolf = p.pets!.owned[0];
  wolf.bloodStage = 3;
  for (const grade of [2, 3])
    if (!p.pets!.codex.includes('wolf:' + grade)) p.pets!.codex.push('wolf:' + grade);
  wolf.v3!.node = Math.min(g.petV3OwnerNode(p.realm), g.PET_V3.gradeCaps[2]);
  p.pets!.activePetId = wolf.petId;
  assert(g.createPlayerCombatUnit(p).activePet);
  assert(g.validPlayerSaveState(p), 'invalid baseline');
  return p;
}

const variants = [
  ['none', -1, -1, -1, -1, -1],
  ['body', 12, 16, -1, -1, 10],
  ['sword', 0, 0, 1, 1, 0],
  ['guard', 6, 1, 1, 0, 3],
  ['beast', 10, 10, 6, 0, 0],
  ['life', 14, 19, -1, 0, 12],
  ['open', 0, 0, 0, 1, 0],
  ['finish', 0, 0, 5, 1, 0],
  ['swordOnly', 0, 16, 1, 1, 10],
  ['guardOnly', 6, 16, 1, 0, 10],
] as const;
function fighter(
  p: g.PlayerState,
  [label, skill, passive, trigger, branch, rune]: (typeof variants)[number],
) {
  if (label === 'none') return g.createPlayerCombatUnit(p);
  // Compare legal builds within each realm, with non-combat runes in the control.
  const purple = p.realm.realmId === 'yuanying';
  const level = purple ? 5 : 3;
  const chosen = purple ? branch : -1;
  const next = g.clonePlayerState(p);
  const a = next.artifacts;
  a.fire = Number(purple);
  a.learned = [0];
  if (!a.learned.includes(skill)) a.learned.push(skill);
  a.equipped = a.nextId++;
  a.list = [
    {
      id: a.equipped,
      grade: Number(purple),
      plus: 10,
      form: 0,
      prefix: 0,
      middle: 0,
      skill,
      trigger,
      level,
      passive,
      passiveLevel: level,
      branch: chosen,
      branches: g.ART.skills.map((_, i) => (i === skill ? chosen : -1)),
      runes: [{ id: rune, grade: 0 }, ...(purple ? [{ id: 11, grade: 0 }] : [])],
      freeReshape: false,
      paid: purple ? [13, 13, 13, 12] : [7, 7, 7, 6],
      warmMs: 0,
      steady: 0,
      paidSpirit: [0, purple ? 10 : 0, 0, 0, 0, 0],
      pity: 0,
      locked: false,
      candidate: null,
    },
  ];
  assert(g.validArtifacts(next) && g.validPlayerSaveState(next));
  const u = g.createPlayerCombatUnit(next);
  assert(u.artifact);
  // 'body' has an inert non-combat skill/passive/rune and remains marked for six-decimal speed ties.
  return u;
}

const round = (v: number) => Number(v.toFixed(3));
function test(p: g.PlayerState, mode: 'mirror' | 'twelve', variant: (typeof variants)[number]) {
  const actor = fighter(p, variant),
    baseline = g.createPlayerCombatUnit(p);
  const enemy = { ...baseline, stats: { ...baseline.stats }, id: 'rival', name: '同境投影' };
  if (mode === 'twelve') {
    // Fixed attack and target pool throughout. Opponent always outlives the observation window.
    delete enemy.activePet;
    enemy.skills = [];
    enemy.defenses = [];
    enemy.health = enemy.stats.health = baseline.stats.health * 100;
    enemy.stats.crit = 0;
    enemy.stats.attack = Math.round(0.08 * baseline.stats.health * (1 + baseline.stats.physicalResist / 100));
    enemy.stats.accuracy = 200;
  }
  let wins = 0,
    first = 0,
    casts = 0,
    damage = 0,
    heals = 0,
    absorbed = 0,
    survived = 0;
  const rounds: number[] = [];
  for (let i = 0; i < samples; i++) {
    const result = g.runBattle(
      actor,
      enemy,
      { keyLow: i * 79 + 1, keyHigh: i + 5 },
      mode === 'twelve'
        ? [
            {
              id: '12-round-window',
              onTurnEnd(c) {
                if (c.turn === 12) c.enemy.health = 0;
              },
            },
          ]
        : [],
      { artifactMode: 'pve' },
    );
    if (result.winner === 'player') {
      wins++;
      if (result.totalRounds === 1) first++;
    }
    if (result.totalRounds >= 12) survived++;
    rounds.push(result.totalRounds);
    let hp = actor.stats.health;
    for (const f of result.logs) {
      if (f.origin === 'artifact' && f.actor === 'player' && f.kind === 'cast') casts++;
      if (f.kind === 'end') continue;
      if (f.actor === 'player' || f.actor === 'player~pet')
        damage += Number(f.text.match(/受创 ([\d.]+)/)?.[1] ?? 0);
      if (f.actor === 'rival' || f.actor === 'rival~pet') {
        if (!f.target || f.target === 'player')
          absorbed += Number(f.text.match(/护盾吸收 ([\d.]+)/)?.[1] ?? 0);
      }
      heals += Math.max(0, f.player.health - hp);
      hp = f.player.health;
    }
  }
  return {
    build: variant[0],
    win: mode === 'mirror' ? round(wins / samples) : null,
    first: round(first / samples),
    rounds: rounds.sort((a, b) => a - b)[Math.floor(samples / 2)],
    alive12: round(survived / samples),
    casts: round(casts / samples),
    damage: round(damage / samples),
    heal: round(heals / samples),
    absorbed: round(absorbed / samples),
    capacity: round(actor.stats.health + (heals + absorbed) / samples),
  };
}
for (const stage of stages) {
  const p = fixture(stage);
  for (const mode of ['mirror', 'twelve'] as const) {
    const rows = variants
      .filter((v) => p.realm.realmId === 'yuanying' || !['beast', 'finish'].includes(v[0]))
      .map((v) => test(p, mode, v));
    const control = rows.find((r) => r.build === 'body')!;
    console.log(
      JSON.stringify({
        samples,
        stage,
        mode,
        rows: rows.map((row) => ({
          ...row,
          damageDelta: round(row.damage / control.damage - 1),
          capacityDelta: round(row.capacity / control.capacity - 1),
          firstDelta: round(row.first - control.first),
        })),
      }),
    );
  }
}
