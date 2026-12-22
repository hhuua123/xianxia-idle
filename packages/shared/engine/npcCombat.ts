/**
 * 宗门普通弟子的战斗属性（设计稿：docs/sect-npc-roster-design-draft.md 4.5）。
 *
 * 基准是"同境界、同宗门、按期数配齐功法与装备的弟子"，与玩家走同一套数值源：
 *   1. 境界节点基础属性（realm_attributes_v1.json）；
 *   2. 商盟同境界整套装备 × 期数折算（npcCombat.json gear）；
 *   3. 本宗功法：按境界可用的最高阶功法填满本源 / 攻伐 / 护体槽位，层数按期数折算，
 *      固定属性与本源百分比的算法与玩家旧版结算一致；
 *   4. 宗门底蕴 heritageBp、个人天资 ±talentSpreadBp、出招风格倾斜，依次相乘。
 *
 * 纯函数、零 DOM / 零 Node；天资只用 keyedUniform，同一弟子永远算出同一组属性。
 * 战斗属性单独成文件，调整数值不会改变名册身份（姓名、境界、设定）。
 */
import combatFile from '../config/npcCombat.json';
import { SECT_IDS, type SectId } from '../types/player';
import { COMBAT_STAT_IDS, type BattleSkill, type CombatStatId, type CombatStats, type CombatUnit } from '../types/combat';
import { getRealmBaseAttributes } from './attributeConfig';
import { REALMS } from './config';
import { deepFreeze, expectArray, expectNonNegativeInt, expectPositiveInt, expectRecord, expectString, makeFail, type Fail } from './configValidate';
import { NPC_GONGFA, GONGFA_RULES, SKILL_SYSTEM_VERSION, meetsGongfaRealm, type GongfaCategory, type GongfaDefinition, type GongfaForm, type ManualTier } from './gongfaConfig';
import { NPC_ROSTER_CONFIG, NPC_ROSTER_REALMS, getRosterNpc, type NpcRosterConfig, type RosterNpc, type RosterRealmId } from './npcRoster';
import { keyedUniform } from './prng';
import { SKILL_CONFIG, getGearConfig } from './skillConfig';

const BP = 10000;
const PROBABILITY_STATS = new Set<CombatStatId>(['crit', 'accuracy', 'critResist', 'evade']);
const TIER_ORDER: readonly ManualTier[] = ['white', 'green', 'blue', 'purple'];
const CATEGORIES: readonly GongfaCategory[] = ['origin', 'attack', 'defense'];

export interface NpcCombatConfig {
  readonly version: number;
  readonly attackHealthBp: Readonly<Record<RosterRealmId, number>>;
  readonly talentSpreadBp: number;
  readonly scaledStats: readonly CombatStatId[];
  readonly gongfaLevelBpByPeriod: Readonly<Record<RosterRealmId, readonly number[]>>;
  readonly gear: Readonly<Record<RosterRealmId, { readonly items: readonly string[]; readonly shareBpByPeriod: readonly number[] }>>;
  readonly styleTilts: Readonly<Record<SectId, Readonly<Record<string, Readonly<Partial<Record<CombatStatId, number>>>>>>>;
}

const isStat = (id: unknown): id is CombatStatId => (COMBAT_STAT_IDS as readonly unknown[]).includes(id);
const bpList = (value: unknown, where: string, length: number, fail: Fail) => {
  const list = expectArray(value, where, fail).map((n, i) => expectPositiveInt(n, `${where}[${i}]`, fail));
  if (list.length !== length) fail(`${where} 须有 ${length} 项（每期一项）`);
  if (list.some((n) => n > BP)) fail(`${where} 不能超过 ${BP}`);
  if (list.some((n, i) => i > 0 && n < list[i - 1])) fail(`${where} 须随期数不降`);
  return list;
};

