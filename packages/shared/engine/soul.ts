import { SOUL_BOOK as book, SOUL_RULES as rules } from '../config/soul';
import type { SoulAction, SoulTrip, SoulState } from '../types/soul';
import type { PlayerState } from '../types/player';
import type { BattleSeed } from '../types/combat';
import { keyedUniform } from './prng';
import { grantRenown } from './renown';
import { soulBonus, soulSlots, soulUnlocked } from './soulEffects';

export function freshSoul(): SoulState {
  return {
    policy: 'all',
    visits: 0,
    slots: [null, null, null],
    trip: null,
    report: [],
    carry: [0, 0, 0, 0],
    plan: { wish: 0, food: false, steps: 6, petId: null },
    archives: book.volumes.map(() => ({
      visits: 0,
      ink: 0,
      choice: null,
      alternate: false,
      dates: [null, null, null, null, null],
    })),
  };
}
export const soulVisitDuration = (t: SoulTrip) => (t.kind === 'intro' ? rules.introMs : rules.visitMs);
export const soulRemaining = (t: SoulTrip) => (t.steps - t.done) * soulVisitDuration(t) - t.elapsed;
export const soulOpen = (s: SoulState, i: number) =>
  s.visits - (s.trip?.done ?? 0) >= rules.unlockVisits[Math.floor(i / 2)];
