import type { CaveFacilityId, PlayerState } from '../types/player';
import { clonePlayerState } from './state';
import { RESOURCE_MICROS_PER_UNIT as MICRO, unitsToMicros } from './precision';
import { caveV2Capacity, getCaveServantTotal } from './qiV2';
import { CAVE_V2_IDS, CAVE_V2_LEVELS, CAVE_V2_RECRUIT_CAP, QI_V2, caveV2LevelCap, caveV2StaffCap, type CaveWarehouse } from './qiV2Config';

const cave = QI_V2.cave;
const people = (state: PlayerState) => CAVE_V2_IDS.reduce((n,id) => n + state.caveServants[id],0);

export function getCavePayroll(state: PlayerState) {
  const gross = cave.output * state.caveServants.farm;
  const wages = CAVE_V2_IDS.reduce((sum,id) => sum + state.caveServants[id] * cave.facilities[id].wage,0);
  const capacity = caveV2Capacity(state,'food') / MICRO;
  const food = Math.floor(state.resources.food / MICRO);
  return {gross,wages,capacity,food,canPay:Math.min(capacity,food+gross)>=wages};
}

export function getServantRecruitPlan(state: PlayerState, quantity = 1) {
  const owned = getCaveServantTotal(state);
  const paid = state.qiV2?.recruited ?? 0;
  const validQuantity = Number.isSafeInteger(quantity) && quantity > 0 && quantity <= CAVE_V2_RECRUIT_CAP;
  const batchCost = (count:number) => {
    const rising = Math.min(count,Math.max(0,Math.ceil(cave.recruitMaximum/cave.recruitStep)-1-paid));
    return cave.recruitStep*rising*(2*paid+rising+1)/2+(count-rising)*cave.recruitMaximum;
  };
  const cost = validQuantity ? batchCost(quantity) : 0;
  const capacity = caveV2Capacity(state,'food') / MICRO;
  const available = Math.floor(state.resources.food / MICRO);
  const assigned = people(state);
  let maxQuantity = 0, upper = state.qiV2 ? Math.max(0,CAVE_V2_RECRUIT_CAP-owned) : 0;
  while (maxQuantity < upper) {
    const middle = Math.ceil((maxQuantity+upper)/2);
    if (batchCost(middle) <= Math.min(capacity,available)) maxQuantity = middle;
    else upper = middle-1;
  }
  const reason = !validQuantity ? 'invalid_quantity' : !state.qiV2 ? 'rules_required' : owned + quantity > CAVE_V2_RECRUIT_CAP ? 'servant_limit'
    : capacity < cost ? 'insufficient_capacity' : available < cost ? 'insufficient_food' : null;
  return {owned,paid,assigned,idle:owned-assigned,cost,capacity,available,reason,maxQuantity};
}

export function recruitCaveServant(state: PlayerState, quantity = 1) {
  const plan = getServantRecruitPlan(state, quantity);
  if (plan.reason) return {ok:false,nextState:state,reason:plan.reason};
  const next = clonePlayerState(state);
  next.resources.food -= unitsToMicros(plan.cost);
  next.qiV2!.recruited += quantity;
  return {ok:true,nextState:next,detail:{cost:plan.cost,owned:plan.owned+quantity,quantity}};
}

export function getCaveV2Upgrade(state: PlayerState, id: CaveFacilityId) {
  const level = state.caveFacilityLevels[id];
  const table = CAVE_V2_LEVELS[level - 1][id];
  const cost = table.upgrade;
  const upgrade = level < caveV2LevelCap(state) ? {level:level+1,cost:{wood:cost}} : undefined;
  const capacity = caveV2Capacity(state,'wood');
  const required = unitsToMicros(cost);
  const capacityBlocked = !!upgrade && capacity < required;
  const held = state.resources.wood;
  const staffCap = caveV2StaffCap(state, id);
  const nextStaffCap = upgrade ? staffCap + cave.facilities[id].staffPerLevel : staffCap;
  return { level, upgrade, staffCap, nextStaffCap, affordable: !!upgrade && !capacityBlocked && held >= required, capacityBlocked,
    materials: upgrade ? [{material:'wood' as const,held,required,capacity,shortage:Math.max(0,required-held),
      capacityShortage:Math.max(0,required-capacity),minimumLevel:CAVE_V2_LEVELS.findIndex(row=>row.forest.capacity>=cost)+1}] : [],
    outputMicroPerSecond: unitsToMicros(cave.output * state.caveServants[id]) / 10,
  };
}

