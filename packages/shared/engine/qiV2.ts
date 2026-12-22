import {soulCapacity} from './soulEffects';
import { isItemForSale } from './shopAvailability';
import type { PlayerState } from '../types/player';
import { clonePlayerState } from './state';
import { SYSTEM_CONFIG, curveValue, getSubsystem } from './systemConfig';
import { addItem } from './inventory';
import { getMapDayKey } from './stamina';
import { RESOURCE_MICROS_PER_UNIT as MICRO, unitsToMicros } from './precision';
import {
  caveV2Levels, CAVE_V2_RECRUIT_CAP, CAVE_WAREHOUSES, CAVE_WAREHOUSE_FACILITY,
  QI_V2, CAVE_V2_IDS, caveV2StaffCap, qiV2PoolCapacity, qiV2PoolUnlock, caveV2LevelCap, qiV2Array, jointBalance, type CaveWarehouse, type PoolExchangeItem,
} from './qiV2Config';

const warehouses = <T>(fn: (key: CaveWarehouse) => T) =>
  Object.fromEntries(CAVE_WAREHOUSES.map(key => [key, fn(key)])) as Record<CaveWarehouse, T>;

export function caveV2Capacity(state: PlayerState, key: CaveWarehouse) {
  const id = CAVE_WAREHOUSE_FACILITY[key];
  return unitsToMicros(caveV2Levels(state)[state.caveFacilityLevels[id] - 1][id].capacity);
}

export function migrateQiEconomyV2(state: PlayerState, effectiveAt: number, fresh = false): PlayerState {
  if (state.qiEconomyRulesVersion === 2) return state;
  if (state.cultivationRulesVersion !== 2 || state.numericVersion !== 3 ||
      !Number.isSafeInteger(effectiveAt) || effectiveAt < (state.qiEconomy?.migration.effectiveAt ?? state.cultivationV3?.rulesMigration?.effectiveAt ?? 0))
    throw new Error('Invalid Qi V2 migration');
  const next = clonePlayerState(state);
  const cap = soulCapacity(state,qiV2Array(state.spiritArrayLevel).capacity);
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
    warehouseRulesVersion: 1,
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
  return migrateCaveArrayBalance(next);
}

const maxAidBp = Math.max(...Object.values(getSubsystem('qi_aid')!.tiers)
  .map(tier => curveValue(tier.outputPct, SYSTEM_CONFIG.maxLevel) * 100));

