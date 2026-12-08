import file from '../config/bestiary.json';
import type { BattleUnitKind } from '../types/combat';
import { deepFreeze, isRecord, makeFail, type Fail } from './configValidate';

/** 《川国异闻录》怪物库：图鉴文案、分类与头像素材键。定义身份与神通说明，神通数值由monsterAbilities.json驱动。
 * 同一条目可被地图、试炼等不同玩法引用，强度仍由各玩法的敌人配置决定。 */
export type MonsterCategory = 'beast' | 'plant' | 'elemental' | 'ghost' | 'corpse' | 'puppet' | 'cultivator' | 'demon';
export type MonsterRealm = 'qi' | 'foundation' | 'jindan' | 'yuanying';
export type MonsterRank = 'common' | 'elite' | 'lord' | 'overlord' | 'forbidden';
export type MonsterRole = 'striker' | 'caster' | 'guardian' | 'healer' | 'mind' | 'skirmisher';

/** 掉落条目（待奖励表设计）。当前所有怪物均为空数组。 */
export interface MonsterDrop {
  itemId: string;
}

export interface MonsterEntry {
  /** 稳定素材键，如 CGM_001；头像文件同名。 */
  id: string;
  /** 图鉴序号 1–120。 */
  no: number;
  name: string;
  category: MonsterCategory;
  realm: MonsterRealm;
  rank: MonsterRank;
  role: MonsterRole;
  habitat: string;
  visual: string;
  lore: string;
  /** 招牌神通说明，由同一monsterId绑定实战神通配置。 */
  signature: { name: string; effect: string };
  drops: MonsterDrop[];
}

export interface BestiaryConfig {
  version: 1;
  release: string;
  note: string;
  labels: {
    category: Record<MonsterCategory, string>;
    realm: Record<MonsterRealm, string>;
    rank: Record<MonsterRank, string>;
    role: Record<MonsterRole, string>;
  };
  monsters: MonsterEntry[];
}

const CATEGORIES: readonly MonsterCategory[] = ['beast', 'plant', 'elemental', 'ghost', 'corpse', 'puppet', 'cultivator', 'demon'];
const REALMS: readonly MonsterRealm[] = ['qi', 'foundation', 'jindan', 'yuanying'];
const RANKS: readonly MonsterRank[] = ['common', 'elite', 'lord', 'overlord', 'forbidden'];
const ROLES: readonly MonsterRole[] = ['striker', 'caster', 'guardian', 'healer', 'mind', 'skirmisher'];

const text = (value: unknown, max: number) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;
const labelsOf = (value: unknown, keys: readonly string[]) =>
  isRecord(value) && Object.keys(value).length === keys.length && keys.every((k) => text(value[k], 8));

function validate(raw: unknown): BestiaryConfig {
  const fail: Fail = makeFail('bestiary.json');
  if (!isRecord(raw) || raw.version !== 1 || !text(raw.release, 40) || !text(raw.note, 200)) fail('头部字段非法');
  const labels = raw.labels;
  if (!isRecord(labels) || !labelsOf(labels.category, CATEGORIES) || !labelsOf(labels.realm, REALMS) ||
      !labelsOf(labels.rank, RANKS) || !labelsOf(labels.role, ROLES))
    fail('labels 必须完整覆盖类别、境界、强度与定位');
  const monsters = raw.monsters;
  if (!Array.isArray(monsters) || monsters.length === 0) fail('monsters 必须为非空数组');
  const ids = new Set<string>(), names = new Set<string>();
  monsters.forEach((m: unknown, index: number) => {
    const at = `monsters[${index}]`;
    if (!isRecord(m)) fail(`${at} 必须为对象`);
    const id = m.id, no = m.no, sig = m.signature;
    if (typeof id !== 'string' || !/^CGM_\d{3}$/.test(id) || ids.has(id)) fail(`${at}.id 非法或重复`);
    if (no !== index + 1 || id !== `CGM_${String(no).padStart(3, '0')}`) fail(`${at}.no 必须按序且与 id 一致`);
    if (!text(m.name, 12) || names.has(m.name as string)) fail(`${at}.name 非法或重复`);
    if (!CATEGORIES.includes(m.category as MonsterCategory) || !REALMS.includes(m.realm as MonsterRealm) ||
        !RANKS.includes(m.rank as MonsterRank) || !ROLES.includes(m.role as MonsterRole))
      fail(`${at} 类别/境界/强度/定位非法`);
    if (!text(m.habitat, 24) || !text(m.visual, 60) || !text(m.lore, 120)) fail(`${at} 图鉴文案非法`);
    if (!isRecord(sig) || !text(sig.name, 12) || !text(sig.effect, 60)) fail(`${at}.signature 非法`);
    if (!Array.isArray(m.drops) || m.drops.length !== 0) fail(`${at}.drops 掉落尚未设计，必须为空数组`);
    ids.add(id as string);
    names.add(m.name as string);
  });
  return raw as unknown as BestiaryConfig;
}

export const BESTIARY: Readonly<BestiaryConfig> = deepFreeze(validate(file));
const byId = new Map(BESTIARY.monsters.map((m) => [m.id, m]));

export const getMonster = (id: string): MonsterEntry | undefined => byId.get(id);
export const isMonsterId = (id: unknown): id is string => typeof id === 'string' && byId.has(id);

/** 星罗阵展示类别：修士、灵傀按原样，其余生灵统一为妖物。 */
export function monsterUnitKind(entry: MonsterEntry): BattleUnitKind {
  return entry.category === 'cultivator' ? 'cultivator' : entry.category === 'puppet' ? 'puppet' : 'monster';
}
