/** 灵溪垂钓：服务端定下鱼与时机，客户端只上报按下和松开的时刻，结果由固定步长重放得出。 */
import raw from '../config/fishing.json';
import type { PlayerState } from '../types/player';
import type { BattleSeed } from '../types/combat';
import { REALMS } from './config';
import { SECT_CONFIG } from './sectConfig';
import { deepFreeze } from './configValidate';
import { clonePlayerState } from './state';
import { getMapDayKey } from './stamina';
import { grantMapReward } from './mapRewards';
import { isValidRngKeyPart, keyedUniform } from './prng';
import { rejectAction, succeedAction } from './action';

export type FishRarity = 'common' | 'fine' | 'rare' | 'legend';
export type FishBand = 'dawn' | 'day' | 'dusk' | 'night';
export interface FishConfig {
  id: string; name: string; rarity: FishRarity; bands: FishBand[]; min: number; max: number; text: string;
}
export interface FishingSpot { id: string; name: string; text: string; scene: string; fish: FishConfig[] }
export const FISHING = deepFreeze(raw as Omit<typeof raw, 'spots'> & { spots: FishingSpot[] });

export type FishingCommand =
  | { type: 'cast'; spotId: string; serial: number; calm?: boolean }
  | { type: 'finish'; runId: number; taps: number[]; leave?: boolean };
export type FishingResult = 'landed' | 'early' | 'late' | 'snapped' | 'escaped' | 'left';
export interface FishingSession {
  runId: number; spotId: string; dayKey: number; paid: boolean; calm: boolean; castAtMs: number;
  fishId: string;
  /** 十分之一寸。 */
  size: number;
  biteMs: number;
  feints: number[];
  /** 挣扎的起止时刻，成对排列，从提竿那刻起算。 */
  pulls: number[];
}
export interface FishingReceipt {
  source: 'fishing'; runId: number; spotId: string; result: FishingResult; paid: boolean;
  fishId: string | null; size: number; stones: number; isNew: boolean; isRecord: boolean; streak: number;
}
export interface FishRecord { count: number; best: number; firstDay: number }
export interface FishingState {
  version: 1; serial: number; dayKey: number; used: number;
  pity: Record<string, number>; fish: Record<string, FishRecord>;
  landed: number; streak: number; topStreak: number;
  session: FishingSession | null; receipt: FishingReceipt | null;
}
export interface FishingScene {
  phase: 'waiting' | 'biting' | 'fighting' | 'done';
  elapsedMs: number; tension: number; held: boolean; pulling: boolean;
  /** 收线进度，0～1。 */
  progress: number;
  result: FishingResult | null;
}

export const emptyFishing = (): FishingState => ({
  version: 1, serial: 0, dayKey: 0, used: 0, pity: {}, fish: {},
  landed: 0, streak: 0, topStreak: 0, session: null, receipt: null,
});
export const fishingState = (p: PlayerState): FishingState => p.fishing ?? emptyFishing();
export const fishingSpot = (id: string) => FISHING.spots.find(s => s.id === id);
export const fishConfig = (id: string) => FISHING.spots.flatMap(s => s.fish).find(f => f.id === id);
const realmRank = (id: string) => REALMS.findIndex(r => r.id === id);
export const fishingUnlocked = (p: PlayerState) => realmRank(p.realm.realmId) >= realmRank(FISHING.requiredRealm);
export const fishingReward = (p: PlayerState) =>
  [...FISHING.rewards].reverse().find(r => realmRank(p.realm.realmId) >= realmRank(r.realmId)) ?? FISHING.rewards[0];
export const fishingDay = (nowMs: number) => getMapDayKey(Math.floor(nowMs / 1000));
export function fishingPaidLeft(p: PlayerState, nowMs: number) {
  const s = fishingState(p);
  return FISHING.dailyPaid - (s.dayKey === fishingDay(nowMs) ? s.used : 0);
}
export function fishingBand(nowMs: number): FishBand {
  const hour = Math.floor(((nowMs / 1000 + SECT_CONFIG.dayUtcOffsetSeconds) % 86400) / 3600);
  return FISHING.bands.find(b => b.from < b.to ? hour >= b.from && hour < b.to : hour >= b.from || hour < b.to)!.id as FishBand;
}
export const fishAt = (spot: FishingSpot, band: FishBand) => spot.fish.filter(f => f.bands.includes(band));

const T = FISHING.feel;
/** 对齐到模拟步长。 */
const snap = (ms: number) => Math.round(ms / T.stepMs) * T.stepMs;

