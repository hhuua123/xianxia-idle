/** 系统（随身天机）静态配置：全部数值来自 config/systemV1.json，引擎只做读取与校验。 */
import raw from '../config/systemV1.json';
import { deepFreeze } from './configValidate';

export type SystemTierId = 'white' | 'green' | 'blue';
export type SystemCategoryId = 'resource' | 'combat' | 'assist' | 'special';
export type SystemCurrencyId = 'gold' | 'cyan' | 'red';
export type SystemItemId = 'claimCard' | 'bloodChest' | 'artifactChest';
export type SystemPoolId = 'bronze' | 'iron' | 'silver' | 'gold' | 'amethyst' | 'platinum' | 'diamond';
export type SystemSubsystemKind = 'cave' | 'qi' | 'pick' | 'contribution' | 'stat' | 'tribulation' | 'alchemy';
/** [一级数值, 每升一级增量]：第 L 级 = base + perLevel × (L − 1)。 */
export type LevelCurve = readonly [number, number];
export interface SystemTierEffect {
  outputPct?: LevelCurve;
  claimPct?: LevelCurve;
  amount?: LevelCurve;
  stat?: LevelCurve;
  ratePct?: LevelCurve;
  discountPct?: LevelCurve;
}
export interface SubsystemConfig {
  id: string;
  name: string;
  category: SystemCategoryId;
  kind: SystemSubsystemKind;
  brief: string;
  facility?: 'farm' | 'forest' | 'garden' | 'mine';
  warehouse?: 'food' | 'wood' | 'herb' | 'iron';
  resourceName?: string;
  stat?: 'attack' | 'health' | 'physicalResist' | 'magicResist';
  picks?: readonly string[];
  minRealm?: string;
  requiresSect?: boolean;
  tiers: Partial<Record<SystemTierId, SystemTierEffect>>;
}
export type PoolEntry =
  | { type: 'fragment'; system: string; tier: SystemTierId; weight: number }
  | { type: 'exp'; amount: number; weight: number }
  | { type: 'item'; item: SystemItemId; count: number; weight: number };
export interface SystemPoolConfig {
  id: SystemPoolId;
  name: string;
  currency: SystemCurrencyId;
  cost: number;
  worldLayers: readonly string[];
  requires: SystemPoolId | null;
  minRealm?: import('../types/player').RealmId;
  entries: readonly PoolEntry[];
}
export type SystemTaskKind =
  | 'checkin' | 'draw' | 'recycle' | 'claim' | 'counter' | 'explore' | 'sweep'
  | 'sectSalary' | 'sectBounty' | 'sectRetreat' | 'wanderer'
  | 'wending' | 'xuanlu' | 'dailyRealm' | 'sumeru';
export type SystemCounterId = 'gongfa' | 'cave' | 'roots' | 'alchemy' | 'forging' | 'enhance';
export interface SystemTaskConfig {
  id: string;
  name: string;
  desc: string;
  kind: SystemTaskKind;
  counter?: SystemCounterId;
  target: number;
  points: number;
  minRealm: string;
  requires?: 'sect' | 'pet' | 'resourceSystem';
  focusRealm?: string;
  focusPoints?: number;
}
interface SystemConfigFile {
  rulesVersion: 1;
  maxLevel: number;
  fragmentsPerTier: number;
  overflowCapacityMultiplier: number;
  claimCardDailyPerSystem: number;
  dailyDrawLimit: number;
  freeTenPullsPerDay: number;
  tiers: readonly { id: SystemTierId; name: string; expPerLevel: number }[];
  categories: readonly { id: SystemCategoryId; name: string; motto: string }[];
  subsystems: readonly SubsystemConfig[];
  pools: readonly SystemPoolConfig[];
  currencies: readonly { id: SystemCurrencyId; name: string }[];
  items: readonly { id: SystemItemId; name: string; brief: string; picks?: readonly string[]; amount?: number }[];
  recycle: {
    spiritStoneRules: 1 | 2;
    maxPointsPerAction: number;
    gold: { legacySpiritStonePerPoint: Record<string, number>; cultivationPerPoint: Record<string, number>; spiritStonePerPoint: Record<string, number> };
  };
  activity: {
    max: number;
    chests: readonly { threshold: number; stoneMultiplier: number; taskPoints: number }[];
    chestStoneBase: Record<string, number>;
  };
  shop: readonly { id: 'immortalFate'; name: string; price: number; brief: string }[];
  tasks: readonly SystemTaskConfig[];
}

export const SYSTEM_CONFIG = deepFreeze(raw as unknown as SystemConfigFile);
export const SYSTEM_TIER_IDS = SYSTEM_CONFIG.tiers.map((t) => t.id);
export const SYSTEM_SUBSYSTEM_IDS = SYSTEM_CONFIG.subsystems.map((s) => s.id);
export const SYSTEM_POOL_IDS = SYSTEM_CONFIG.pools.map((p) => p.id);
export const SYSTEM_ITEM_IDS = SYSTEM_CONFIG.items.map((i) => i.id);
export const SYSTEM_TASK_IDS = SYSTEM_CONFIG.tasks.map((t) => t.id);
export const SYSTEM_COUNTER_IDS: readonly SystemCounterId[] = ['gongfa', 'cave', 'roots', 'alchemy', 'forging', 'enhance'];

export const getSubsystem = (id: string) => SYSTEM_CONFIG.subsystems.find((s) => s.id === id);
export const getSystemPool = (id: string) => SYSTEM_CONFIG.pools.find((p) => p.id === id);
export const getSystemTier = (id: string) => SYSTEM_CONFIG.tiers.find((t) => t.id === id);
export const getSystemItem = (id: string) => SYSTEM_CONFIG.items.find((i) => i.id === id);
export const getSystemTask = (id: string) => SYSTEM_CONFIG.tasks.find((t) => t.id === id);
export const tierRank = (id: SystemTierId) => SYSTEM_TIER_IDS.indexOf(id);
/** 子系统可达的阶，按白→绿→蓝排序。 */
export const subsystemTiers = (sub: SubsystemConfig) =>
  SYSTEM_TIER_IDS.filter((t) => sub.tiers[t] !== undefined);
export function curveValue(curve: LevelCurve | undefined, level: number): number {
  if (!curve) return 0;
  return curve[0] + curve[1] * (level - 1);
}