export function validateNpcCombatFile(raw: unknown, roster: NpcRosterConfig = NPC_ROSTER_CONFIG): NpcCombatConfig {
  const fail = makeFail('npcCombat.json');
  const r = expectRecord(raw, 'npcCombat', fail);
  const talentSpreadBp = expectNonNegativeInt(r.talentSpreadBp, 'talentSpreadBp', fail);
  if (talentSpreadBp > 3000) fail('talentSpreadBp 不能超过 3000');
  const scaledStats = expectArray(r.scaledStats, 'scaledStats', fail).map((id) => {
    if (!isStat(id) || PROBABILITY_STATS.has(id)) fail(`scaledStats 含非法属性 ${String(id)}`);
    return id as CombatStatId;
  });
  const powerRaw = expectRecord(r.attackHealthBp, 'attackHealthBp', fail);
  const attackHealthBp = {} as Record<RosterRealmId, number>;
  const levelRaw = expectRecord(r.gongfaLevelBpByPeriod, 'gongfaLevelBpByPeriod', fail);
  const gearRaw = expectRecord(r.gear, 'gear', fail);
  const gongfaLevelBpByPeriod = {} as Record<RosterRealmId, number[]>;
  const gear = {} as Record<RosterRealmId, { items: string[]; shareBpByPeriod: number[] }>;
  for (const realmId of NPC_ROSTER_REALMS) {
    const factor = expectPositiveInt(powerRaw[realmId], 'attackHealthBp.' + realmId, fail);
    if (factor > BP * 2) fail('攻血倍率不能超过 20000');
    attackHealthBp[realmId] = factor;
    const periods = REALMS.find((realm) => realm.id === realmId)!.periodNames.length;
    gongfaLevelBpByPeriod[realmId] = bpList(levelRaw[realmId], `gongfaLevelBpByPeriod.${realmId}`, periods, fail);
    const g = expectRecord(gearRaw[realmId], `gear.${realmId}`, fail);
    const items = expectArray(g.items, `gear.${realmId}.items`, fail).map((id, i) => expectString(id, `gear.${realmId}.items[${i}]`, fail));
    const slots = items.map((id) => getGearConfig(id)?.slot);
    if (slots.some((slot) => !slot)) fail(`gear.${realmId}.items 含未知装备`);
    if (new Set(slots).size !== slots.length) fail(`gear.${realmId}.items 部位重复`);
    gear[realmId] = { items, shareBpByPeriod: bpList(g.shareBpByPeriod, `gear.${realmId}.shareBpByPeriod`, periods, fail) };
  }
  const tiltRaw = expectRecord(r.styleTilts, 'styleTilts', fail);
  const styleTilts = {} as Record<SectId, Record<string, Partial<Record<CombatStatId, number>>>>;
  for (const sectId of SECT_IDS) {
    const sect = expectRecord(tiltRaw[sectId], `styleTilts.${sectId}`, fail);
    const styleIds = roster.sects[sectId].styles.map((style) => style.id);
    if (Object.keys(sect).sort().join() !== [...styleIds].sort().join())
      fail(`styleTilts.${sectId} 须与名册出招风格一一对应`);
    styleTilts[sectId] = {};
    for (const styleId of styleIds) {
      const tilt = expectRecord(sect[styleId], `styleTilts.${sectId}.${styleId}`, fail);
      styleTilts[sectId][styleId] = {};
      for (const [stat, value] of Object.entries(tilt)) {
        if (!isStat(stat)) fail(`styleTilts.${sectId}.${styleId} 含未知属性 ${stat}`);
        const n = expectPositiveInt(value, `styleTilts.${sectId}.${styleId}.${stat}`, fail);
        if (n < 8000 || n > 12000) fail(`styleTilts.${sectId}.${styleId}.${stat} 须在 8000–12000 之间`);
        styleTilts[sectId][styleId][stat as CombatStatId] = n;
      }
    }
  }
  return deepFreeze({
    version: expectPositiveInt(r.version, 'version', fail),
    attackHealthBp,
    talentSpreadBp,
    scaledStats,
    gongfaLevelBpByPeriod,
    gear,
    styleTilts,
  });
}

export const NPC_COMBAT_CONFIG = validateNpcCombatFile(combatFile);

export interface NpcGongfaSlot extends BattleSkill {
  readonly category: GongfaCategory;
  readonly manualTier: ManualTier;
}
export interface NpcCombatProfile {
  readonly npcId: string;
  readonly stats: Readonly<CombatStats>;
  /** 与玩家同口径的综合战力（skills.json statMeta 加权），供快速判定与排序 */
  readonly power: number;
  /** 天资系数（万分比），只用于展示与调试 */
  readonly talentBp: number;
  readonly gongfa: readonly NpcGongfaSlot[];
}

/** 境界可用的最高阶形态 */
function bestForm(skill: GongfaDefinition, realmId: RosterRealmId): GongfaForm | undefined {
  return skill.forms.filter((form) => meetsGongfaRealm(realmId, form.realmGate)).at(-1);
}

/** 本宗功法优先、阶位高者优先、同阶按 id 排序；本宗不够时用散修通用功法补位。 */
function pickGongfa(npc: RosterNpc, cfg: NpcCombatConfig): NpcGongfaSlot[] {
  const { realmId, periodIndex } = npc.realm;
  const capacity = GONGFA_RULES.capacities[realmId];
  const levelBp = cfg.gongfaLevelBpByPeriod[realmId][periodIndex];
  return CATEGORIES.flatMap((category) => {
    const ranked = (sectId: string) => NPC_GONGFA
      .filter((skill) => skill.sectId === sectId && skill.category === category)
      .flatMap((skill) => {
        const form = bestForm(skill, realmId);
        return form ? [{ skill, form }] : [];
      })
      .sort((a, b) => TIER_ORDER.indexOf(b.form.tier) - TIER_ORDER.indexOf(a.form.tier) ||
        (a.skill.id < b.skill.id ? -1 : a.skill.id > b.skill.id ? 1 : 0));
    return [...ranked(npc.sectId), ...ranked('common')]
      .slice(0, capacity[category])
      .map(({ skill, form }) => ({
        category,
        skillId: skill.id,
        manualTier: form.tier,
        level: Math.max(1, Math.ceil(form.maxLevel * levelBp / BP)),
      }));
  });
}

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

