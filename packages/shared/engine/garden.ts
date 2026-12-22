import type { PlayerState } from '../types/player';
import {soulWork,soulTimeRemaining} from './soulEffects';
import type { Garden, GardenAction, Plot } from '../types/garden';
import { puppetUnits } from '../types/puppet';
import {
  GARDEN,
  HOUR,
  blends,
  baths,
  trees,
  treeAgeMs,
  treeMax,
  treeLevel,
  cropTime,
  immortalHerbs,
  firstTrees,
  saleTrees,
  type Tree,
  type Herb,
  type Bath,
  type GardenCost,
  type GardenGood,
} from '../config/garden';
import { unitsToMicros } from './precision';
import { addItem } from './inventory';

export function gardenRank(p: PlayerState) {
  return GARDEN.stages.findIndex((r) => r === p.realm.realmId);
}
export function gardenKeeper(p: PlayerState) {
  return puppetUnits(p.estate?.puppet).findIndex((u) => u.grade > 0 && u.duty.kind === 'garden') + 1;
}
const emptyPlot = (): Plot => ({ crop: null, elapsed: 0, fed: false, repeat: false, fertilize: false });
export function getGarden(p: PlayerState): Garden {
  const e = p.estate;
  if (e?.garden) return e.garden;
  const first = emptyPlot();
  if (e?.growing) {
    first.crop = e.growing;
    first.elapsed = e.elapsed;
  }
  return {
    plots: [first, ...Array(14).fill(null)],
    stock: e?.dew ? { [e.dew]: 1 } : {},
    baths: [{}, {}, {}, {}],
    trees: {},
    active: null,
    cooldown: 0,
    chosen: false,
    incense: null,
    tea: 0,
    auto: false,
    life: 0,
    mifaCarry: 0,
    craftCarry: 0,
  };
}
function ensureGarden(p: PlayerState) {
  const e = p.estate!;
  e.garden = getGarden(p);
  e.growing = null;
  e.dew = null;
  e.elapsed = 0;
  return e.garden;
}
export function gardenRewardTree(next: PlayerState, id: Tree) {
  if (next.estate?.rank !== 2) return false;
  const g = ensureGarden(next);
  if (g.trees[id]) return false;
  g.trees[id] = { age: 0, fruitMs: 0 };
  return true;
}
export function gardenSeedKnown(p: PlayerState, id: Herb) {
  if (p.estate?.rank !== 2) return false;
  if (id === 'ginseng') return !!p.travel?.recent.length;
  if (id === 'ancient') return !!p.mapProgress.realms.zixiaodi?.bossDefeated;
  return !immortalHerbs.includes(id) || gardenRank(p) >= 1;
}
export function gardenPlotCost(slot: number) {
  const immortal = slot >= 12;
  const rank = (immortal ? GARDEN.immortal : GARDEN.normal).findIndex(
    (n) => n > (immortal ? slot - 12 : slot),
  );
  const tier = immortal ? rank : Math.max(0, rank - 1);
  return {
    rank,
    tier,
    immortal,
    stones: GARDEN.openStones[rank] * (immortal ? 2 : 1),
    amount: GARDEN.openMaterials[rank],
  };
}
export function gardenBathCost(id: Bath, rank: number): GardenCost {
  const cost: GardenCost = { ...baths[id].cost };
  if (id === 'arcane' && rank > 0) {
    delete cost.sage;
    cost.lotus = 1;
  }
  if (id === 'mind' && rank > 0) {
    delete cost.sunflower;
    cost.lotus = 1;
  }
  return cost;
}
export function gardenCanPay(g: Garden, cost: GardenCost, count = 1) {
  return Object.entries(cost).every(([id, n]) => (g.stock[id] ?? 0) >= n * count);
}
function pay(g: Garden, cost: GardenCost, count = 1) {
  if (!gardenCanPay(g, cost, count)) return false;
  for (const [id, n] of Object.entries(cost)) g.stock[id] -= n * count;
  return true;
}
function give(g: Garden, id: GardenGood, n = 1) {
  const total = (g.stock[id] ?? 0) + n;
  if (!Number.isSafeInteger(total)) return false;
  g.stock[id] = total;
  return true;
}
export function gardenHarvestCount(p: PlayerState) {
  return getGarden(p).plots.filter((t) => t?.crop && t.elapsed === cropTime(t.crop)).length;
}
function applyFeed(p: PlayerState, t: Plot) {
  const herbs = p.estate?.puppet?.stock[3];
  if (!t.crop || !herbs || !herbs[0] || t.fed || t.elapsed >= cropTime(t.crop)) return false;
  herbs[0]--;
  t.fed = true;
  t.elapsed = Math.min(cropTime(t.crop), t.elapsed + (cropTime(t.crop) * GARDEN.fertilizer) / 100);
  return true;
}
function harvest(g: Garden, t: Plot, repeat: boolean) {
  if (!t.crop || t.elapsed < cropTime(t.crop) || !give(g, t.crop)) return false;
  if (!repeat) t.crop = null;
  t.elapsed = 0;
  t.fed = false;
  return true;
}
// The caller always owns a transaction clone. No client-provided prices or timers.
export function runGarden(next: PlayerState, a: GardenAction): PlayerState | string {
  const e = next.estate,
    rank = gardenRank(next);
  if (!e || e.rank !== 2 || rank < 0) return 'garden_locked';
  const g = ensureGarden(next),
    stock = e.puppet?.stock;
  const missing = 'garden_materials',
    changed = 'garden_changed';
  switch (a.op) {
    case 'open': {
      const c = gardenPlotCost(a.slot);
      if (rank < c.rank || g.plots[a.slot]) return changed;
      if (
        !stock ||
        stock[1][c.tier] < c.amount ||
        stock[3][c.tier] < c.amount ||
        next.resources.spiritStone < unitsToMicros(c.stones)
      )
        return missing;
      next.resources.spiritStone -= unitsToMicros(c.stones);
      stock[1][c.tier] -= c.amount;
      stock[3][c.tier] -= c.amount;
      g.plots[a.slot] = emptyPlot();
      break;
    }
    case 'plant': {
      const t = g.plots[a.slot];
      if (
        !t ||
        t.crop ||
        !gardenSeedKnown(next, a.crop) ||
        immortalHerbs.includes(a.crop) !== a.slot >= 12
      )
        return changed;
      t.crop = a.crop;
      t.fed = false;
      t.elapsed = !e.planted && (a.crop === 'lingzhi' || a.crop === 'sunflower') ? cropTime(a.crop) : 0;
      e.planted = true;
      if (t.repeat && t.fertilize && gardenKeeper(next)) applyFeed(next, t);
      break;
    }
    case 'harvest': {
      let harvested = 0;
      for (const [i, t] of g.plots.entries())
        if (t && (a.slot === undefined || a.slot === i) && harvest(g, t, false)) harvested++;
      if (!harvested) return 'estate_unripe';
      break;
    }
    case 'manage': {
      const t = g.plots[a.slot];
      if (!t || (a.fertilize && !a.repeat) || (a.repeat && !gardenKeeper(next))) return changed;
      t.repeat = a.repeat;
      t.fertilize = a.fertilize;
      if (t.fertilize) applyFeed(next, t);
      break;
    }
    case 'fertilize': {
      const t = g.plots[a.slot];
      if (!t || !applyFeed(next, t)) return missing;
      break;
    }
    case 'bath': {
      const row = g.baths[a.rank],
        used = row[a.id] ?? 0;
      if (rank < a.rank || used >= GARDEN.bathCaps[a.rank]) return 'garden_limit';
      if (a.substitute) {
        if (!pay(g, { nine: 1 })) return missing;
      } else {
        if (!pay(g, gardenBathCost(a.id, a.rank))) return missing;
        if (a.id === 'gold') {
          if (!stock?.[2][0]) return missing;
          stock[2][0]--;
        }
      }
      row[a.id] = used + 1;
      break;
    }
    case 'make': {
      if (!pay(g, blends[a.id].cost, a.count) || !give(g, a.id, a.count)) return missing;
      break;
    }
    case 'use': {
      if (a.id === 'tea') {
        if (g.tea || a.replace) return changed;
        g.tea = blends.tea.hours * HOUR;
      } else {
        if (a.replace !== g.incense?.id || g.incense?.id === a.id) return changed;
        g.incense = { id: a.id, left: blends[a.id].hours * HOUR };
        g.auto = false;
      }
      if (!pay(g, { [a.id]: 1 })) return missing;
      break;
    }
    case 'auto':
      if (!g.incense || !g.incense.left) return changed;
      g.auto = a.enabled;
      break;
    case 'fruit':
      if (!pay(g, { [a.id]: 1 })) return missing;
      if (a.id === 'lifeFruit') {
        if (g.life >= GARDEN.lifeLimit) return 'garden_limit';
        g.life++;
        next.lifespan.bonusYears += GARDEN.fruitLife;
      } else if (a.id === 'dragonFruit') {
        const pet = next.pets?.owned.find((p) => p.petId === next.pets?.activePetId);
        if (!pet?.v3) return 'garden_pet';
        const result = addItem(next, 'pet_blood_' + pet.speciesId + '_wisp', GARDEN.bloodWisps);
        return result.ok ? result.nextState : (result.reason ?? 'inventory_full');
      } else if (!give(g, a.id === 'qiFruit' ? 'gather' : 'craft', GARDEN.fruitIncense)) return changed;
      break;
    case 'tree': {
      if (!g.trees[a.id]) {
        if (g.chosen || !firstTrees.includes(a.id)) return 'garden_seed';
        g.chosen = true;
        gardenRewardTree(next, a.id);
      }
      if (g.active === a.id || g.cooldown) return changed;
      g.active = a.id;
      g.cooldown = GARDEN.switchHours * HOUR;
      break;
    }
    case 'seed': {
      if (
        a.day !== next.sect.dayIndex ||
        a.day !== e.auction?.day ||
        !saleTrees.includes(a.id) ||
        g.trees[a.id]
      )
        return 'garden_seed';
      const price = unitsToMicros(GARDEN.seedPrice);
      if (next.resources.spiritStone < price) return 'insufficient_spirit_stone';
      next.resources.spiritStone -= price;
      gardenRewardTree(next, a.id);
      break;
    }
    case 'feed': {
      const t = g.trees[a.id];
      if (!t || t.age >= treeMax) return 'garden_limit';
      if (!stock?.[3][a.tier]) return missing;
      stock[3][a.tier]--;
      t.age = Math.min(treeMax, t.age + treeAgeMs(GARDEN.feedYears[a.tier]));
      break;
    }
    case 'pick': {
      const t = g.trees[a.id],
        tree = trees[a.id];
      if (!t || t.fruitMs < tree.hours * HOUR || !give(g, tree.fruit)) return 'estate_unripe';
      t.fruitMs = 0;
      break;
    }
  }
  return next;
}
export function gardenBoundary(p: PlayerState) {
  const g = p.estate?.garden;
  if (!g) return Infinity;
  const t = g.active && g.trees[g.active];
  const until =
    t && t.age < treeMax
      ? treeAgeMs(GARDEN.growthYears[treeLevel((t.age * GARDEN.yearsPerHour) / HOUR) + 1]) - t.age
      : Infinity;
  return Math.min(g.tea || Infinity, g.incense?.left || Infinity, until);
}
// The caller splits eligible intervals at incense, tea and tree-level boundaries.
export function advanceGarden(p: PlayerState, ms: number, elapsedMs: number) {
  const g = p.estate?.garden;
  if (!g) return;
  g.cooldown = Math.max(0, g.cooldown - elapsedMs);
  if (ms <= 0) return;
  g.tea = Math.max(0, g.tea - ms);
  const scent = g.incense;
  if (scent?.left) {
    scent.left -= ms;
    if (scent.left === 0) {
      if (g.auto && pay(g, { [scent.id]: 1 })) scent.left = blends[scent.id].hours * HOUR;
      else {
        g.incense = null;
        g.auto = false;
      }
    }
  }
  if (g.active) {
    const t = g.trees[g.active];
    t.age = Math.min(treeMax, t.age + ms);
    t.fruitMs = Math.min(trees[g.active].hours * HOUR, t.fruitMs + soulWork(p,ms,"fruit"));
  }
  const keeper = gardenKeeper(p);
  // Resolve simultaneous harvests in plot order. Each application is charged once.
  let remaining = ms;
  while (remaining > 0) {
    let step = remaining;
    for (const [slot,t] of g.plots.entries()) {
      if (t?.crop && t.repeat && keeper) {
        const work = cropTime(t.crop) - t.elapsed;
        step = Math.min(step, slot<12?soulTimeRemaining(p,work,'plot'):work);
      }
    }
    const plotStep = soulWork(p,step,'plot');
    for (const [slot,t] of g.plots.entries()) {
      if (t?.crop) {
        t.elapsed = Math.min(cropTime(t.crop), t.elapsed + (slot<12?plotStep:step));
        if (keeper && t.repeat && t.elapsed === cropTime(t.crop)) {
          if (!harvest(g, t, true)) t.repeat = false;
          else if (t.fertilize) applyFeed(p, t);
        }
      }
    }
    remaining -= step;
  }
}
