import { validateDisplayName } from './playerProfile';
import {itemRegistration} from './itemRegistry';
import type { PlayerState } from '../types/player';
import {
  puppetUnits,
  type PuppetState,
  type PuppetAction,
  type PuppetDuty,
  type PuppetUnit,
} from '../types/puppet';
import { puppetCapacity, puppetPartTarget, puppetRules as rules } from '../config/puppet';
import { unitsToMicros as micro, resourceUnits } from './precision';
import { caveV2LevelCap, QI_V2 } from './qiV2Config';
import { getCaveV2Upgrade, settleCaveV2 } from './caveV2';
import { CAVE_FACILITIES, upgradeCaveFacility } from './cave';
import {
  SPIRIT_ELEMENTS, orderedPuppetRoots,
  getSpiritArrayUpgradePlan,
  upgradeSpiritArray,
  getSpiritRootUpgradePlan,
  upgradeSpiritRoot,
} from './spiritRoot';

export function getPuppet(p: PlayerState): PuppetState {
  const s = p.estate?.puppet;
  if (s && 'units' in s) return s;
  if (s) return { stock: s.stock, carry: s.carry, drawing: s.drawing, units: puppetUnits(s) };
  return {
    stock: rules.resources.map(() => rules.ages.map(() => 0)),
    carry: rules.resources.map(() => 0),
    drawing: 'missing',
    units: [],
  };
}

// A building stops occupying its slot as soon as it reaches its own target.
export function puppetConflict(p: PlayerState, slot: number, duty: PuppetDuty) {
  return (
    puppetUnits(p.estate?.puppet).findIndex(({ duty: other }, i) => {
      if (slot === i + 1 || duty.kind !== other.kind) return false;
      if (duty.kind === 'build' && other.kind === 'build')
        return other.targets.some(
          (t) => p.caveFacilityLevels[t.id] < t.target && duty.targets.some((x) => x.id === t.id),
        );
      if (duty.kind === 'root' && other.kind === 'root') return duty.element === 'all' || other.element === 'all' || duty.element === other.element;
      return duty.kind === 'array' || duty.kind === 'refine'||duty.kind==='garden';
    }) + 1
  );
}
export function refinedItem(i: number, tier: number) {
  const r = rules.resources[i];
  return {
    name: rules.ages[tier] + r.product,
    ...itemRegistration('vault_' + r.id + '_' + tier),
    description: r.description[tier],
  };
}
export function purificationPlan(p: PlayerState, i: number, tier: number) {
  const r = rules.resources[i],
    row = getPuppet(p).stock[i];
  const amount = tier ? row[tier - 1] : Math.floor(resourceUnits(p.resources[r.id]));
  const cost = tier ? rules.ratio : r.base;
  return {
    source: tier ? refinedItem(i, tier - 1).name : r.name,
    amount,
    cost,
    maximum: Math.floor(amount / cost),
    owned: row[tier],
    ...refinedItem(i, tier),
  };
}
export function partCost(s: PuppetUnit, part: number, levels = 1) {
  const from = s.parts[part],
    goal = puppetPartTarget(s.grade);
  if (from === undefined || !Number.isSafeInteger(levels) || levels < 1 || from + levels > goal.level) return null;
  const units = (levels * (2 * from + levels + 1)) / 2;
  return { tier: goal.material, cost: rules.resources.map((r) => units * r.weight) };
}
export function puppetBreakthroughCost(u: PuppetUnit) {
  const goal = rules.grades[u.grade];
  if (!goal || goal.breakthrough === null || !u.parts.every(level => level >= goal.level)) return null;
  return {tier: goal.breakthrough, cost: rules.resources.map(r => rules.breakthroughUnits * r.weight)};
}
function payMaterials(stock: number[][], bill: {tier: number; cost: number[]}) {
  if (bill.cost.some((n, i) => stock[i][bill.tier] < n)) return false;
  bill.cost.forEach((n, i) => (stock[i][bill.tier] -= n));
  return true;
}
export function fusionCandidates(p: PlayerState) {
  return (
    p.pets?.owned.filter((pet) => pet.bloodStage === 1 && !pet.locked && pet.petId !== p.pets!.activePetId) ??
    []
  );
}

