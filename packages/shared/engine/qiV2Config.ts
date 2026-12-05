import file from '../config/qiEconomyV2.json';
import storageFile from '../config/caveStorage.json';
import balanceFile from '../config/caveArrayBalance.json';
import balanceV2File from '../config/caveBalanceV2.json';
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

export const LEGACY_CAVE_V2_LEVELS = deepFreeze(Array.from({ length: QI_V2.cave.futureLevelCap }, (_, i) => {
  const { growth, denominator, facilities } = QI_V2.cave;
  const value = (base: number) => scale(base, growth, denominator, i);
  return Object.fromEntries(CAVE_V2_IDS.map(id => [id, {
    capacity: value(facilities[id].capacity), upgrade: value(facilities[id].upgrade),
  }])) as Record<CaveFacilityId, {capacity: number; upgrade: number}>;
}));

export const CAVE_STORAGE = deepFreeze(storageFile);
if (CAVE_STORAGE.version !== 1 || CAVE_STORAGE.maxLevel !== 200 || CAVE_STORAGE.stageSize !== 20 ||
    CAVE_STORAGE.facilities.join(',') !== 'forest,mine,garden,vein') throw new Error('Invalid cave storage configuration');

const ceilRatio = (numerator: bigint, denominator: bigint) => {
  const value = Number((numerator + denominator - 1n) / denominator);
  if (!Number.isSafeInteger(value)) throw new Error('Cave storage exceeds safe integer range');
  return value;
};

/** Stage anchors are computed independently, never by multiplying rounded previous rows. */
export const CAVE_V2_LEVELS = deepFreeze(Array.from({length:CAVE_STORAGE.maxLevel}, (_, index) => {
  const { stageSize, stageMultiplier, withinStage, cost } = CAVE_STORAGE;
  const stage = Math.floor(index / stageSize), offset = index % stageSize;
  const multiplier = BigInt(stageMultiplier) ** BigInt(stage);
  const woodAnchor = BigInt(QI_V2.cave.facilities.forest.capacity) * multiplier;
  const upgrade = offset === stageSize - 1
    ? ceilRatio(woodAnchor * BigInt(cost.breakthrough), BigInt(cost.denominator))
    : ceilRatio(woodAnchor * BigInt(cost.normalStart * (stageSize - 2) +
        (cost.normalEnd - cost.normalStart) * offset), BigInt(cost.denominator * (stageSize - 2)));
  return Object.fromEntries(CAVE_V2_IDS.map(id => [id, id === 'farm'
    // Food has its own level cap. Rows beyond it are not playable farm levels.
    ? LEGACY_CAVE_V2_LEVELS[Math.min(index, LEGACY_CAVE_V2_LEVELS.length - 1)].farm
    : {capacity:ceilRatio(BigInt(QI_V2.cave.facilities[id].capacity) * multiplier *
        BigInt(withinStage.start * (stageSize - 1) + (withinStage.end - withinStage.start) * offset),
        BigInt(withinStage.denominator * (stageSize - 1))), upgrade}
  ])) as Record<CaveFacilityId, {capacity:number;upgrade:number}>;
}));

export const caveV2Levels = (state: Pick<PlayerState,'qiV2'>) =>
  state.qiV2?.balanceVersion === 2 ? CAVE_BALANCE_V2_LEVELS :
  state.qiV2?.balanceVersion === 1 ? JOINT_CAVE_LEVELS :
  state.qiV2 && state.qiV2.warehouseRulesVersion !== 1 ? LEGACY_CAVE_V2_LEVELS : CAVE_V2_LEVELS;

export const caveV2LevelCap = (state: Pick<PlayerState, 'worldLayer'|'qiV2'>, id: CaveFacilityId = 'forest') =>
  state.qiV2?.balanceVersion === 2 ? CAVE_BALANCE_V2.maxCaveLevel :
  state.qiV2?.balanceVersion === 1 ? CAVE_ARRAY_BALANCE.maxCaveLevel :
  id !== 'farm' && state.qiV2?.warehouseRulesVersion === 1 ? CAVE_STORAGE.maxLevel :
    state.worldLayer === 'chuanguo' ? QI_V2.cave.chuanguoLevelCap : QI_V2.cave.futureLevelCap;

