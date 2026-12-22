import {soulCapacity} from './soulEffects';
import { caveV2Capacity, validQiV2 } from './qiV2';
import { qiV2Array, qiV2PoolUnlock, caveV2Levels, jointBalance, CAVE_WAREHOUSE_FACILITY, CAVE_WAREHOUSES, type CaveWarehouse } from './qiV2Config';
import { getQiArrayLevel, getQiRealmCaps, MATERIAL_FACILITY, QI_ECONOMY, QI_ECONOMY_RULES_VERSION, WAREHOUSE_MATERIALS, type MaterialCost, type WarehouseMaterial } from './qiConfig';
import { unitsToMicros } from './precision';
import { clonePlayerState } from './state';
import type { PlayerState, QiEscrowResource, ResourceId } from '../types/player';

export const QI_ESCROW_RESOURCES = ['qi', 'reserve', ...WAREHOUSE_MATERIALS] as const;
const hasV1 = (state: PlayerState) => state.qiEconomyRulesVersion === QI_ECONOMY_RULES_VERSION;
const denominator = BigInt(QI_ECONOMY.time.qiWorkDenominator);

export function warehouseCapacityMicro(state: PlayerState, material: WarehouseMaterial) {
  if (state.qiV2) return caveV2Capacity(state, material);
  return unitsToMicros(QI_ECONOMY.facilities.levels[state.caveFacilityLevels[MATERIAL_FACILITY[material]] - 1].capacity);
}

export function materialCostPlan(state: PlayerState, cost: MaterialCost) {
  return WAREHOUSE_MATERIALS.map(material => {
    const required = unitsToMicros(cost[material]);
    const held = state.resources[material];
    const capacity = state.qiEconomyRulesVersion ? warehouseCapacityMicro(state, material) : null;
    return {
      material, held, required, capacity,
      shortage: Math.max(0, required - held),
      capacityShortage: capacity === null ? 0 : Math.max(0, required - capacity),
      minimumLevel: state.qiV2 ? caveV2Levels(state).findIndex(row => row[MATERIAL_FACILITY[material]].capacity >= cost[material]) + 1 || null
        : QI_ECONOMY.facilities.levels.find(row => row.capacity >= cost[material])?.level ?? null,
    };
  });
}

/** Caller supplies a cloned wallet. Food keeps its existing signed-balance semantics. */
export function creditResourceMicro(state: PlayerState, wallet: PlayerState['resources'], key: ResourceId, requested: number) {
  if (!Number.isSafeInteger(requested) || requested < 0) throw new Error('Invalid resource credit');
  const capacity = state.qiV2 && CAVE_WAREHOUSES.some(material => material === key)
    ? caveV2Capacity(state, key as CaveWarehouse)
    : hasV1(state) && WAREHOUSE_MATERIALS.some(material => material === key)
      ? warehouseCapacityMicro(state, key as WarehouseMaterial) : Number.MAX_SAFE_INTEGER;
  const credited = Math.min(requested, Math.max(0, capacity - wallet[key]));
  const lost = requested - credited;
  wallet[key] += credited;
  return { credited, lost };
}

export interface QiIncome {
  base: number;
  reserve: number;
  lost: number;
  produced: number;
}

export const emptyQiIncome = (): QiIncome => ({ base: 0, reserve: 0, lost: 0, produced: 0 });

/** Called only at the shared round boundary, or over a batch of complete rounds. */
export function postQiWork(state: PlayerState, work: bigint, income: QiIncome) {
  const economy = state.qiEconomy!;
  const array = getQiArrayLevel(state.spiritArrayLevel);
  const total = work + BigInt(economy.carry);
  const produced = Number(total / denominator);
  economy.roundWork = 0;
  economy.carry = Number(total % denominator);
  const base = Math.min(produced, array.baseCapacity - state.spiritQi);
  const reserve = Math.min(produced - base, array.reserveCapacity - economy.reserve);
  const lost = produced - base - reserve;
  state.spiritQi += base;
  economy.reserve += reserve;
  income.base += base;
  income.reserve += reserve;
  income.lost += lost;
  if (lost) economy.lost = (BigInt(economy.lost) + BigInt(lost)).toString();
  income.produced += produced;
}

export function qiWorkFor(state: PlayerState, elapsedMs: number, decaying: boolean) {
  return BigInt(getQiArrayLevel(state.spiritArrayLevel).qiCentiPer5s *
    (decaying ? QI_ECONOMY.time.decayNumerator : QI_ECONOMY.time.normalNumerator)) * BigInt(elapsedMs);
}