// Called with a private copy from executeEstate. Never trust a client price, grade or balance.
export function runPuppet(next: PlayerState, a: PuppetAction): PlayerState | string {
  const s = (next.estate!.puppet = getPuppet(next));
  if (a.op === 'refine') {
    const { resource: i, tier, quantity } = a,
      plan = purificationPlan(next, i, tier),
      row = s.stock[i];
    if (quantity > plan.maximum || !Number.isSafeInteger(row[tier] + quantity))
      return 'insufficient_materials';
    if (tier) row[tier - 1] -= quantity * plan.cost;
    else next.resources[rules.resources[i].id] -= micro(quantity * plan.cost);
    row[tier] += quantity;
    return next;
  }
  const limit = puppetCapacity(next.realm.realmId);
  if (!limit) return 'puppet_locked';
  if (a.slot > limit) return 'puppet_limit';
  if (a.op === 'cast') {
    if (s.drawing !== 'learned') return 'puppet_drawing';
    if (a.slot !== s.units.length + 1) return 'puppet_limit';
    if (s.stock.some((row) => row[0] < rules.mold.each)) return 'insufficient_materials';
    for (const row of s.stock) row[0] -= rules.mold.each;
    s.units.push({ parts: rules.parts.map(() => 0), grade: 0, duty: { kind: 'idle' } });
    return next;
  }
  const u = s.units[a.slot - 1];
  if (!u) return 'puppet_limit';
  const ready = u.parts.every(level => level >= rules.grades[0].level);
  switch (a.op) {
    case 'rename': {
      if (!u.grade) return 'puppet_locked';
      const check = validateDisplayName(a.name);
      if (!check.ok) return check.reason.replace('道号','名字');
      if (check.value === (u.name ?? rules.seats[a.slot-1].name)) return '名字未改变';
      if (next.resources.spiritStone < micro(rules.renameCost)) return '灵石不足';
      next.resources.spiritStone -= micro(rules.renameCost);
      u.name = check.value;
      return next;
    }
    case 'upgrade': {
      const bill = partCost(u, a.part, a.levels);
      if (!bill) return 'puppet_limit';
      if (!payMaterials(s.stock, bill)) return 'insufficient_materials';
      u.parts[a.part] += a.levels;
      break;
    }
    case 'activate':
      if (!ready || u.grade || !fusionCandidates(next).some((pet) => pet.petId === a.petId))
        return 'puppet_fusion';
      next.pets!.owned = next.pets!.owned.filter((pet) => pet.petId !== a.petId);
      next.pets!.actionSerial++;
      u.grade = 1;
      break;
    case 'advance': {
      const bill = puppetBreakthroughCost(u);
      if (!bill) return 'puppet_limit';
      if (!payMaterials(s.stock, bill)) return 'insufficient_materials';
      u.grade++;
      break;
    }
    case 'assign': {
      const d = a.duty;
      if (!u.grade) return 'puppet_inactive';
      if(d.kind==='garden'&&next.estate?.rank!==2)return 'estate_requirements';
      if (
        d.kind === 'build' &&
        d.targets.some(
          ({ id, target }) => target <= next.caveFacilityLevels[id] || target > caveV2LevelCap(next, id),
        )
      )
        return 'puppet_target';
      if (d.kind === 'root' && !next.qiV2?.rootTested) return 'puppet_target';
      if (puppetConflict(next, a.slot, d)) return 'puppet_occupied';
      u.duty = d;
      return puppetStep(next, 0).p;
    }
  }
  return next;
}

// Only otherwise lost production enters this ledger. Fractions survive stopping and restarting.
export function refineOverflow(next: PlayerState, lost: Partial<PlayerState['resources']>) {
  const s = next.estate?.puppet;
  if (!s || !puppetUnits(s).some((u) => u.duty.kind === 'refine')) return;
  rules.resources.forEach(({ id, base }, i) => {
    const spill = lost[id] ?? 0;
    if (spill <= 0) return;
    const total = s.carry[i] + spill,
      unit = micro(base),
      amount = Math.floor(total / unit);
    if (!Number.isSafeInteger(total) || !Number.isSafeInteger(s.stock[i][0] + amount)) return;
    s.stock[i][0] += amount;
    s.carry[i] = total % unit;
    delete lost[id];
  });
}

