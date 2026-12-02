import file from '../config/qiEconomyV1.json';
import { deepFreeze } from './configValidate';
import { getCultivationIndex } from './cultivationCurve';
import type { PlayerState } from '../types/player';

export const QI_ECONOMY_RULES_VERSION = 1;
export const QI_ECONOMY = deepFreeze(file);
export const WAREHOUSE_MATERIALS = ['wood', 'iron', 'herb'] as const;
export type WarehouseMaterial = (typeof WAREHOUSE_MATERIALS)[number];
export type MaterialCost = Readonly<Record<WarehouseMaterial, number>>;
export const MATERIAL_FACILITY = { wood: 'forest', iron: 'mine', herb: 'garden' } as const;

export function validateQiEconomyConfig(data: typeof file): void {
  const require = (valid: boolean, field: string) => {
    if (!valid) throw new Error(`[qiEconomyV1] Invalid ${field}`);
  };
  const positive = (n: number) => Number.isSafeInteger(n) && n > 0;
  const costs = (row: MaterialCost | null, absent: boolean) => absent
    ? row === null
    : row !== null && Object.keys(row).length === 3 && WAREHOUSE_MATERIALS.every(key => positive(row[key]));
  require(data.version === 'qiEconomy-v1' && data.time.roundMs === 5000 &&
    data.time.qiWorkDenominator === 2_000_000 && data.time.normalNumerator === 4 && data.time.decayNumerator === 1,
  'version and time');
  require(data.pool.unlockLevel === 20 && data.pool.reserveCapacityMultiplier === 3 &&
    data.pool.captureOverflowBp === 10_000 && !data.pool.directSpend && !data.pool.autoWithdraw, 'pool');
  require(data.scope.arrayMaxChuanguo === 60 && data.arrayLevels.length === 60, 'arrayLevels.length');
  data.arrayLevels.forEach((row, i) => {
    const prev = data.arrayLevels[i - 1];
    require(row.level === i + 1 && positive(row.baseCapacity) && positive(row.qiCentiPer5s) &&
      (!prev || (row.baseCapacity > prev.baseCapacity && row.qiCentiPer5s > prev.qiCentiPer5s)) &&
      row.reserveCapacity === (row.level >= data.pool.unlockLevel ? data.pool.reserveCapacityMultiplier * row.baseCapacity : 0) &&
      costs(row.costToEnterProvisional, i === 0), `arrayLevels[${i}]`);
  });
  require(data.arrayAnchors.length === 14 &&
    data.arrayAnchors.every(([level], i, anchors) => i === 0 || level > anchors[i-1][0]), 'arrayAnchors');
  for (const [level, cap, rate] of data.arrayAnchors) {
    const row = data.arrayLevels[level - 1];
    require(row?.baseCapacity === cap && row.qiCentiPer5s === rate * 100, `array anchor ${level}`);
  }
  require(data.rootStages.length === 71 && data.scope.rootMaxChuanguo === 40, 'rootStages.length');
  data.rootStages.forEach((row, i) => {
    const previous = data.rootStages[i - 1];
    require(row.stage === i && row.step === (i === 0 ? 0 : (i - 1) % 10 + 1) &&
      row.enabledInChuanguo === (i <= data.scope.rootMaxChuanguo) &&
      (i === 0 ? row.bonusBp === 0 && row.costToEnter === 0
        : positive(row.bonusBp) && row.bonusBp > previous.bonusBp &&
          (i <= data.scope.rootMaxChuanguo ? row.costToEnter !== null && positive(row.costToEnter) : row.costToEnter === null)),
    `rootStages[${i}]`);
  });
  const validCaps = (caps: number[][], max: number) => caps[0]?.[0] === 0 && caps.at(-1)?.[1] === max &&
    caps.every(([n, cap], i) => Number.isSafeInteger(n) && n >= 0 && positive(cap) &&
      (i === 0 || n > caps[i-1][0] && cap > caps[i-1][1]));
  require(validCaps(data.arrayRealmCaps,60) && validCaps(data.rootRealmCaps,40) &&
    data.tutorialArrayCap === 1 && data.tutorialRootCap === 10, 'realm caps');
  require(data.cultivationBonusMilestones.length === 10, 'cultivationBonusMilestones.length');
  data.cultivationBonusMilestones.forEach((row,i,rows) => {
    const previous = rows[i-1];
    require(positive(row.arrayLevel) && row.arrayLevel <= data.scope.arrayMaxChuanguo &&
      Number.isSafeInteger(row.minGlobalLayerIndex) && row.minGlobalLayerIndex >= 0 &&
      row.bonusBp === (i+1)*200 &&
      (!previous || row.arrayLevel > previous.arrayLevel && row.minGlobalLayerIndex > previous.minGlobalLayerIndex),
    `cultivationBonusMilestones[${i}]`);
  });
  require(data.resonance.discountTiers.length === 6 && data.resonance.discountTiers.every((row,i) =>
    row.allFiveAtLeast === (i+1)*10 && row.discountBp === (i+1)*200), 'resonance');
  require(data.facilities.ids.join('/') === 'forest/mine/garden' &&
    data.facilities.resourceKeys.join('/') === WAREHOUSE_MATERIALS.join('/') &&
    data.facilities.levels.length === 6, 'facilities');
  require(data.affinity.targetStageFrom === 1 && data.affinity.targetStageTo === 10 &&
    data.affinity.discountBp === 1500, 'affinity');
  data.facilities.levels.forEach((row, i) => {
    const previous = data.facilities.levels[i - 1];
    require(row.level === i + 1 && positive(row.capacity) && positive(row.outputPerWorkerPerHour) &&
      (!previous || (row.capacity > previous.capacity && row.outputPerWorkerPerHour > previous.outputPerWorkerPerHour)) &&
      costs(row.nextUpgradeCostProvisional, i === 5), `facilities.levels[${i}]`);
  });
}
validateQiEconomyConfig(file);

export function getQiArrayLevel(level: number) {
  const row = QI_ECONOMY.arrayLevels[level - 1];
  if (!row) throw new Error(`Invalid Qi V1 array level ${level}`);
  return row;
}

export const minimumQiArrayLevel = (cost: number) =>
  QI_ECONOMY.arrayLevels.find(row => row.baseCapacity >= cost)?.level ?? null;

export function getQiRealmCaps(state: Pick<PlayerState, 'realm' | 'cultivationRulesVersion'>) {
  const n = getCultivationIndex(state.realm);
  return {
    n,
    array: n === null ? QI_ECONOMY.tutorialArrayCap :
      QI_ECONOMY.arrayRealmCaps.filter(([index]) => n >= index).at(-1)![1],
    root: n === null ? QI_ECONOMY.tutorialRootCap :
      QI_ECONOMY.rootRealmCaps.filter(([index]) => n >= index).at(-1)![1],
  };
}

export function getQiCultivationBonusBp(state: Pick<PlayerState, 'realm' | 'cultivationRulesVersion' | 'qiEconomyRulesVersion' | 'spiritArrayLevel'>) {
  if (state.qiEconomyRulesVersion !== QI_ECONOMY_RULES_VERSION) return 0;
  const { n } = getQiRealmCaps(state);
  if (n === null) return 0;
  return QI_ECONOMY.cultivationBonusMilestones.filter(row =>
    state.spiritArrayLevel >= row.arrayLevel && n >= row.minGlobalLayerIndex).at(-1)?.bonusBp ?? 0;
}