/** A fixed payroll has no intermediate spill in the deficit branch. */
export function cavePayrollAfter(food: number, capacity: number, gross: number, wages: number, rounds: number) {
  if (wages > capacity) return { paid:0, food:Math.min(capacity,food+gross*rounds) };
  if (gross >= wages) return { paid:rounds, food:Math.min(capacity,food+(gross-wages)*rounds) };
  const issued = food + gross*rounds;
  const paid = Math.min(rounds,Math.floor(issued/wages));
  return {paid,food:issued-paid*wages};
}

export function settleCaveV2(state: PlayerState,next:PlayerState, elapsedMs: number, eligibleMs: number) {
  const phaseMs = state.qiV2!.cavePhaseMs;
  const rounds = Math.floor((phaseMs+eligibleMs)/cave.roundMs);
  next.qiV2!.cavePhaseMs = (phaseMs+elapsedMs)%cave.roundMs;
  const resourcesAfter = {...state.resources};
  const gainedMicro: PlayerState['resources'] = {food:0,wood:0,iron:0,herb:0,rawOre:0,spiritStone:0};
  const lostMicro: Partial<PlayerState['resources']> = {};
  if (!rounds) return {resourcesAfter,gainedMicro,lostMicro,halted:state.caveHalted,rounds,paidRounds:0};
  const {capacity,gross,wages} = getCavePayroll(state);
  const food = state.resources.food;
  const beforeLast = cavePayrollAfter(food,unitsToMicros(capacity),unitsToMicros(gross),unitsToMicros(wages),rounds-1);
  const {food:finalFood,paid} = cavePayrollAfter(food,unitsToMicros(capacity),unitsToMicros(gross),unitsToMicros(wages),rounds);
  const paidLast = paid > beforeLast.paid;
  next.qiV2!.lastPayroll = {wages,paid:paidLast};
  resourcesAfter.food = finalFood;
  gainedMicro.food = finalFood-food;
  lostMicro.food = food+unitsToMicros(gross*rounds-wages*paid)-finalFood;
  for (const id of CAVE_V2_IDS) {
    if (id === 'farm') continue;
    const key = cave.facilities[id].resource as CaveWarehouse;
    const produced = unitsToMicros(cave.output*state.caveServants[id]*paid);
    const credited = Math.min(produced,caveV2Capacity(state,key)-state.resources[key]);
    resourcesAfter[key] += credited;
    gainedMicro[key] = credited;
    if (produced > credited) lostMicro[key] = produced-credited;
  }
  return {resourcesAfter,gainedMicro,lostMicro,halted:!paidLast,rounds,paidRounds:paid};
}

type WarehouseEta =
  | {status:'waiting';milliseconds:number|string}
  | {status:'full'|'unstaffed'|'payroll_over_capacity'|'no_growth'|'no_food'};

export function getCaveV2Forecast(state: PlayerState, id: CaveFacilityId) {
  const facility = cave.facilities[id];
  const key = facility.resource as CaveWarehouse;
  const capacity = caveV2Capacity(state,key);
  const held = state.resources[key];
  const workers = state.caveServants[id];
  const {capacity:foodCap,gross,wages} = getCavePayroll(state);
  const food = state.resources.food;
  const output = cave.output * workers;
  const wait = (rounds: number | bigint): WarehouseEta => {
    const elapsed = BigInt(rounds) * BigInt(cave.roundMs) - BigInt(state.qiV2!.cavePhaseMs);
    return {status:'waiting',milliseconds:elapsed <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(elapsed) : elapsed.toString()};
  };
  let eta: WarehouseEta;
  if (held >= capacity) eta = {status:'full'};
  else if (workers === 0) eta = {status:'unstaffed'};
  else if (id === 'farm') {
    const net = gross - (wages > foodCap ? 0 : wages);
    eta = net > 0 ? wait(Math.ceil((capacity-held)/unitsToMicros(net))) : {status:'no_growth'};
  } else if (wages > foodCap) eta = {status:'payroll_over_capacity'};
  else {
    const paid = Math.ceil((capacity-held)/unitsToMicros(output));
    const needed = BigInt(paid) * BigInt(unitsToMicros(wages)) - BigInt(food);
    if (gross >= wages || needed <= 0n) eta = wait(paid);
    else if (gross === 0) eta = {status:'no_food'};
    else {
      const production = BigInt(unitsToMicros(gross));
      const elapsed = (needed + production - 1n) / production;
      eta = wait(elapsed > BigInt(paid) ? elapsed : paid);
    }
  }
  return {id,key,capacity,held,workers,staffCap:caveV2StaffCap(state,id),output,wages:workers*facility.wage,eta};
}
