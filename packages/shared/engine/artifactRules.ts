import { z } from 'zod';
import config from '../config/artifacts.json';
import { deepFreeze } from './configValidate';
import type { PlayerState } from '../types/player';
import type { CombatStats, StatBonuses } from '../types/combat';

export const ART = deepFreeze(config);
const strengthSets = ART.strengthSets.flat();
export const starterSkills = ART.skills.flatMap((s, id) => (s.source === 0 ? [id] : []));
if (
  starterSkills.length !== 4 ||
  ART.raw.length !== 4 ||
  ART.strengthSets.length !== ART.realms.length ||
  ART.strengthSets.some((row) => row.length !== 10) ||
  strengthSets.some((n, i) => !Number.isSafeInteger(n) || n <= (strengthSets[i - 1] ?? 0)) ||
  ART.skills.some((s) => s.source < 0 || s.source > 7) ||
  ART.progression.blueTriggers[0] !== 0 ||
  ART.progression.blueTriggers.some((id) => !ART.triggers[id]) ||
  [...ART.progression.passives, ...ART.progression.extraPassives].some((id) => !ART.passives[id]) ||
  ART.progression.extraSkills.some((id) => !ART.skills[id]) ||
  ART.forms.length !== 16 ||
  ART.skills.length !== 20 ||
  ART.triggers.length !== 8 ||
  ART.passives.length !== 24 ||
  ART.runes.length !== 24 ||
  ART.weights.length !== 6 ||
  ART.weights.some(
    (r, g) => r.reduce((a, b) => a + b, 0) !== 100 || r.some((v, i) => v < 0 || (i > g && v > 0)),
  ) ||
  [
    [...starterSkills, ...ART.progression.extraSkills],
    [...ART.progression.passives, ...ART.progression.extraPassives],
    ART.progression.blueTriggers,
    ART.forms,
    ART.prefix,
    ART.middle,
    ART.skills.map((s) => s.name),
    ART.runes.map((s) => s.name),
    [...ART.raw, ...ART.fuel],
  ].some((a) => new Set<string | number>(a).size !== a.length)
)
  throw Error('Invalid artifact configuration');

const nat = z.int().nonnegative(),
  idx = (n: number) => nat.max(n - 1);
const appearance = { form: idx(16), prefix: idx(50), middle: idx(51) };
const build = {
  skill: z.int().min(-1).max(19),
  passive: z.int().min(-1).max(23),
  trigger: z.int().min(-1).max(7),
  branch: z.int().min(-1).max(3),
};
const rune = z.strictObject({ id: idx(24), grade: idx(6) });
const raw = nat.max(2).array().length(4);
const id = z.int().positive();
const grade = idx(ART.realms.length);
const slots = rune.array().max(6);
const ledger = nat.array().length(4);
const instance = z.strictObject({
  id,
  ...appearance,
  ...build,
  grade,
  plus: nat.max(10),
  warmMs: nat.max(432000000),
  steady: nat,
  level: nat.max(5),
  passiveLevel: nat.max(5),
  freeReshape: z.boolean(),
  branches: z.int().min(-1).max(3).array().length(20),
  runes: slots,
  candidate: slots.nullable(),
  pity: nat.max(19),
  locked: z.boolean(),
  paid: ledger,
  paidSpirit: nat.array().length(6),
});
const state = z.strictObject({
  version: z.literal(2),
  serial: nat,
  nextId: id,
  equipped: id.nullable(),
  nextSwitchAt: nat,
  fire: grade,
  list: instance.array().max(6),
  learned: idx(20).array().max(20),
  trips: nat.max(20),
  travelPicks: nat.max(4),
  day: z.int().min(-1),
  freeUsed: nat.max(12),
  spirits: nat.array().length(6),
  job: z.strictObject({ grade, remainingMs: nat.max(5000), left: id.max(99) }).nullable(),
});
export type ArtifactsState = z.infer<typeof state>;
export type ArtifactInstance = z.infer<typeof instance>;
export type ArtifactRune = z.infer<typeof rune>;
export type ArtifactBuild = Pick<
  ArtifactInstance,
  'skill' | 'level' | 'branch' | 'passive' | 'passiveLevel' | 'trigger' | 'runes'
