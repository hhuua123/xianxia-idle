import file from '../config/qiEconomyV2.json';
import type { CaveFacilityId, PlayerState } from '../types/player';
import { deepFreeze } from './configValidate';
import { QI_ECONOMY } from './qiConfig';

export const QI_V2 = deepFreeze(file);
export const CAVE_V2_IDS = Object.keys(QI_V2.cave.facilities) as CaveFacilityId[];
export const CAVE_WAREHOUSES = ['food', 'wood', 'herb', 'iron', 'rawOre'] as const;
export type CaveWarehouse = typeof CAVE_WAREHOUSES[number];
export const CAVE_WAREHOUSE_FACILITY = { food: 'farm', wood: 'forest', herb: 'garden', iron: 'mine', rawOre: 'vein' } as const;
export type PoolExchangeItem = keyof typeof QI_V2.exchange;

const scale = (base: number, growth: number, divisor: number, exponent: number) => {
  const denominator = BigInt(divisor) ** BigInt(exponent);
  const units = (BigInt(base) * BigInt(growth) ** BigInt(exponent) + denominator - 1n) / denominator;
  const value = Number(units);
  if (!Number.isSafeInteger(value)) throw new Error('Economy curve exceeds safe integer range');
  return value;
};

export const QI_V2_ARRAY = deepFreeze(Array.from({ length: QI_V2.array.maxLevel }, (_, i) => {
  const { growth, growthDenominator, capacityBase, materialBase, costGrowth, costDenominator, maxRootUses } = QI_V2.array;
  const cost = (base: number) => scale(base, costGrowth, costDenominator, i);
  return {
    level: i + 1,
    capacity: scale(capacityBase, growth, growthDenominator, i),
    perRound: scale(1, growth, growthDenominator, i) * QI_V2.array.productionMultiplier,
    rootUses: 1 + Math.floor((maxRootUses - 1) * i / (QI_V2.array.maxLevel - 1)),
    upgradeCost: i + 1 < QI_V2.array.maxLevel ? { iron: cost(materialBase.iron), wood: cost(materialBase.wood), herb: cost(materialBase.herb) } : null,
  };
}));

export function qiV2Array(level: number) {
  const row = QI_V2_ARRAY[level - 1];
  if (!row) throw new Error(`Invalid Qi V2 array level ${level}`);
  return row;
}

export const qiV2MinArray = (price: number) => QI_V2_ARRAY.find(row => row.capacity >= price)?.level ?? null;
export const qiV2RootUnlock = (use: number) => 1 + Math.ceil((use - 1) * (QI_V2.array.maxLevel - 1) / (QI_V2.array.maxRootUses - 1));

export const CAVE_V2_LEVELS = deepFreeze(Array.from({ length: QI_V2.cave.futureLevelCap }, (_, i) => {
  const { growth, denominator, facilities } = QI_V2.cave;
  const value = (base: number) => scale(base, growth, denominator, i);
  return Object.fromEntries(CAVE_V2_IDS.map(id => [id, {
    capacity: value(facilities[id].capacity), upgrade: value(facilities[id].upgrade),
  }])) as Record<CaveFacilityId, {capacity: number; upgrade: number}>;
}));

export const caveV2LevelCap = (state: Pick<PlayerState, 'worldLayer'>) =>
  state.worldLayer === 'chuanguo' ? QI_V2.cave.chuanguoLevelCap : QI_V2.cave.futureLevelCap;

/** 洞府设施驻守上限：初始容量 + 每升一级的增量，与灵仆总数无关。 */
export const caveV2StaffCap = (state: Pick<PlayerState, 'caveFacilityLevels'>, id: CaveFacilityId) => {
  const { staffBase, staffPerLevel } = QI_V2.cave.facilities[id];
  return staffBase + staffPerLevel * (state.caveFacilityLevels[id] - 1);
};

export const CAVE_V2_RECRUIT_CAP = Math.floor(Number.MAX_SAFE_INTEGER / (57600 * 8640 * 50));

/** Map between the exact legacy capacity anchors and their V2 equivalents. */
export function qiV2GongfaPrice(legacy: number) {
  const index = QI_ECONOMY.arrayLevels.findIndex(row => row.baseCapacity >= legacy);
  if (index < 0) throw new Error(`Missing legacy Gongfa qi anchor for ${legacy}`);
  const lo = QI_ECONOMY.arrayLevels[index - 1]?.baseCapacity ?? 0;
  const hi = QI_ECONOMY.arrayLevels[index].baseCapacity;
  const start = QI_V2_ARRAY[index - 1]?.capacity ?? 0;
  return start + Math.ceil((legacy - lo) * (QI_V2_ARRAY[index].capacity - start) / (hi - lo));
}