export function validQiV2(state: PlayerState) {
  const q = state.qiV2;
  const whole = (value: number, max = Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(value) && value >= 0 && value <= max;
  const decimal = (value: unknown) => typeof value === 'string' && /^(0|[1-9][0-9]{0,39})$/.test(value);
  if (!q || !validBalanceState(state) || !validWarehouseMigration(state) || state.qiEconomy || state.numericVersion !== 3 || state.cultivationRulesVersion !== 2 ||
    ![q.pool,q.frozen,q.lost,q.migration?.sourceFrozen,q.migration?.transferredHistorical].every(decimal) ||
    (q.artifactWork !== undefined && !whole(q.artifactWork, 49999999 + (state.cultivationV3?.phaseMs ?? 0) * ((5500 + maxAidBp + (state.estate?.soul?1200:0)) * qiV2Array(QI_V2.array.maxLevel).perRound + (state.estate?.soul?40000:0)))) ||
    (q.artifactCaveWork !== undefined && (!Array.isArray(q.artifactCaveWork) || q.artifactCaveWork.length !== CAVE_V2_IDS.length ||
      !q.artifactCaveWork.every(value=>whole(value, 9999 + q.cavePhaseMs*57600*CAVE_V2_RECRUIT_CAP*5)))) ||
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
    !whole(state.spiritQi, soulCapacity(state,qiV2Array(state.spiritArrayLevel).capacity) * SYSTEM_CONFIG.overflowCapacityMultiplier) ||
    (state.spiritArrayLevel < qiV2PoolUnlock(state) ? q.pool !== '0' : q.frozen !== '0')) return false;
  const originalUses = Object.values(q.migration.sourceRootStages).reduce((uses,stage)=>uses+Math.max(0,stage-1),0);
  if (q.rootAllowance !== Math.max(0,originalUses-qiV2Array(q.migration.sourceArrayLevel).rootUses)) return false;
  return Object.entries(q.exchange.counts).every(([id, count]) =>
    Object.hasOwn(QI_V2.exchange, id) && whole(count, QI_V2.exchange[id as PoolExchangeItem].daily)) &&
    Object.values(state.spiritRoots.stages).every(n => whole(n, 70) && n >= 1) &&
    Object.values(state.caveServants).every(n => whole(n, getCaveServantTotal(state))) &&
    Object.values(state.caveServants).reduce((a,b)=>a+b,0) <= getCaveServantTotal(state) &&
    Object.entries(state.caveFacilityLevels).every(([id,n]) => whole(n, caveV2LevelCap(state,id as keyof PlayerState['caveFacilityLevels'])) && n >= 1) &&
    CAVE_WAREHOUSES.every(key => whole(q.warehouseEscrow[key]) &&
      Number.isSafeInteger(q.migration.sourceWarehouses[key]) && whole(q.migration.sourceWarehouseEscrow[key]) &&
      whole(state.resources[key], caveV2Capacity(state,key) * (key === 'rawOre' ? 1 : SYSTEM_CONFIG.overflowCapacityMultiplier)));
}

export const getCaveServantTotal = (state: PlayerState) => QI_V2.cave.initialServants + (state.qiV2?.recruited ?? 0);

export function releaseHistoricalQi(state: PlayerState) {
  const qi = state.qiV2;
  if (!qi || state.spiritArrayLevel < qiV2PoolUnlock(state) || qi.frozen === '0') return;
  const total = BigInt(qi.pool)+BigInt(qi.frozen);
  const capacity=qiV2PoolCapacity(state);
  const held=capacity===null?total:BigInt(capacity)<total?BigInt(capacity):total;
  qi.pool=held.toString();
  if(jointBalance(state)) qi.poolEscrow=(BigInt(qi.poolEscrow!)+total-held).toString();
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
  const reason = !isItemForSale(itemId) ? 'item_unavailable'
    : !qi || state.spiritArrayLevel < qiV2PoolUnlock(state) ? 'pool_locked'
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

const storageKeys = ['wood','iron','herb','rawOre'] as const;
function validWarehouseMigration(state: PlayerState) {
  const q = state.qiV2;
  if (!q || (q.warehouseRulesVersion !== undefined && q.warehouseRulesVersion !== 1)) return false;
  if (q.warehouseMigration === undefined) return true;
  if (q.warehouseRulesVersion !== 1) return false;
  const m = q.warehouseMigration;
  return storageKeys.every(key => [m.sourceBalances?.[key],m.sourceEscrow?.[key],m.transferred?.[key]]
    .every(value=>Number.isSafeInteger(value) && value >= 0) && m.transferred[key] <= m.sourceBalances[key]);
}

/** Called after save validation, before time settlement. Overflow is preserved exactly once. */
export function migrateCaveStorage(state: PlayerState): PlayerState {
  if (!state.qiV2 || state.qiV2.warehouseRulesVersion === 1) return state;
  if (!validQiV2(state)) throw new Error('Invalid legacy warehouse state');
  const next = clonePlayerState(state);
  const q = next.qiV2!;
  q.warehouseRulesVersion = 1;
  const values = (fn:(key:typeof storageKeys[number])=>number) =>
    Object.fromEntries(storageKeys.map(key=>[key,fn(key)])) as Record<typeof storageKeys[number],number>;
  q.warehouseMigration = {
    sourceBalances:values(key=>state.resources[key]),
    sourceEscrow:values(key=>state.qiV2!.warehouseEscrow[key]),
    transferred:values(key=>Math.max(0,state.resources[key]-caveV2Capacity(next,key))),
  };
  for (const key of storageKeys) {
    const moved = q.warehouseMigration.transferred[key];
    const held = BigInt(q.warehouseEscrow[key]) + BigInt(moved);
    if (held > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('Warehouse escrow exceeds safe range');
    q.warehouseEscrow[key] = Number(held);
    next.resources[key] -= moved;
  }
  return next;
}

function validBalanceState(state:PlayerState) {
  const q=state.qiV2!;
  if(q.balanceVersion===undefined) return q.poolEscrow===undefined && q.balanceMigration===undefined && q.balanceV2Migration===undefined;
  if((q.balanceVersion!==1 && q.balanceVersion!==2) || q.warehouseRulesVersion!==1 || typeof q.poolEscrow!=='string' ||
      !/^(0|[1-9][0-9]{0,39})$/.test(q.poolEscrow) || typeof q.pool!=='string' || !/^(0|[1-9][0-9]{0,39})$/.test(q.pool)) return false;
  const cap=qiV2PoolCapacity(state);
  if(cap===null || BigInt(q.pool)>BigInt(cap)) return false;
  const whole=(n:unknown):n is number=>typeof n==='number' && Number.isSafeInteger(n) && n>=0;
  const v2=q.balanceV2Migration;
  if(v2!==undefined && (q.balanceVersion!==2 ||
      !CAVE_WAREHOUSES.every(key=>whole(v2.sourceBalances?.[key]) && whole(v2.transferred?.[key]) && v2.transferred[key]<=v2.sourceBalances[key])))
    return false;
  const m=q.balanceMigration;
  if(!m) return true;
  return [m.sourcePool,m.sourceFrozen].every(n=>typeof n==='string' && /^(0|[1-9][0-9]{0,39})$/.test(n)) &&
    CAVE_WAREHOUSES.every(key=>[m.sourceBalances?.[key],m.sourceEscrow?.[key],m.transferred?.[key]].every(whole) &&
      m.transferred[key]<=m.sourceBalances[key]) &&
    CAVE_V2_IDS.every(id=>whole(m.sourceAssignments?.[id]) && whole(m.returnedToIdle?.[id]) && m.returnedToIdle[id]<=m.sourceAssignments[id]);
}

/** Bring any Qi V2 save to the current cave balance (version 2), one validated step at a time. */
export function migrateCaveArrayBalance(state:PlayerState):PlayerState {
  if(!state.qiV2 || state.qiV2.balanceVersion===2) return state;
  return migrateCaveBalanceV2(migrateCaveArrayBalanceV1(state));
}

/**
 * Version 1 → 2 (灵粮约束版): new output, food wages, capacity and wood price curve.
 * Levels, servants, assignments and the qi pool stay untouched. A few farm levels hold less
 * food than before, so any amount above the new capacity moves into escrow, never deleted.
 */
export function migrateCaveBalanceV2(state:PlayerState):PlayerState {
  if(!state.qiV2 || state.qiV2.balanceVersion===2) return state;
  if(state.qiV2.balanceVersion!==1 || !validQiV2(state)) throw new Error('Invalid cave balance V1 state');
  const next=clonePlayerState(state),q=next.qiV2!;
  q.balanceVersion=2;
  const transferred=warehouses(k=>Math.max(0,state.resources[k]-caveV2Capacity(next,k)));
  // Only a save that actually lost room keeps a receipt; fresh and ordinary saves stay clean.
  if(CAVE_WAREHOUSES.some(k=>transferred[k]>0)) q.balanceV2Migration={sourceBalances:warehouses(k=>state.resources[k]),transferred};
  for(const key of CAVE_WAREHOUSES) {
    const moved=transferred[key];
    const escrow=BigInt(q.warehouseEscrow[key])+BigInt(moved);
    if(escrow>BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('Warehouse escrow exceeds safe range');
    q.warehouseEscrow[key]=Number(escrow);next.resources[key]-=moved;
  }
  // The last payroll was priced under version 1 wages.
  q.lastPayroll=null;
  return next;
}

/** Validate legacy rules first, then migrate on a clone; never discard resources or workers. */
export function migrateCaveArrayBalanceV1(state:PlayerState):PlayerState {
  if(!state.qiV2 || state.qiV2.balanceVersion===1 || state.qiV2.balanceVersion===2) return state;
  if(!validQiV2(state)) throw new Error('Invalid legacy cave/array state');
  const staged=migrateCaveStorage(state);
  const next=clonePlayerState(staged),q=next.qiV2!;
  q.balanceVersion=1;q.poolEscrow='0';
  q.balanceMigration={
    sourceBalances:warehouses(k=>staged.resources[k]),sourceEscrow:warehouses(k=>staged.qiV2!.warehouseEscrow[k]),
    transferred:warehouses(k=>Math.max(0,staged.resources[k]-caveV2Capacity(next,k))),
    sourceAssignments:{...staged.caveServants},returnedToIdle:{...staged.caveServants},
    sourcePool:q.pool,sourceFrozen:q.frozen,
  };
  for(const key of CAVE_WAREHOUSES) {
    const moved=q.balanceMigration.transferred[key];
    const escrow=BigInt(q.warehouseEscrow[key])+BigInt(moved);
    if(escrow>BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('Warehouse escrow exceeds safe range');
    q.warehouseEscrow[key]=Number(escrow);next.resources[key]-=moved;
  }
  for(const id of CAVE_V2_IDS) {
    const moved=Math.max(0,next.caveServants[id]-caveV2StaffCap(next,id));
    q.balanceMigration.returnedToIdle[id]=moved;next.caveServants[id]-=moved;
  }
  if(next.spiritArrayLevel>=qiV2PoolUnlock(next)) {
    const total=BigInt(q.pool)+BigInt(q.frozen),cap=BigInt(qiV2PoolCapacity(next)!);
    q.pool=(total<cap?total:cap).toString();q.poolEscrow=(total-BigInt(q.pool)).toString();
    q.migration.transferredHistorical=(BigInt(q.migration.transferredHistorical)+BigInt(q.frozen)).toString();q.frozen='0';
  }
  q.lastPayroll=null;
  return next;
}