> & { name: string };
export const artifactIntentSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('craft'), ...appearance }),
  z.strictObject({ type: z.literal('awaken'), id, slot: z.enum(['skill', 'passive']), choice: idx(24) }),
  z.strictObject({ type: z.literal('reshape'), id, ...appearance, ...build, raw }),
  z.strictObject({ type: z.literal('strength'), id, raw: nat.max(strengthSets.at(-1)!).array().length(4) }),
  z.strictObject({ type: z.literal('forge'), grade, count: id.max(99) }),
  z.strictObject({ type: z.literal('learn'), skill: idx(20) }),
  z.strictObject({ type: z.enum(['fire', 'resumeForge', 'cancelForge']) }),
  z.strictObject({
    type: z.literal('wash'),
    id,
    locks: idx(6).array().max(5),
    target: z.int().min(-1).max(23),
    minimum: grade,
    count: id.max(30),
    budget: nat.max(60000),
  }),
  z.strictObject({
    type: z.enum(['equip', 'lock', 'salvage', 'ascend', 'skill', 'passive', 'accept', 'discard']),
    id,
  }),
]);
export type ArtifactIntent = z.infer<typeof artifactIntentSchema>;
export function emptyArtifacts(): ArtifactsState {
  return {
    version: 2,
    serial: 0,
    nextId: 1,
    equipped: null,
    nextSwitchAt: 0,
    fire: 0,
    list: [],
    learned: [],
    trips: 0,
    travelPicks: 0,
    day: -1,
    freeUsed: 0,
    spirits: [0, 0, 0, 0, 0, 0],
    job: null,
  };
}
export const artifactRealm = (p: PlayerState) => ART.realms.indexOf(p.realm.realmId);
export const artifactName = (a: Pick<ArtifactInstance, 'prefix' | 'middle' | 'form'>) =>
  ART.prefix[a.prefix] + ART.middle[a.middle] + ART.forms[a.form];
export function artifactAbilityName(x: ArtifactInstance) {
  return (
    ART.skills[x.skill]?.name ??
    ART.passives[x.passive]?.name ??
    (artifactStage(x).passiveCap ? '待觉醒' : x.runes.length ? '已凝纹' : '初炼')
  );
}
export const activeArtifact = (p: PlayerState) =>
  p.artifacts?.list.find((x) => x.id === p.artifacts.equipped);
