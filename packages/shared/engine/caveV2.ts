import { soulDiscount,soulBonus } from './soulEffects';
import { artifactCaveBp } from './artifactLife';
import type { CaveFacilityId, PlayerState } from '../types/player';
import { clonePlayerState } from './state';
import { systemCaveOutputPct } from './systemEffects';
import { RESOURCE_MICROS_PER_UNIT as MICRO, unitsToMicros } from './precision';
import { caveV2Capacity, getCaveServantTotal } from './qiV2';
import { CAVE_V2_IDS, CAVE_STORAGE, caveV2Levels, CAVE_V2_RECRUIT_CAP, QI_V2, caveV2LevelCap, caveV2StaffCap, caveV2Output, caveV2Wage, type CaveWarehouse } from './qiV2Config';

const cave = QI_V2.cave;
const people = (state: PlayerState) => CAVE_V2_IDS.reduce((n,id) => n + state.caveServants[id],0);

function caveGrossMicro(state: PlayerState, id: CaveFacilityId, bonus = artifactCaveBp(state,id)+(id==='vein'?0:soulBonus(state,id)*100)) {
  const base = unitsToMicros(caveV2Output(state,id) * state.caveServants[id]);
  return Math.floor(base * (100 + systemCaveOutputPct(state,id)) / 100) + Math.round(base * bonus / 10000);
}