/** 洞府设施驻守上限：初始容量 + 每升一级的增量，与灵仆总数无关。 */
export const caveV2StaffCap = (state: Pick<PlayerState, 'caveFacilityLevels' | 'qiV2'>, id: CaveFacilityId) => {
  const { staffBase, staffPerLevel } = jointBalance(state)
    ? CAVE_ARRAY_BALANCE.facilities[id] : QI_V2.cave.facilities[id];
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

/** Approved joint economy. Legacy tables above remain immutable for historical validation. */
export const CAVE_ARRAY_BALANCE = deepFreeze(balanceFile);
/** Current cave balance written by migrations and fresh saves. Version 1 stays for validating older saves. */
export const CAVE_ARRAY_RULES_VERSION = 2;
/** Versions 1 and 2 share joint array prices, staffing and the withdrawable reserve. */
export const jointBalance = (state: Pick<PlayerState,'qiV2'>) =>
  state.qiV2?.balanceVersion === 1 || state.qiV2?.balanceVersion === 2;
const balance = CAVE_ARRAY_BALANCE;
const safePositive = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;
if (balance.version !== 1 || balance.maxCaveLevel !== 200 || balance.stageSize !== 20 ||
    ![balance.initialUnitCapacity,balance.withinStageNumerator,balance.withinStageDenominator,
      balance.stageBreakMultiplier,...Object.values(balance.capacityRatios),...Object.values(balance.food),
      ...Object.values(balance.upgrade),...Object.values(balance.array)].every(safePositive) ||
    balance.upgrade.breakPercent > 100 || balance.upgrade.ordinaryPercent > 100 || balance.upgrade.farmPercent > 100 ||
    balance.array.woodPercent > 100 || balance.array.ironPercent > 100 || balance.array.herbPercent > 100 ||
    CAVE_V2_IDS.some(id=>!safePositive(balance.facilities[id].output) || !safePositive(balance.facilities[id].staffBase) ||
      !safePositive(balance.facilities[id].staffPerLevel) || !Number.isSafeInteger(balance.facilities[id].wage) || balance.facilities[id].wage < 0))
  throw new Error('Invalid cave/array balance configuration');

export const JOINT_CAVE_LEVELS = deepFreeze((() => {
  let anchor = balance.initialUnitCapacity;
  const rows: Record<CaveFacilityId,{capacity:number;upgrade:number}>[] = [];
  for (let stage=0;stage<balance.maxCaveLevel/balance.stageSize;stage++) {
    const end=ceilRatio(BigInt(anchor)*BigInt(balance.withinStageNumerator),BigInt(balance.withinStageDenominator));
    for(let offset=0;offset<balance.stageSize;offset++) {
      const level=stage*balance.stageSize+offset+1;
      const unit=anchor+ceilRatio(BigInt(end-anchor)*BigInt(offset),BigInt(balance.stageSize-1));
      const wood=unit*balance.capacityRatios.forest;
      const wages=CAVE_V2_IDS.reduce((sum,id)=>sum+(balance.facilities[id].staffBase+
        balance.facilities[id].staffPerLevel*(level-1))*balance.facilities[id].wage,0);
      rows.push(Object.fromEntries(CAVE_V2_IDS.map(id=>[id,{
        capacity:id==='farm' ? Math.max(balance.food.minimumCapacity,wages*(balance.food.bufferBaseRounds+balance.food.bufferPerLevel*(level-1)))
          :unit*balance.capacityRatios[id],
        upgrade:ceilRatio(BigInt(wood)*BigInt(id==='farm'?balance.upgrade.farmPercent:
          offset===balance.stageSize-1?balance.upgrade.breakPercent:balance.upgrade.ordinaryPercent),100n),
      }])) as Record<CaveFacilityId,{capacity:number;upgrade:number}>);
    }
    anchor=end*balance.stageBreakMultiplier;
  }
  return rows;
})());

export function jointArrayUpgradeCost(currentLevel:number) {
  if (!Number.isSafeInteger(currentLevel) || currentLevel<1 || currentLevel>QI_V2.array.maxLevel)
    throw new Error('Invalid array level');
  if(currentLevel===QI_V2.array.maxLevel) return null;
  // Price for entering A=currentLevel+1, never a percentage of the player's live wallet.
  const index=Math.floor(currentLevel*(balance.maxCaveLevel-1)/(QI_V2.array.maxLevel-1));
  const row=JOINT_CAVE_LEVELS[index];
  const price=(capacity:number,percent:number)=>ceilRatio(BigInt(capacity)*BigInt(percent),100n);
  const iron=price(row.mine.capacity,balance.array.ironPercent);
  return {wood:price(row.forest.capacity,balance.array.woodPercent),iron,
    herb:price(row.garden.capacity,balance.array.herbPercent),spiritStone:iron*balance.array.spiritStonePerIron};
}
export const caveV2Output = (state:Pick<PlayerState,'qiV2'>,id:CaveFacilityId) =>
  state.qiV2?.balanceVersion === 2 ? CAVE_BALANCE_V2.facilities[id].output :
  state.qiV2?.balanceVersion === 1 ? balance.facilities[id].output : QI_V2.cave.output;
export const caveV2Wage = (state:Pick<PlayerState,'qiV2'>,id:CaveFacilityId) =>
  state.qiV2?.balanceVersion === 2 ? CAVE_BALANCE_V2.facilities[id].wage :
  state.qiV2?.balanceVersion === 1 ? balance.facilities[id].wage : QI_V2.cave.facilities[id].wage;
export const qiV2PoolUnlock = (state:Pick<PlayerState,'qiV2'>) =>
  jointBalance(state) ? balance.array.poolUnlock : QI_V2.array.poolUnlock;
export const qiV2PoolCapacity = (state:Pick<PlayerState,'qiV2'|'spiritArrayLevel'>) =>
  state.spiritArrayLevel < qiV2PoolUnlock(state) ? 0 :
    jointBalance(state) ? qiV2Array(state.spiritArrayLevel).perRound*balance.array.poolRounds : null;

/**
 * Cave balance V2 (灵粮约束版). Capacity and wood upgrade price share one level multiplier m(L):
 * within each 20-level stage m rises by 1.5 per level; the first level of a new stage is
 * 2 × (previous stage's last m + 1.5); m(1) is floored to 1. Capacity = capacityBase × m(L),
 * upgrade L→L+1 = upgradeBase × m(L), rounded up. Array prices keep the version 1 table above.
 */
export const CAVE_BALANCE_V2 = deepFreeze(balanceV2File);
{
  const v2 = CAVE_BALANCE_V2, c = v2.curve;
  if (v2.version !== 2 || v2.maxCaveLevel !== balance.maxCaveLevel || v2.stageSize !== balance.stageSize ||
      ![c.stepNumerator,c.stepDenominator,c.stageMultiplier].every(safePositive) ||
      CAVE_V2_IDS.some(id=>{const f=v2.facilities[id];return !f || !safePositive(f.output) || !safePositive(f.capacityBase) ||
        !safePositive(f.upgradeBase) || !Number.isSafeInteger(f.wage) || f.wage < 0;}))
    throw new Error('Invalid cave balance V2 configuration');
}

/** m(L) as an exact fraction numerator over curve.stepDenominator, indexed by level - 1. */
export const CAVE_BALANCE_V2_MULTIPLIERS = deepFreeze((() => {
  const {stageSize, maxCaveLevel, curve} = CAVE_BALANCE_V2;
  const step = BigInt(curve.stepNumerator), floor = BigInt(curve.stepDenominator);
  const out: bigint[] = [];
  let g = 0n;
  for (let level = 1; level <= maxCaveLevel; level++) {
    if (level > 1) g = (level - 1) % stageSize === 0 ? (g + step) * BigInt(curve.stageMultiplier) : g + step;
    out.push(g < floor ? floor : g);
  }
  return out.map(n => n.toString());
})());

export const CAVE_BALANCE_V2_LEVELS = deepFreeze(CAVE_BALANCE_V2_MULTIPLIERS.map(m => {
  const scaled = (base: number) => ceilRatio(BigInt(base) * BigInt(m), BigInt(CAVE_BALANCE_V2.curve.stepDenominator));
  return Object.fromEntries(CAVE_V2_IDS.map(id => [id, {
    capacity: scaled(CAVE_BALANCE_V2.facilities[id].capacityBase),
    upgrade: scaled(CAVE_BALANCE_V2.facilities[id].upgradeBase),
  }])) as Record<CaveFacilityId,{capacity:number;upgrade:number}>;
}));