export function getArtifactBuild(p: PlayerState): ArtifactBuild | undefined {
  const a = activeArtifact(p);
  if (!a || artifactRealm(p) < a.grade) return;
  const { skill, level, branch, passive, passiveLevel, trigger, runes } = a;
  return { name: artifactName(a), skill, level, branch, passive, passiveLevel, trigger, runes };
}
export const warmStage = (ms: number) => ART.warmHours.filter((n) => ms >= n * 3600000).length - 1;
export const runeValue = (r: ArtifactRune) => ART.runes[r.id].values[r.grade] ?? 0;
const gate = ART.progression;
type Stage = Pick<ArtifactInstance, 'grade' | 'plus'>;
export function artifactStage({ grade, plus }: Stage) {
  const purple = grade > 0,
    master = purple || plus >= gate.masterAt;
  const limit = purple ? (plus >= gate.masterAt ? 5 : plus >= gate.purpleTrainAt ? 4 : 3) : master ? 3 : 2;
  const passiveCap = purple || plus >= gate.passiveAt ? limit : 0;
  const skillCap = purple || plus >= gate.skillAt ? limit : 0;
  return {
    runeCount: purple ? grade + 1 : Number(plus >= gate.runeAt),
    passiveCap,
    skillCap,
    passives: !passiveCap
      ? []
      : purple
        ? ART.passives.map((_, i) => i)
        : master
          ? [...gate.passives, ...gate.extraPassives]
          : gate.passives,
    skills: !skillCap
      ? []
      : purple
        ? ART.skills.map((_, i) => i)
        : master
          ? [...starterSkills, ...gate.extraSkills]
          : starterSkills,
    triggers: !skillCap ? [] : purple ? ART.triggers.map((_, i) => i) : master ? gate.blueTriggers : [0],
  };
}
export const hasFirstInsight = (a: ArtifactsState) => starterSkills.some((id) => a.learned.includes(id));
export function awakeningOptions(a: ArtifactsState, x: Stage, slot: 'passive' | 'skill') {
  const stage = artifactStage(x);
  if (slot === 'passive') return stage.passives;
  if (!stage.skillCap) return [];
  return hasFirstInsight(a) ? stage.skills.filter((i) => a.learned.includes(i)) : starterSkills;
}
export function insightSource(p: PlayerState, id: number) {
  const source = ART.skills[id].source;
  const a = p.artifacts;
  if (source === 0 && !hasFirstInsight(a)) return { label: '蓝 +8 首悟四选一', ready: false };
  if (source <= 1)
    return {
      label: '宗门贡献 1,000',
      ready: !!p.sect.currentSectId && p.sect.contribution >= ART.fees.learn,
    };
  if (source === 2)
    return {
      label: ({ 2: '火麟洞', 3: '冰凤岛', 8: '暗影森', 16: '青龙山' } as Record<number, string>)[id] + '六层',
      ready: false,
    };
  if (source === 3) {
    const picks = Math.floor(a.trips / 5) - a.travelPicks;
    return { label: '游历自选 · 剩余 ' + picks + ' 次', ready: picks > 0 };
  }
  if (source === 4)
    return { label: '任一法宝蓝 +10', ready: a.list.some((x) => x.grade > 0 || x.plus >= gate.masterAt) };
  if (source === 5) return { label: '炼丹二品', ready: (p.alchemy?.rank ?? 0) >= gate.professionRank };
  if (source === 6) return { label: '炼器二品', ready: (p.forging?.rank ?? 0) >= gate.professionRank };
  return { label: '聚灵阵 ' + gate.arrayLevel + ' 级', ready: p.spiritArrayLevel >= gate.arrayLevel };
}
export function artifactStrengthMaterials(x: Pick<ArtifactInstance, 'grade' | 'plus'>) {
  return ART.raw.map(() => ART.strengthSets[x.grade][x.plus] ?? 0);
}

// 旧档可能在任一级切换规则。倒推新规下逐级等量的支出，余下部分只能来自旧蓝阶的任意原料。
function validMaterialLedger(x: ArtifactInstance) {
  const total = x.paid.reduce((a, b) => a + b, 0);
  let fixed = ART.craftSets + ART.ascendSets.slice(0, x.grade).reduce((a, b) => a + b, 0);
  for (let legacy = x.grade * 10 + x.plus; legacy >= 0; legacy--) {
    const blue = Math.min(legacy, 10);
    const flexible = blue + Math.max(0, blue - 5);
    if (total === fixed * ART.raw.length + flexible) return x.paid.every((n) => n >= fixed);
    if (legacy > 0) fixed += strengthSets[legacy - 1];
  }
  return false;
}