export function getCavePayroll(state: PlayerState) {
  const gross = caveGrossMicro(state, 'farm') / MICRO;
  const wages = CAVE_V2_IDS.reduce((sum,id) => sum + state.caveServants[id] * caveV2Wage(state,id),0);
  const capacity = caveV2Capacity(state,'food') / MICRO;
  const food = Math.floor(state.resources.food / MICRO);
  return {gross,wages,capacity,food,canPay:Math.min(Math.max(capacity,food),food+gross)>=wages};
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
  const levels = caveV2Levels(state);
  const table = levels[level - 1][id];
  const cost = soulDiscount(table.upgrade,soulBonus(state,'building'));
  const upgrade = level < caveV2LevelCap(state,id) ? {level:level+1,cost:{wood:cost}} : undefined;
  const capacity = caveV2Capacity(state,'wood');
  const required = unitsToMicros(cost);
  const capacityBlocked = !!upgrade && capacity < required;
  const held = state.resources.wood;
  const staffCap = caveV2StaffCap(state, id);
  const nextStaffCap = upgrade ? caveV2StaffCap({...state,caveFacilityLevels:{...state.caveFacilityLevels,[id]:level+1}},id) : staffCap;
  const nextCapacity = upgrade ? levels[level][id].capacity : null;
  const staged = id !== 'farm' && state.qiV2?.warehouseRulesVersion === 1;
  const nextStageLevel = (Math.floor((level - 1) / CAVE_STORAGE.stageSize) + 1) * CAVE_STORAGE.stageSize + 1;
  const nextStage = staged && nextStageLevel <= CAVE_STORAGE.maxLevel
    ? {level:nextStageLevel,capacity:levels[nextStageLevel - 1][id].capacity} : null;
  const doublesCapacity = staged && !!upgrade && (upgrade.level - 1) % CAVE_STORAGE.stageSize === 0;
  return { level, upgrade, capacity:table.capacity, nextCapacity, nextStage, doublesCapacity, staffCap, nextStaffCap, affordable: !!upgrade && !capacityBlocked && held >= required, capacityBlocked,
    materials: upgrade ? [{material:'wood' as const,held,required,capacity,shortage:Math.max(0,required-held),
      capacityShortage:Math.max(0,required-capacity),minimumLevel:levels.findIndex(row=>row.forest.capacity>=cost)+1}] : [],
    outputMicroPerSecond: unitsToMicros(caveV2Output(state,id) * state.caveServants[id]) / 10,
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
  // Carry only artifact work (micro-units × milliseconds) over an equipment change.
  // The first round can involve two builds. All following complete rounds are identical.
  const carry = state.qiV2!.artifactCaveWork ?? CAVE_V2_IDS.map(() => 0);
  const period = cave.roundMs;
  const tail = eligibleMs === elapsedMs ? next.qiV2!.cavePhaseMs : 0;
  const firstMs = rounds ? period - phaseMs : Math.min(eligibleMs, tail);
  const lines = CAVE_V2_IDS.map((id,i) => {
    const key = cave.facilities[id].resource as CaveWarehouse;
    const base = caveGrossMicro(state,id,0);
    const gross = caveGrossMicro(state,id);
    const work = carry[i] + (gross-base) * firstMs;
    const partial = rounds ? work % period + (gross-base) * tail : eligibleMs === elapsedMs ? work : 0;
    return {id,key,gross,first:base + Math.floor(work/period),partial};
  });
  const saveCarry = () => {
    if (lines.some(line => line.partial)) next.qiV2!.artifactCaveWork = lines.map(line=>line.partial);
    else delete next.qiV2!.artifactCaveWork;
  };
  if (!rounds) {
    saveCarry();
    return {resourcesAfter,gainedMicro,lostMicro,halted:state.caveHalted,rounds,paidRounds:0};
  }
  const {capacity,wages} = getCavePayroll(state);
  const farm = lines.find(line=>line.id==='farm')!;
  const food = state.resources.food;
  const foodCeiling = Math.max(unitsToMicros(capacity),food);
  const first = cavePayrollAfter(food,foodCeiling,farm.first,unitsToMicros(wages),1);
  const payroll = (count:number) => cavePayrollAfter(first.food,foodCeiling,farm.gross,unitsToMicros(wages),count);
  const rest = payroll(rounds-1);
  const paid = first.paid + rest.paid;
  const paidLast = rounds === 1 ? first.paid > 0 : rest.paid > payroll(rounds-2).paid;
  next.qiV2!.lastPayroll = {wages,paid:paidLast};
  resourcesAfter.food = rest.food;
  gainedMicro.food = rest.food-food;
  lostMicro.food = food+farm.first+farm.gross*(rounds-1)-unitsToMicros(wages)*paid-rest.food;
  if (rest.food >= foodCeiling) farm.partial -= farm.partial % period;
  for (const line of lines) {
    if (line.id === 'farm') continue;
    const {key} = line;
    const produced = line.first * first.paid + line.gross * rest.paid;
    const limit = caveV2Capacity(state,key);
    const credited = Math.max(0,Math.min(produced,limit-state.resources[key]));
    resourcesAfter[key] += credited;
    gainedMicro[key] = credited;
    if (!first.paid || resourcesAfter[key]>=limit) line.partial -= line.partial % period;
    if (produced > credited) lostMicro[key] = produced-credited;
  }
  saveCarry();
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
  const output = caveGrossMicro(state, id) / MICRO;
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
  const perWorker=caveV2Output(state,id),base=perWorker*workers;
  const systemPct=systemCaveOutputPct(state,id),artifactPct=artifactCaveBp(state,id)/100;
  // Preview the actual next settlement, including partial artifact work and payroll before overflow.
  const remaining=cave.roundMs-state.qiV2!.cavePhaseMs;
  const settlement=settleCaveV2(state,{...state,qiV2:{...state.qiV2!}},remaining,remaining);
  const net=settlement.gainedMicro[key]/MICRO;
  const received=net+(id==='farm'?wages*settlement.paidRounds:0);
  return {perWorker,base,systemPct,artifactPct,collectionPct:id==='vein'?0:soulBonus(state,id),received,net,paid:!!settlement.paidRounds,overflow:(settlement.lostMicro[key]??0)/MICRO,id,key,capacity,held,workers,staffCap:caveV2StaffCap(state,id),output,wages:workers*caveV2Wage(state,id),eta};
}