/** 综合战力：skills.json statMeta 加权求和取整；玩家与 NPC 同口径。 */
export function getCombatPower(stats: Readonly<CombatStats>): number {
  return Math.round(SKILL_CONFIG.statMeta.reduce((sum, meta) => sum + stats[meta.id] * meta.weight, 0));
}

export function computeNpcCombatProfile(
  npc: RosterNpc,
  options: { config?: NpcCombatConfig; roster?: NpcRosterConfig } = {},
): NpcCombatProfile {
  const cfg = options.config ?? NPC_COMBAT_CONFIG;
  const roster = options.roster ?? NPC_ROSTER_CONFIG;
  const { realmId, periodIndex } = npc.realm;
  const stats = { ...getRealmBaseAttributes(npc.realm) } as CombatStats;
  const add = (bonus: Partial<Record<CombatStatId, number>>, factor = 1) => {
    for (const id of COMBAT_STAT_IDS) stats[id] += (bonus[id] ?? 0) * factor;
  };

  const gear = cfg.gear[realmId];
  for (const itemId of gear.items) add(getGearConfig(itemId)!.statBonuses, gear.shareBpByPeriod[periodIndex] / BP);

  const gongfa = pickGongfa(npc, cfg);
  let originPercent: { stat: CombatStatId; pp: number } | undefined;
  for (const slot of gongfa) {
    const skill = NPC_GONGFA.find((s) => s.id === slot.skillId)!;
    const form = skill.forms.find((f) => f.tier === slot.manualTier)!;
    const row = form.levels[slot.level - 1];
    add(form.effect?.kind === 'constant_evade' ? { ...row.flatStats, evade: row.effectValues?.pp } : row.flatStats);
    if (slot.category === 'origin' && row.originPercent) originPercent = row.originPercent;
  }
  if (originPercent) stats[originPercent.stat] *= 1 + originPercent.pp / 100;

  // 天资：宗门序号 × 弟子序号 × 专用字段，与名册身份字段（1–26）互不重叠。
  const seed = roster.worldSeed;
  const u = keyedUniform(seed[0], seed[1], SECT_IDS.indexOf(npc.sectId) * 2 ** 26 + npc.ordinal * 2 ** 16 + 40 * 2 ** 8);
  const talentBp = Math.round(BP + (2 * u - 1) * cfg.talentSpreadBp);
  const heritageBp = roster.tiers[roster.sects[npc.sectId].tier].heritageBp;
  const tilt = cfg.styleTilts[npc.sectId][npc.style.id] ?? {};
  for (const id of COMBAT_STAT_IDS) {
    let value = stats[id];
    if (cfg.scaledStats.includes(id)) value = value * heritageBp / BP * talentBp / BP;
    value = value * (tilt[id] ?? BP) / BP;
    if (id === 'attack' || id === 'health') value *= cfg.attackHealthBp[realmId] / BP;
    if (PROBABILITY_STATS.has(id)) value = Math.min(100, value);
    stats[id] = round6(value);
  }
  const power = getCombatPower(stats);
  return deepFreeze({ npcId: npc.id, stats, power, talentBp, gongfa });
}

const profileCache = new Map<string, NpcCombatProfile>();
/** 名册弟子的战斗档案（按 id 缓存；结果只取决于配置） */
export function getRosterNpcCombatProfile(npcId: string): NpcCombatProfile | undefined {
  const cached = profileCache.get(npcId);
  if (cached) return cached;
  const npc = getRosterNpc(npcId);
  if (!npc) return undefined;
  const profile = computeNpcCombatProfile(npc);
  profileCache.set(npcId, profile);
  return profile;
}

/** 接入现有战斗引擎的单位；unitId 由调用方按阵位指定（如 enemy-0）。 */
export function createRosterNpcCombatUnit(npcId: string, unitId = `npc-${npcId}`): CombatUnit | undefined {
  const npc = getRosterNpc(npcId);
  const profile = getRosterNpcCombatProfile(npcId);
  if (!npc || !profile) return undefined;
  const slots = (category: GongfaCategory) => profile.gongfa
    .filter((slot) => slot.category === category)
    .map(({ skillId, level, manualTier }) => ({ skillId, level, manualTier }));
  return {
    id: unitId,
    name: npc.name,
    cultivatorRealm: npc.realm.realmId,
    kind: 'cultivator',
    portrait: npc.avatar,
    stats: { ...profile.stats },
    skillSystemVersion: SKILL_SYSTEM_VERSION,
    skills: slots('attack'),
    defenses: slots('defense'),
    health: profile.stats.health,
    spirit: profile.stats.spirit,
    shield: 0,
    buffs: [],
    skillCursor: 0,
  };
}