export function validArtifacts(p: PlayerState) {
  const a = p.artifacts,
    realm = artifactRealm(p);
  if (
    !state.safeParse(a).success ||
    a.fire > Math.max(0, realm) ||
    (a.job && p.forging?.job) ||
    (a.job && (!a.job.grade || a.job.grade > a.fire || (p.forging?.rank ?? 0) < a.job.grade + 1)) ||
    a.spirits.some((n, i) => n && (i > a.fire || i === 0)) ||
    a.travelPicks * 5 > a.trips ||
    a.learned.filter((i) => ART.skills[i].source === 3).length !== a.travelPicks ||
    (realm < 0 && (a.learned.length > 0 || a.trips > 0)) ||
    new Set(a.learned).size !== a.learned.length ||
    new Set(a.list.map((x) => x.id)).size !== a.list.length ||
    (a.equipped !== null && !activeArtifact(p))
  )
    return false;
  return a.list.every((x) => {
    const stage = artifactStage(x);
    const validSlots = (r: ArtifactRune[]) =>
      r.length === stage.runeCount &&
      new Set(r.map((t) => t.id)).size === r.length &&
      r.every((t) => t.grade <= x.grade && (t.id < 18 || t.grade >= 2)) &&
      r.filter((t) => t.id >= 18).length <= 1;
    return (
      x.grade <= realm &&
      x.grade <= a.fire &&
      x.id < a.nextId &&
      (!x.freeReshape || x.grade > 0) &&
      (x.passive < 0
        ? x.passiveLevel === 0
        : stage.passives.includes(x.passive) && x.passiveLevel >= 1 && x.passiveLevel <= stage.passiveCap) &&
      (x.skill < 0
        ? x.level === 0 && x.trigger === -1 && x.branch === -1
        : hasFirstInsight(a) &&
          stage.skills.includes(x.skill) &&
          a.learned.includes(x.skill) &&
          x.level >= 1 &&
          x.level <= stage.skillCap &&
          ((x.skill >= 12 && x.trigger === -1) || stage.triggers.includes(x.trigger)) &&
          x.branch === x.branches[x.skill]) &&
      x.branches.every(
        (b, i) => b === -1 || (x.level === 5 && a.learned.includes(i) && b < ART.skills[i].branches.length),
      ) &&
      validSlots(x.runes) &&
      (!x.candidate || (stage.runeCount > 0 && validSlots(x.candidate))) &&
      validMaterialLedger(x) &&
      x.paidSpirit.every((n, i) => n === (i === 1 && x.grade === 1 ? x.plus : 0))
    );
  });
}

export function artifactBody(x: Pick<ArtifactInstance, 'grade' | 'plus' | 'warmMs'>, base: CombatStats) {
  const k = ((10 + 10 * x.grade + x.plus) * ART.warmBp[warmStage(x.warmMs)]) / 100000;
  const body: StatBonuses = { physicalResist: k, magicResist: k };
  for (const key of Object.keys(ART.bodyBp) as (keyof typeof ART.bodyBp)[])
    body[key] = (base[key] * ART.bodyBp[key] * k) / 10000;
  return body;
}
export function artifactBonuses(x: ArtifactInstance, base: CombatStats, s: CombatStats) {
  const body = artifactBody(x, base);
  const y = x.passiveLevel - 1;
  const passive: StatBonuses =
    (
      {
        0: { attack: (s.attack * (5 + y)) / 100 },
        1: { health: (s.health * (8 + 1.5 * y)) / 100 },
        2: { physicalResist: 6 + 2 * y },
        3: { magicResist: 6 + 2 * y },
        4: { speed: (s.speed * (4 + y)) / 100 },
        7: { qiRecovery: (s.qiRecovery * (12 + 3 * y)) / 100 },
        12: { attack: Math.min(s.attack * 0.08, (s.physicalResist + s.magicResist) * (0.5 + 0.15 * y)) },
      } as Record<number, StatBonuses>
    )[x.passive] ?? {};
  const runes: StatBonuses = {};
  for (const r of x.runes) {
    const stat = (
      {
        0: 'attack',
        1: 'physicalResist',
        2: 'magicResist',
        3: 'health',
        4: 'speed',
        5: 'crit',
        8: 'qiRecovery',
      } as const
    )[r.id as 0 | 1 | 2 | 3 | 4 | 5 | 8];
    if (stat) runes[stat] = runeValue(r) * ([1, 2, 5].includes(r.id) ? 1 : s[stat] / 100);
  }
  return { body, passive, runes };
}