export const soulFinished = (s: SoulState, i: number) => s.archives[i].dates[4] !== null;
export const soulIntro = (s: SoulState) => s.archives[0].dates[0] === null;
export function soulBoundary(p: PlayerState) {
  const t = p.estate?.soul?.trip;
  return t ? soulVisitDuration(t) - t.elapsed : Infinity;
}
function offer(s: SoulState, t: SoulTrip): number[] {
  // Routes open only on return. Earlier stops on the same journey are already in the bag.
  return s.archives.flatMap((v, i) =>
    soulOpen(s, i) && !soulFinished(s, i) && !t.bag.includes(i * 5 + 4) ? [i] : [],
  );
}
function alternative(s: SoulState, i: number) {
  const a = s.archives[i];
  return (soulFinished(s, i) || s.trip?.bag.includes(i * 5 + 4)) && a.choice !== null && !a.alternate;
}
function addEnding(s: SoulState, t: SoulTrip, i: number) {
  const a = s.archives[i];
  a.alternate = true;
  t.log.push('留影 · ' + book.volumes[i].ending[1 - a.choice!].split('｜')[0]);
}
function refund(p: PlayerState, n: number) {
  if (n && p.estate?.puppet) p.estate.puppet.stock[0][0] += n;
}
// The server supplies its per-save clock key. Never put the key or future rolls in a snapshot.
function visit(p: PlayerState, s: SoulState, t: SoulTrip, seed: BattleSeed) {
  const choices = offer(s, t);
  if (!choices.length) {
    const i = s.archives.findIndex((_, j) => alternative(s, j));
    if (i >= 0) addEnding(s, t, i);
    else t.log.push('归途小记 · 落日照长亭，山中炊烟起。');
    if (t.food) refund(p, 1);
    return;
  }
  const random = (j: number) =>
    keyedUniform((seed.keyLow ^ 0x534f554c) >>> 0, seed.keyHigh, s.visits * 3 + j);
  if (t.target === null || (!choices.includes(t.target) && !choices.includes(t.target ^ 1)))
    t.target = t.wish === null ? choices[Math.floor(random(0) * choices.length)] : choices[0];
  const main = t.target,
    other = main ^ 1;
  const i = !choices.includes(main)
    ? other
    : !choices.includes(other) || random(1) < (t.wish === null ? 0.5 : rules.wish)
      ? main
      : other;
  const a = s.archives[i],
    v = book.volumes[i];
  const has = (j: number) => a.dates[j] !== null || t.bag.includes(i * 5 + j);
  a.visits++;
  s.visits++;
  if ([0, 1, 2, 3].every(has)) {
    if (a.visits < rules.finalVisit) {
      t.log.push('渡口留影 · 水边的铃又响了一回。');
      return;
    }
    t.bag.push(i * 5 + 4);
    a.ink = 0;
    t.log.push(v.site + ' · 故人赠「' + v.items[4].name + '」');
    return;
  }
  let j: number;
  if (a.ink === rules.ink) {
    j = [3, 2, 1, 0].find((rank) => !has(rank))!;
    a.ink = 0;
  } else {
    const weights = rules.weights[Number(t.food)];
    let r = random(2) * 100;
    j = weights.findIndex((w) => (r -= w) < 0);
    if (has(j)) {
      a.ink++;
      t.log.push(v.site + ' · 墨痕 ' + a.ink + ' / ' + rules.ink);
      return;
    }
  }
  t.bag.push(i * 5 + j);
  t.log.push(v.site + ' · ' + v.items[j].name);
}
function home(p: PlayerState, s: SoulState, t: SoulTrip) {
  const before = soulBonus(p, 'renown');
  for (const id of t.bag) s.archives[Math.floor(id / 5)].dates[id % 5] = p.age;
  const granted = soulBonus(p, 'renown') - before;
  if (granted && !grantRenown(p, granted)) throw Error('Soul renown overflow');
  s.report = [...t.log, ...(granted ? ['川国声望 +' + granted] : [])];
  s.trip = null;
}
// Called at each visit boundary, after settlement of the time before it.
export function advanceSoul(
  p: PlayerState,
  elapsedMs: number,
  seed: BattleSeed = { keyLow: 43, keyHigh: 87 },
) {
  const s = p.estate?.soul;
  if (!s) return;
  for (const slot of s.slots) if (slot) slot.lock = Math.max(0, slot.lock - elapsedMs);
  const t = s.trip;
  if (!t) return;
  t.elapsed += elapsedMs;
  const duration = soulVisitDuration(t);
  while (t.elapsed >= duration) {
    t.elapsed -= duration;
    if (t.kind === 'intro') {
      t.bag.push(0);
      t.log.push('初次下山 · 缺口青瓷碗');
    } else if (t.kind === 'revisit') addEnding(s, t, t.target!);
    else visit(p, s, t, seed);
    t.done++;
    if (t.done === t.steps) {
      home(p, s, t);
      return;
    }
  }
}
export function runSoul(p: PlayerState, a: SoulAction) {
  if (!soulUnlocked(p) || !p.estate) return 'soul_locked';
  const s = (p.estate.soul ??= freshSoul());
  if (a.op === 'protect') {
    s.policy = a.policy;
    return;
  }
  if (a.op === 'reply') {
    const row = s.archives[a.volume];
    if (row.choice !== null || row.visits < rules.letterVisit) return 'soul_letter';
    row.choice = a.choice;
    return;
  }
  if (a.op === 'place') {
    if (
      a.slot >= soulSlots(s) ||
      !soulFinished(s, a.volume) ||
      s.slots[a.slot]?.lock ||
      s.slots.some((slot) => slot?.volume === a.volume)
    )
      return 'soul_display';
    s.slots[a.slot] = { volume: a.volume, lock: rules.lockMs };
    return;
  }
  if (a.op === 'recall') {
    const t = s.trip;
    if (!t || t.kind !== 'journey') return 'soul_away';
    const grains = t.food ? t.steps - t.done - Number(t.elapsed > 0) : 0;
    refund(p, grains);
    t.log.push('提前归来 · ' + t.done + ' 访' + (grains ? '，退还百年灵谷 ×' + grains : ''));
    home(p, s, t);
    return;
  }
  if (s.trip || soulIntro(s) !== (a.op === 'intro')) return 'soul_away';
  const t: SoulTrip = {
    kind: a.op === 'start' ? 'journey' : a.op,
    pet: null,
    elapsed: 0,
    log: [],
    bag: [],
    food: false,
    wish: null,
    target: null,
    steps: 1,
    done: 0,
  };
  if (a.op === 'start') {
    if ((a.wish !== null && (!soulOpen(s, a.wish) || soulFinished(s, a.wish))) || !offer(s, t).length)
      return 'soul_route';
    if (a.petId !== null) {
      const pet = p.pets?.owned.find((v) => v.petId === a.petId);
      if (!pet) return 'soul_pet';
      t.pet = { speciesId: pet.speciesId, bloodStage: pet.bloodStage };
    }
    if (a.food) {
      const stock = p.estate.puppet?.stock[0];
      if (!stock || stock[0] < a.steps) return 'soul_grain';
      stock[0] -= a.steps;
    }
    s.plan = { wish: a.wish, steps: a.steps, food: a.food, petId: a.petId };
    t.wish = t.target = a.wish;
    t.steps = a.steps;
    t.food = a.food;
  } else if (a.op === 'revisit') {
    if (!alternative(s, a.volume)) return 'soul_revisit';
    t.target = a.volume;
  }
  s.trip = t;
}