export function migrateQiEconomyV1(state: PlayerState, effectiveAt: number): PlayerState {
  if (hasV1(state)) return state;
  if (state.numericVersion !== 3 || state.cultivationRulesVersion !== 2 ||
      !Number.isSafeInteger(effectiveAt) || effectiveAt < (state.cultivationV3?.rulesMigration?.effectiveAt ?? 0))
    throw new Error('Invalid Qi economy source or cutover');
  const next = clonePlayerState(state);
  const capacities = getQiArrayLevel(state.spiritArrayLevel);
  const source = {
    qi: state.spiritQi, reserve: state.qiEconomy?.reserve ?? 0,
    wood: state.resources.wood, iron: state.resources.iron, herb: state.resources.herb,
  };
  next.spiritQi = Math.min(source.qi, capacities.baseCapacity);
  const reserve = Math.min(source.reserve, capacities.reserveCapacity);
  const escrow = { qi: source.qi - next.spiritQi, reserve: source.reserve - reserve, wood: 0, iron: 0, herb: 0 };
  for (const material of WAREHOUSE_MATERIALS) {
    next.resources[material] = Math.min(source[material], warehouseCapacityMicro(state, material));
    escrow[material] = source[material] - next.resources[material];
  }
  next.qiEconomyRulesVersion = QI_ECONOMY_RULES_VERSION;
  next.qiEconomy = {
    reserve, escrow, roundWork: 0, carry: 0, lost: '0',
    migration: { effectiveAt, source, arrayLevel: state.spiritArrayLevel,
      rootStages: { ...state.spiritRoots.stages }, facilityLevels: { ...state.caveFacilityLevels } },
  };
  return next;
}

