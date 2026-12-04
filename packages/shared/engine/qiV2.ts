import type { PlayerState } from '../types/player';
import { clonePlayerState } from './state';
import { addItem } from './inventory';
import { getMapDayKey } from './stamina';
import { RESOURCE_MICROS_PER_UNIT as MICRO, unitsToMicros } from './precision';
import {
  CAVE_V2_LEVELS, CAVE_V2_RECRUIT_CAP, CAVE_WAREHOUSES, CAVE_WAREHOUSE_FACILITY,
  QI_V2, caveV2LevelCap, qiV2Array, type CaveWarehouse, type PoolExchangeItem,
} from './qiV2Config';

const warehouses = <T>(fn: (key: CaveWarehouse) => T) =>
  Object.fromEntries(CAVE_WAREHOUSES.map(key => [key, fn(key)])) as Record<CaveWarehouse, T>;

export function caveV2Capacity(state: PlayerState, key: CaveWarehouse) {
  const id = CAVE_WAREHOUSE_FACILITY[key];
  return unitsToMicros(CAVE_V2_LEVELS[state.caveFacilityLevels[id] - 1][id].capacity);
}

export function migrateQiEconomyV2(state: PlayerState, effectiveAt: number, fresh = false): PlayerState {
  if (state.qiEconomyRulesVersion === 2) return state;
  if (state.cultivationRulesVersion !== 2 || state.numericVersion !== 3 ||
      !Number.isSafeInteger(effectiveAt) || effectiveAt < (state.qiEconomy?.migration.effectiveAt ?? state.cultivationV3?.rulesMigration?.effectiveAt ?? 0))
    throw new Error('Invalid Qi V2 migration');
  const next = clonePlayerState(state);
  const cap = qiV2Array(state.spiritArrayLevel).capacity;
  const previous = state.qiEconomy;
  const historical = BigInt(previous?.escrow.qi ?? 0) + BigInt(previous?.escrow.reserve ?? 0);
  const frozen = historical + BigInt(previous?.reserve ?? 0) + BigInt(Math.max(0, state.spiritQi - cap));
  const poolOpen = state.spiritArrayLevel >= QI_V2.array.poolUnlock;
  const tested = !!state.spiritRoots.fateRemark || state.spiritRoots.affinity.length > 0 ||
    Object.values(state.spiritRoots.stages).some(stage => stage > 0);
  for (const id of Object.keys(next.spiritRoots.stages) as (keyof PlayerState['spiritRoots']['stages'])[])
    next.spiritRoots.stages[id] = Math.max(1, state.spiritRoots.stages[id]);
  const uses = Object.values(next.spiritRoots.stages).reduce((n, stage) => n + stage - 1, 0);
  next.qiEconomyRulesVersion = 2;
  delete next.qiEconomy;
  next.spiritQi = Math.min(state.spiritQi, cap);
  next.caveHalted = false;
  if (fresh) next.caveServants = { ...QI_V2.cave.initialAssignments };
  const sourceWarehouseEscrow = warehouses(key => key !== 'food' && key !== 'rawOre' ? previous?.escrow[key] ?? 0 : 0);
  const warehouseEscrow = warehouses(key => {
    const value = Math.max(0, state.resources[key]);
    next.resources[key] = Math.min(caveV2Capacity(state, key), value - value % MICRO);
    const escrow = value - next.resources[key] + sourceWarehouseEscrow[key];
    if (!Number.isSafeInteger(escrow)) throw new Error('Historical warehouse escrow exceeds range');
    return escrow;
  });
  next.qiV2 = {
    pool: poolOpen ? frozen.toString() : '0', frozen: poolOpen ? '0' : frozen.toString(),
    lost: previous?.lost ?? '0', rootTested: tested, rootAllowance: Math.max(0, uses - qiV2Array(state.spiritArrayLevel).rootUses),
    recruited: 0, cavePhaseMs: state.cultivationV3!.phaseMs, lastPayroll: null, warehouseEscrow,
    exchange: { day: 0, counts: {} },
    migration: {
      effectiveAt, sourceRules: state.qiEconomyRulesVersion ?? 0, sourceQi: state.spiritQi,
      sourceReserve: previous?.reserve ?? 0, sourceFrozen: historical.toString(),
      sourceWarehouses: warehouses(key => state.resources[key]), sourceWarehouseEscrow,
      sourceRootStages: { ...state.spiritRoots.stages }, sourceFacilities: { ...state.caveFacilityLevels },
      sourceArrayLevel: state.spiritArrayLevel, transferredHistorical: poolOpen ? frozen.toString() : '0',
    },
  };
  return next;
}