// Re-evaluate the shared purse and capacities after every upgrade. The first
// payable order wins ties by slot, then by wood cost within that builder.
function work(state: PlayerState) {
  let p = state;
  for (;;) {
    const waits: Partial<PlayerState['resources']>[] = [];
    const units = puppetUnits(p.estate?.puppet);
    let progress = false;
    for (const [index, { duty: d }] of units.entries()) {
      if (d.kind === 'build') {
        const pending = d.targets.filter((t) => p.caveFacilityLevels[t.id] < t.target);
        if (!pending.length) {
          const puppet = {
            ...getPuppet(p),
            units: units.map((u, i) => (i === index ? { ...u, duty: { kind: 'idle' as const } } : u)),
          };
          p = { ...p, estate: { ...p.estate!, puppet } };
        } else {
          const job = pending
            .map(({ id }) => ({ id, plan: getCaveV2Upgrade(p, id) }))
            .filter((o) => o.plan.upgrade && !o.plan.capacityBlocked)
            .sort((a, b) => a.plan.upgrade!.cost.wood - b.plan.upgrade!.cost.wood)[0];
          if (!job) continue;
          if (!job.plan.affordable) {
            waits.push({ wood: micro(job.plan.upgrade!.cost.wood) });
            continue;
          }
          const result = upgradeCaveFacility(p, job.id);
          if (!result.ok) continue;
          p = result.nextState;
        }
      } else if (d.kind === 'array') {
        const plan = getSpiritArrayUpgradePlan(p);
        if (plan.reason) {
          if (plan.reason === 'insufficient_materials' && !plan.spiritStoneShortage && plan.cost)
            waits.push({
              wood: micro(plan.cost.wood),
              iron: micro(plan.cost.iron),
              herb: micro(plan.cost.herb),
            });
          continue;
        }
        const result = upgradeSpiritArray(p);
        if (!result.ok) continue;
        p = result.nextState;
      } else if (d.kind === 'root') {
        const root = orderedPuppetRoots(p, d.element).find(id => getSpiritRootUpgradePlan(p,id).upgradeable);
        if (!root) continue;
        const result = upgradeSpiritRoot(p, root);
        if (!result.ok) continue;
        p = result.nextState;
      } else continue;
      progress = true;
      break;
    }
    if (!progress) return { p, waits };
  }
}
export function puppetStep(state: PlayerState, windowMs: number) {
  const { p, waits } = work(state);
  const phase = p.qiV2!.cavePhaseMs,
    period = QI_V2.cave.roundMs;
  let lo = 1,
    hi = Math.floor((windowMs + phase) / period);
  function payable(round: number) {
    const ms = round * period - phase;
    const probe = { ...p, qiV2: { ...p.qiV2! } };
    const { resourcesAfter: r } = settleCaveV2(p, probe, ms, ms);
    return waits.some((wait) => Object.entries(wait).every(([id, n]) => r[id as keyof typeof r] >= n));
  }
  if (!waits.length || hi < 1 || !payable(hi)) return { p, ms: Infinity };
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (payable(mid)) hi = mid;
    else lo = mid + 1;
  }
  return { p, ms: lo * period - phase };
}

// Summarize once across every internal payment boundary, including the last
// payment that can finish a building order exactly at the offline deadline.
export function puppetReport(before: PlayerState, after: PlayerState) {
  const units = puppetUnits(before.estate?.puppet);
  if (!units.length) return [];
  const gains: { name: string; gain: number }[] = [];
  if (units.some((u) => u.duty.kind === 'build'))
    for (const { id, name } of CAVE_FACILITIES)
      gains.push({ name, gain: after.caveFacilityLevels[id] - before.caveFacilityLevels[id] });
  if (units.some((u) => u.duty.kind === 'array'))
    gains.push({ name: '聚灵阵', gain: after.spiritArrayLevel - before.spiritArrayLevel });
  for (const { id, name } of SPIRIT_ELEMENTS) {
    if (units.some(({ duty }) => duty.kind === 'root' && (duty.element === 'all' || duty.element === id)))
      gains.push({ name, gain: after.spiritRoots.stages[id] - before.spiritRoots.stages[id] });
  }
  if (units.some((u) => u.duty.kind === 'refine'))
    rules.resources.forEach((_, i) =>
      gains.push({
        name: refinedItem(i, 0).name,
        gain: getPuppet(after).stock[i][0] - getPuppet(before).stock[i][0],
      }),
    );
  return gains;
}