export function validQiEconomyState(state: PlayerState): boolean {
  if (state.qiEconomyRulesVersion === 2) return validQiV2(state);
  if (state.qiV2) return false;
  if (state.qiEconomyRulesVersion === undefined) return state.qiEconomy === undefined;
  if (!hasV1(state) || !state.qiEconomy || state.numericVersion !== 3 || state.cultivationRulesVersion !== 2) return false;
  const { reserve, roundWork, carry, lost, escrow, migration } = state.qiEconomy;
  const array = QI_ECONOMY.arrayLevels[state.spiritArrayLevel - 1];
  const int = (n: number, max = Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(n) && n >= 0 && n <= max;
  if (!array || !escrow || !migration?.source || !migration.rootStages || !migration.facilityLevels ||
      !int(reserve, array.reserveCapacity) || !int(roundWork,
        QI_ECONOMY.arrayLevels[59].qiCentiPer5s * QI_ECONOMY.time.normalNumerator * (state.cultivationV3?.phaseMs ?? 0)) ||
      typeof lost !== 'string' || !/^(0|[1-9][0-9]{0,39})$/.test(lost) ||
      !int(carry, QI_ECONOMY.time.qiWorkDenominator - 1) || !int(migration.effectiveAt) ||
      migration.effectiveAt < (state.cultivationV3?.rulesMigration?.effectiveAt ?? 0) ||
      !int(migration.arrayLevel, Math.min(8, state.spiritArrayLevel)) || migration.arrayLevel < 1 ||
      !Object.entries(state.spiritRoots.stages).every(([element, stage]) =>
        int(migration.rootStages[element as keyof typeof migration.rootStages], Math.min(20, stage))) ||
      !Object.entries(state.caveFacilityLevels).every(([facility, level]) =>
        int(migration.facilityLevels[facility as keyof typeof migration.facilityLevels], Math.min(3, level)) &&
        migration.facilityLevels[facility as keyof typeof migration.facilityLevels] >= 1) ||
      !QI_ESCROW_RESOURCES.every(key => int(migration.source[key]) && int(escrow[key], migration.source[key]))) return false;
  const caps = getQiRealmCaps(state);
  if (state.spiritArrayLevel > Math.max(caps.array, migration.arrayLevel) ||
      Object.entries(state.spiritRoots.stages).some(([id, stage]) =>
        stage > Math.max(caps.root, migration.rootStages[id as keyof PlayerState['spiritRoots']['stages']]))) return false;
  const openingArray = getQiArrayLevel(migration.arrayLevel);
  return int(state.spiritQi, array.baseCapacity) &&
    escrow.qi <= Math.max(0, migration.source.qi - openingArray.baseCapacity) &&
    escrow.reserve <= Math.max(0, migration.source.reserve - openingArray.reserveCapacity) &&
    WAREHOUSE_MATERIALS.every(key => int(state.resources[key], warehouseCapacityMicro(state, key)) &&
      escrow[key] <= Math.max(0, migration.source[key] - unitsToMicros(
        QI_ECONOMY.facilities.levels[migration.facilityLevels[MATERIAL_FACILITY[key]] - 1].capacity)));
}

export function getQiWithdrawalPlan(state: PlayerState, from: 'pool' | 'escrow', resource: QiEscrowResource) {
  if (state.qiV2) {
    if(jointBalance(state) && resource==='qi') {
      const open=state.spiritArrayLevel>=qiV2PoolUnlock(state);
      const capacity=soulCapacity(state,qiV2Array(state.spiritArrayLevel).capacity),balance=state.spiritQi,space=Math.max(0,capacity-balance);
      const exact=open?BigInt(from==='pool'?state.qiV2.pool:state.qiV2.poolEscrow!):0n;
      const sourceBalance=Number(exact>BigInt(Number.MAX_SAFE_INTEGER)?BigInt(Number.MAX_SAFE_INTEGER):exact);
      return {from,resource,target:'qi' as const,capacity,balance,sourceBalance,space,maximum:Math.min(space,sourceBalance),
        arrayLevel:state.spiritArrayLevel,facilityLevel:null};
    }
    const target = from === 'pool' ? 'qi' : resource;
    const warehouse = target !== 'qi' && target !== 'reserve' ? target : null;
    const capacity = warehouse ? caveV2Capacity(state,warehouse) : 0;
    const balance = warehouse ? state.resources[warehouse] : 0;
    const sourceBalance = warehouse ? state.qiV2.warehouseEscrow[warehouse] : 0;
    const space = Math.max(0,capacity-balance);
    return {from,resource,target,capacity,balance,sourceBalance,space,maximum:Math.min(space,sourceBalance),
      arrayLevel:state.spiritArrayLevel,facilityLevel:warehouse ? state.caveFacilityLevels[CAVE_WAREHOUSE_FACILITY[warehouse]] : null};
  }
  const economy = state.qiEconomy;
  if (resource === 'food' || resource === 'rawOre') return {from,resource,target:resource,capacity:0,balance:0,sourceBalance:0,
    space:0,maximum:0,arrayLevel:state.spiritArrayLevel,facilityLevel:null};
  const array = getQiArrayLevel(state.spiritArrayLevel);
  const target = from === 'pool' ? 'qi' : resource;
  const capacity = target === 'qi' ? array.baseCapacity : target === 'reserve' ? array.reserveCapacity
    : warehouseCapacityMicro(state, target);
  const balance = target === 'qi' ? state.spiritQi : target === 'reserve' ? economy?.reserve ?? 0
    : state.resources[target];
  const sourceBalance = (from === 'pool' ? economy?.reserve : economy?.escrow[resource]) ?? 0;
  const space = Math.max(0, capacity - balance);
  return { from, resource, target, capacity, balance, sourceBalance, space,
    maximum: Math.min(space, sourceBalance), arrayLevel: state.spiritArrayLevel,
    facilityLevel: target === 'qi' || target === 'reserve' ? null : state.caveFacilityLevels[MATERIAL_FACILITY[target]] };
}

export function withdrawQiEconomy(state: PlayerState, from: 'pool' | 'escrow', resource: QiEscrowResource, amount: number) {
  if (state.qiV2) {
    if(jointBalance(state) && resource==='qi') {
      if(state.spiritArrayLevel<qiV2PoolUnlock(state)) return {ok:false,nextState:state,reason:'pool_locked'};
      const plan=getQiWithdrawalPlan(state,from,resource);
      if(!Number.isSafeInteger(amount) || amount<=0 || amount>plan.maximum)
        return {ok:false,nextState:state,reason:amount>plan.space?'insufficient_capacity':'invalid_withdrawal'};
      const next=clonePlayerState(state),key=from==='pool'?'pool':'poolEscrow';
      next.qiV2![key]=(BigInt(next.qiV2![key]!)-BigInt(amount)).toString();next.spiritQi+=amount;
      return {ok:true,nextState:next,detail:{...plan,transferred:amount}};
    }
    if (from !== 'escrow' || resource === 'qi' || resource === 'reserve')
      return {ok:false,nextState:state,reason:'pool_exchange_only'};
    const plan = getQiWithdrawalPlan(state,from,resource);
    if (!Number.isSafeInteger(amount) || amount <= 0 || amount > plan.maximum)
      return {ok:false,nextState:state,reason:amount > plan.space ? 'insufficient_capacity' : 'invalid_withdrawal'};
    const next = clonePlayerState(state);
    next.qiV2!.warehouseEscrow[resource] -= amount;
    next.resources[resource] += amount;
    return {ok:true,nextState:next,detail:{...plan,transferred:amount}};
  }
  if (resource === 'food' || resource === 'rawOre') return {ok:false,nextState:state,reason:'invalid_withdrawal'};
  if (!hasV1(state) || (from === 'pool' && (resource !== 'qi' || state.spiritArrayLevel < QI_ECONOMY.pool.unlockLevel)))
    return {ok: false, nextState: state, reason: 'pool_locked'};
  const plan = getQiWithdrawalPlan(state, from, resource);
  if (!Number.isSafeInteger(amount) || amount <= 0 || amount > plan.maximum)
    return {ok: false, nextState: state, reason: amount > plan.space ? 'insufficient_capacity' : 'invalid_withdrawal'};
  const next = clonePlayerState(state);
  if (from === 'pool') next.qiEconomy!.reserve -= amount;
  else next.qiEconomy!.escrow[resource] -= amount;
  if (plan.target === 'qi') next.spiritQi += amount;
  else if (plan.target === 'reserve') next.qiEconomy!.reserve += amount;
  else next.resources[plan.target] += amount;
  return {ok: true, nextState: next, detail: {...plan, transferred: amount,
    base: next.spiritQi, reserve: next.qiEconomy!.reserve, escrow: next.qiEconomy!.escrow}};
}

export const inheritedRoot = (state: PlayerState, element: keyof PlayerState['spiritRoots']['stages']) =>
  hasV1(state) && state.spiritRoots.stages[element] > getQiRealmCaps(state).root;