function drawSession(p: PlayerState, spot: FishingSpot, serial: number, calm: boolean, paid: boolean,
  seed: BattleSeed, nowMs: number): FishingSession {
  const s = fishingState(p);
  let nonce = 0;
  const roll = () => keyedUniform(seed.keyLow, seed.keyHigh, nonce++);
  let pool = fishAt(spot, fishingBand(nowMs));
  if ((s.pity[spot.id] ?? 0) >= FISHING.pityLandings) {
    const missing = pool.filter(f => !s.fish[f.id]);
    if (missing.length) pool = missing;
  }
  const weight = (f: FishConfig) => FISHING.rarities[f.rarity].weight;
  let left = roll() * pool.reduce((n, f) => n + weight(f), 0);
  const fish = pool.find(f => (left -= weight(f)) < 0) ?? pool[pool.length - 1];
  const big = roll();
  const biteMs = snap(T.biteMinMs + roll() * (T.biteMaxMs - T.biteMinMs));
  // 假动作只出现在真咬之前，且与真咬隔开，保证看得清。
  const feints: number[] = [];
  const wanted = Math.floor(roll() * 3);
  for (let at = 900 + roll() * 1200; feints.length < wanted && at + T.feintMs + T.feintGapMs <= biteMs;
    at += T.feintMs + T.feintGapMs + roll() * 1200) feints.push(snap(at));
  const r = FISHING.rarities[fish.rarity];
  const pulls: number[] = [];
  for (let at = r.restMs * (0.5 + roll() * 0.5); at < T.fightMaxMs;) {
    const end = at + r.pullMs * (0.75 + roll() * 0.5);
    pulls.push(snap(at), snap(end));
    at = end + r.restMs * (0.7 + roll() * 0.6);
  }
  return { runId: serial, spotId: spot.id, dayKey: fishingDay(nowMs), paid, calm, castAtMs: nowMs + T.castMs,
    fishId: fish.id, size: Math.round((fish.min + (fish.max - fish.min) * big * big) * 10), biteMs, feints, pulls };
}

/** 第一次按下是提竿，之后松开、按下交替。只依赖输入，不读时钟。 */
export function simulateFishing(session: FishingSession, taps: readonly number[], untilMs: number): FishingScene {
  const scene: FishingScene = { phase: 'waiting', elapsedMs: 0, tension: T.startTension, held: false,
    pulling: false, progress: 0, result: null };
  const end = (result: FishingResult, ms: number): FishingScene => ({ ...scene, phase: 'done', result, elapsedMs: ms });
  const hook = taps[0], windowMs = session.calm ? T.calmHookMs : T.hookMs, closes = session.biteMs + windowMs;
  if (hook !== undefined && hook <= untilMs) {
    if (hook < session.biteMs) return end('early', hook);
    if (hook > closes) return end('late', closes);
  } else {
    scene.elapsedMs = Math.max(0, untilMs);
    if (untilMs > closes) return end('late', closes);
    if (untilMs >= session.biteMs) scene.phase = 'biting';
    return scene;
  }
  const fish = fishConfig(session.fishId)!, r = FISHING.rarities[fish.rarity];
  scene.phase = 'fighting';
  let tap = 0, pull = 0, speed = 0, slack = 0, reeled = 0;
  for (let ms = hook; ms <= untilMs; ms += T.stepMs) {
    while (tap < taps.length && taps[tap] <= ms) tap++;
    const fightMs = ms - hook;
    while (pull < session.pulls.length && session.pulls[pull] <= fightMs) pull++;
    scene.elapsedMs = ms;
    scene.held = tap % 2 === 1;
    scene.pulling = pull % 2 === 1;
    speed += ((scene.held ? T.rise : -T.fall) + (scene.pulling ? r.pull : 0) - speed) * T.smoothing;
    scene.tension = Math.max(0, Math.min(100, scene.tension + speed * T.stepMs / 1000));
    if (scene.tension >= 100) return end('snapped', ms);
    slack = scene.tension <= T.slackTension ? slack + T.stepMs : 0;
    if (slack >= T.slackMs) return end('escaped', ms);
    if (scene.tension >= r.low && scene.tension <= r.high) reeled += T.stepMs;
    scene.progress = Math.min(1, reeled / r.landMs);
    if (reeled >= r.landMs) return end('landed', ms);
    if (fightMs >= T.fightMaxMs) return end('escaped', ms);
  }
  return scene;
}

const LONGEST = T.biteMaxMs + T.calmHookMs + T.fightMaxMs + T.stepMs;
const whole = (v: unknown, max = Number.MAX_SAFE_INTEGER, min = 0): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= min && v <= max;
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const rising = (v: unknown, max: number, length: number): v is number[] => Array.isArray(v) && v.length <= length &&
  v.every((n, i) => whole(n, max) && n % T.stepMs === 0 && (i === 0 || n > v[i - 1]));
const RESULTS: readonly unknown[] = ['landed', 'early', 'late', 'snapped', 'escaped', 'left'];