export function validQiV2(state: PlayerState) {
  const q = state.qiV2;
  const whole = (value: number, max = Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(value) && value >= 0 && value <= max;
  const decimal = (value: unknown) => typeof value === 'string' && /^(0|[1-9][0-9]{0,39})$/.test(value);
  if (!q || state.qiEconomy || state.numericVersion !== 3 || state.cultivationRulesVersion !== 2 ||
    ![q.pool,q.frozen,q.lost,q.migration?.sourceFrozen,q.migration?.transferredHistorical].every(decimal) ||
    !whole(q.recruited, CAVE_V2_RECRUIT_CAP - QI_V2.cave.initialServants) ||
    !whole(q.migration?.effectiveAt) ||
    q.migration.effectiveAt < (state.cultivationV3?.rulesMigration?.effectiveAt ?? 0) ||
    !whole(q.migration.sourceQi) || !whole(q.migration.sourceReserve) ||
    ![0,1].includes(q.migration.sourceRules) ||
    !whole(q.migration.sourceArrayLevel,state.spiritArrayLevel) || q.migration.sourceArrayLevel < 1 ||
    !q.migration.sourceRootStages || !q.migration.sourceFacilities ||
    !q.migration.sourceWarehouses || !q.migration.sourceWarehouseEscrow ||
    !whole(q.rootAllowance, QI_V2.array.maxRootUses) || !whole(q.cavePhaseMs, QI_V2.cave.roundMs - 1) ||
    typeof q.rootTested !== 'boolean' || !whole(q.exchange?.day) || !q.exchange?.counts ||
    (q.lastPayroll !== null && (!whole(q.lastPayroll?.wages) || typeof q.lastPayroll?.paid !== 'boolean')) ||
    q.cavePhaseMs % 5000 !== state.cultivationV3?.phaseMs ||
    state.spiritArrayLevel > (state.worldLayer === 'chuanguo' ? 60 : QI_V2.array.maxLevel) ||
    !whole(state.spiritQi, qiV2Array(state.spiritArrayLevel).capacity) ||
    (state.spiritArrayLevel < QI_V2.array.poolUnlock ? q.pool !== '0' : q.frozen !== '0')) return false;
  const originalUses = Object.values(q.migration.sourceRootStages).reduce((uses,stage)=>uses+Math.max(0,stage-1),0);
  if (q.rootAllowance !== Math.max(0,originalUses-qiV2Array(q.migration.sourceArrayLevel).rootUses)) return false;
  return Object.entries(q.exchange.counts).every(([id, count]) =>
    Object.hasOwn(QI_V2.exchange, id) && whole(count, QI_V2.exchange[id as PoolExchangeItem].daily)) &&
    Object.values(state.spiritRoots.stages).every(n => whole(n, 70) && n >= 1) &&
    Object.values(state.caveServants).every(n => whole(n, getCaveServantTotal(state))) &&
    Object.values(state.caveServants).reduce((a,b)=>a+b,0) <= getCaveServantTotal(state) &&
    Object.values(state.caveFacilityLevels).every(n => whole(n, caveV2LevelCap(state)) && n >= 1) &&
    CAVE_WAREHOUSES.every(key => whole(q.warehouseEscrow[key]) &&
      Number.isSafeInteger(q.migration.sourceWarehouses[key]) && whole(q.migration.sourceWarehouseEscrow[key]) &&
      whole(state.resources[key], caveV2Capacity(state,key)));
}

export const getCaveServantTotal = (state: PlayerState) => QI_V2.cave.initialServants + (state.qiV2?.recruited ?? 0);

export function releaseHistoricalQi(state: PlayerState) {
  const qi = state.qiV2;
  if (!qi || state.spiritArrayLevel < QI_V2.array.poolUnlock || qi.frozen === '0') return;
  qi.pool = (BigInt(qi.pool) + BigInt(qi.frozen)).toString();
  qi.migration.transferredHistorical = qi.frozen;
  qi.frozen = '0';
}

export function getQiPoolExchangePlan(state: PlayerState, itemId: PoolExchangeItem, quantity: number, day = state.stamina.lastResetDayKey) {
  const qi = state.qiV2;
  const spec = QI_V2.exchange[itemId];
  const used = qi?.exchange.day === day ? qi.exchange.counts[itemId] ?? 0 : 0;
  const validQuantity = Number.isSafeInteger(quantity) && quantity > 0 && quantity <= spec.daily;
  const cost = validQuantity ? quantity * spec.price : 0;
  const remaining = spec.daily - used;
  const reason = !qi || state.spiritArrayLevel < QI_V2.array.poolUnlock ? 'pool_locked'
    : !validQuantity ? 'invalid_quantity'
    : !Number.isSafeInteger(day) || day < qi.exchange.day || quantity > remaining ? 'daily_limit'
    : BigInt(qi.pool) < BigInt(cost) ? 'insufficient_pool' : null;
  return { itemId, quantity, cost, price: spec.price, remaining, day, reason };
}

export function exchangeQiPool(state: PlayerState, itemId: PoolExchangeItem, quantity: number) {
  if (!Object.hasOwn(QI_V2.exchange,itemId)) return { ok: false, nextState: state, reason: 'unknown_item' };
  const plan = getQiPoolExchangePlan(state,itemId,quantity);
  if (plan.reason) return {ok:false,nextState:state,reason:plan.reason};
  const granted = addItem(state,itemId,quantity);
  if (!granted.ok) return granted;
  const qi = granted.nextState.qiV2!;
  qi.pool = (BigInt(qi.pool) - BigInt(plan.cost)).toString();
  if (qi.exchange.day !== plan.day) qi.exchange = { day:plan.day, counts:{} };
  qi.exchange.counts[itemId] = (qi.exchange.counts[itemId] ?? 0) + quantity;
  return {ok:true,nextState:granted.nextState,detail:{...plan,instanceIds:granted.detail?.instanceIds,pool:qi.pool}};
}

export function getEconomyRoundTiming(state: PlayerState, sinceLastSettlementMs = 0) {
  const elapsed = Number.isFinite(sinceLastSettlementMs) ? Math.max(0,Math.floor(sinceLastSettlementMs)) : 0;
  const remaining = (phase: number, period: number) => period - (phase+elapsed)%period;
  return { qiMs:remaining(state.cultivationV3?.phaseMs ?? 0,5000),
    caveMs:remaining(state.qiV2?.cavePhaseMs ?? 0,QI_V2.cave.roundMs) };
}