export function validFishing(value: unknown): value is FishingState | undefined {
  if (value === undefined) return true;
  if (!record(value) || value.version !== 1 || !whole(value.serial) || !whole(value.dayKey, 0xffffffff) ||
      !whole(value.used, FISHING.dailyPaid) || !record(value.pity) || !record(value.fish) ||
      !whole(value.landed) || !whole(value.streak) || !whole(value.topStreak) || value.streak > value.topStreak ||
      value.topStreak > value.landed) return false;
  if (!Object.entries(value.pity).every(([id, n]) => fishingSpot(id) && whole(n))) return false;
  let total = 0;
  for (const [id, r] of Object.entries(value.fish)) {
    const fish = fishConfig(id);
    if (!fish || !record(r) || !whole(r.count, undefined, 1) || !whole(r.best, fish.max * 10, fish.min * 10) ||
        !whole(r.firstDay, 0xffffffff)) return false;
    total += r.count;
  }
  if (total !== value.landed) return false;
  if (value.session !== null) {
    const s = value.session;
    if (!record(s) || s.runId !== value.serial || typeof s.fishId !== 'string' || typeof s.spotId !== 'string') return false;
    const fish = fishingSpot(s.spotId)?.fish.find(f => f.id === s.fishId);
    if (!fish || !whole(s.dayKey, 0xffffffff) || typeof s.paid !== 'boolean' || typeof s.calm !== 'boolean' ||
        !whole(s.castAtMs) || !whole(s.size, fish.max * 10, fish.min * 10) || !whole(s.biteMs, T.biteMaxMs, T.biteMinMs) ||
        s.biteMs % T.stepMs !== 0 || !rising(s.feints, T.biteMaxMs, 2) || !rising(s.pulls, T.fightMaxMs * 2, 200) ||
        s.pulls.length % 2 !== 0) return false;
  }
  if (value.receipt !== null) {
    const r = value.receipt;
    if (!record(r) || r.source !== 'fishing' || !whole(r.runId, value.serial) || typeof r.spotId !== 'string' ||
        !fishingSpot(r.spotId) || !RESULTS.includes(r.result) || typeof r.paid !== 'boolean' ||
        (r.result === 'landed') !== (typeof r.fishId === 'string' && !!fishConfig(r.fishId)) ||
        (r.result !== 'landed' && r.fishId !== null) || !whole(r.size) || !whole(r.stones) ||
        typeof r.isNew !== 'boolean' || typeof r.isRecord !== 'boolean' || !whole(r.streak)) return false;
  }
  return true;
}

export function executeFishing(p: PlayerState, c: FishingCommand, seed: BattleSeed, nowMs?: number) {
  if (!validFishing(p.fishing)) return rejectAction(p, 'fishing_invalid');
  if (!whole(nowMs)) return rejectAction(p, 'fishing_clock');
  const old = fishingState(p);
  if (c.type === 'cast') {
    const spot = fishingSpot(c.spotId);
    if (!spot || !fishingUnlocked(p)) return rejectAction(p, 'fishing_realm');
    if (old.session) return rejectAction(p, 'fishing_active');
    if (c.serial !== old.serial + 1) return rejectAction(p, 'fishing_stale');
    if (!seed || !isValidRngKeyPart(seed.keyLow) || !isValidRngKeyPart(seed.keyHigh)) return rejectAction(p, 'invalid_seed');
    const dayKey = fishingDay(nowMs), used = old.dayKey === dayKey ? old.used : 0, paid = used < FISHING.dailyPaid;
    const next = clonePlayerState(p);
    next.fishing = { ...structuredClone(old), serial: c.serial, dayKey, used: used + (paid ? 1 : 0),
      session: drawSession(p, spot, c.serial, !!c.calm, paid, seed, nowMs) };
    return succeedAction(next, { source: 'fishing' as const, runId: c.serial });
  }
  const s = old.session;
  if (!s || c.runId !== s.runId) return rejectAction(p, 'fishing_stale');
  if (!rising(c.taps, LONGEST, T.maxTaps)) return rejectAction(p, 'fishing_inputs');
  const scene = simulateFishing(s, c.taps, LONGEST);
  // 中途离开随时可以，按失败结算；其余要等到收场的时刻，不能提前上报。
  if (!c.leave && scene.elapsedMs > nowMs - s.castAtMs + T.clockToleranceMs) return rejectAction(p, 'fishing_clock');
  const result: FishingResult = c.leave ? 'left' : scene.result!;
  const landed = result === 'landed', known = old.fish[s.fishId], isNew = landed && !known;
  const rate = fishingReward(p);
  const stones = (s.paid ? landed ? rate.landed : rate.failed : 0) +
    (isNew ? rate.landed * FISHING.firstCatchMultiplier : 0);
  const paid = stones ? grantMapReward(p, { spiritStones: stones, items: [] }) : null;
  if (paid && !paid.ok) return rejectAction(p, paid.reason);
  const next = paid ? paid.nextState : clonePlayerState(p);
  const streak = landed ? old.streak + 1 : 0;
  const receipt: FishingReceipt = { source: 'fishing', runId: s.runId, spotId: s.spotId, result, paid: s.paid,
    fishId: landed ? s.fishId : null, size: landed ? s.size : 0, stones, isNew,
    isRecord: landed && !!known && s.size > known.best, streak };
  next.fishing = { ...structuredClone(old), session: null, receipt, streak, topStreak: Math.max(old.topStreak, streak),
    landed: old.landed + (landed ? 1 : 0) };
  if (landed) {
    next.fishing.fish[s.fishId] = { count: (known?.count ?? 0) + 1, best: Math.max(known?.best ?? 0, s.size),
      firstDay: known?.firstDay ?? s.dayKey };
    next.fishing.pity[s.spotId] = isNew ? 0 : (old.pity[s.spotId] ?? 0) + 1;
  }
  return succeedAction(next, receipt);
}
