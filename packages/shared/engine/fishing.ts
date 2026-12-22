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
export type FishStyle = 'drift' | 'dart' | 'sly' | 'deep';
export type FishBand = 'dawn' | 'day' | 'dusk' | 'night';
export interface FishConfig {
  id: string; name: string; rarity: FishRarity; style: FishStyle; bands: FishBand[]; min: number; max: number; text: string;
}
export interface FishingSpot { id: string; name: string; text: string; scene: string; fish: FishConfig[] }
export const FISHING = deepFreeze(raw as Omit<typeof raw, 'spots'> & { spots: FishingSpot[] });

export type FishingCommand =
  | { type: 'cast'; spotId: string; serial: number; calm?: boolean }
  | { type: 'finish'; runId: number; taps: number[]; leave?: boolean };
export type FishingResult = 'landed' | 'early' | 'late' | 'escaped' | 'left';
export interface FishingSession {
  runId: number; spotId: string; dayKey: number; paid: boolean; calm: boolean; castAtMs: number;
  fishId: string;
  /** 十分之一寸。 */
  size: number;
  biteMs: number;
  feints: number[];
  /** 鱼的行踪：时刻、位置成对排列，时刻从提竿那刻起算，位置 0～100。 */
  moves: number[];
}
export interface FishingReceipt {
  source: 'fishing'; runId: number; spotId: string; result: FishingResult; paid: boolean;
  fishId: string | null; size: number; stones: number; isNew: boolean; isRecord: boolean; streak: number;
  /** 提竿及时；几乎全程未出圈。 */
  sharp: boolean; flawless: boolean;
}
export interface FishRecord { count: number; best: number; firstDay: number; flawless: number }
export interface FishingState {
  version: 1; serial: number; dayKey: number; used: number;
  pity: Record<string, number>; fish: Record<string, FishRecord>;
  landed: number; streak: number; topStreak: number;
  session: FishingSession | null; receipt: FishingReceipt | null;
}
export interface FishingScene {
  phase: 'waiting' | 'biting' | 'fighting' | 'done';
  elapsedMs: number; held: boolean;
  /** 鱼钩与鱼圈在水弧上的位置，0～100；half 为鱼圈半宽。 */
  hook: number; fish: number; half: number; inside: boolean;
  /** 上岸进度与灵竿蓄势，0～100。 */
  progress: number; charge: number; powerMs: number;
  /** 鱼正在猛冲。 */
  dashing: boolean; sharp: boolean; flawless: boolean;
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
/** 鱼圈离两端的最近距离，与一次猛冲的用时。 */
const EDGE = 9, DASH_MS = 380;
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
  const wanted = Math.floor(roll() * 4);
  for (let at = 900 + roll() * 1200; feints.length < wanted && at + T.feintMs + T.feintGapMs <= biteMs;
    at += T.feintMs + T.feintGapMs + roll() * 1200) feints.push(snap(at));
  // 每段先停一会儿再游动。猛冲用时很短，回马会紧接着折返。
  const r = FISHING.rarities[fish.rarity], style = FISHING.styles[fish.style];
  const moves = [0, 50];
  let at = 700, spot0 = 50;
  const swim = (to: number, ms: number) => {
    spot0 = Math.round(Math.max(EDGE, Math.min(100 - EDGE, to)));
    at += Math.max(DASH_MS, ms);
    moves.push(snap(at), spot0);
  };
  while (at < T.fightMaxMs) {
    moves.push(snap(at), spot0);
    const dash = roll() < style.dash, reach = style.span * (0.55 + roll() * 0.75);
    // 靠边时往回游，其余左右随意；沉底的鱼总往对侧钻。
    const right = fish.style === 'deep' ? spot0 < 50 : roll() < (100 - spot0) / 100;
    const from = spot0;
    swim(spot0 + (right ? reach : -reach), dash ? DASH_MS : style.moveMs * (0.8 + roll() * 0.4) / r.pace);
    if (dash && roll() < style.turn) swim(from + (right ? -reach * 0.3 : reach * 0.3), DASH_MS * 1.3);
    at += style.restMs * (0.5 + roll()) / r.pace;
  }
  return { runId: serial, spotId: spot.id, dayKey: fishingDay(nowMs), paid, calm, castAtMs: nowMs + T.castMs,
    fishId: fish.id, size: Math.round((fish.min + (fish.max - fish.min) * big * big) * 10), biteMs, feints, moves };
}

/** 从提竿起第 ms 毫秒鱼在哪里。i 为上次所在段，逐步推进时免得从头找。 */
function fishTrack(moves: readonly number[], ms: number, i = 0) {
  while (i + 4 < moves.length && moves[i + 2] <= ms) i += 2;
  if (i + 3 >= moves.length) return { at: moves[i + 1], i, dashing: false };
  const span = moves[i + 2] - moves[i], from = moves[i + 1], to = moves[i + 3];
  const k = Math.max(0, Math.min(1, (ms - moves[i]) / span));
  return { at: from + (to - from) * k * k * (3 - 2 * k), i, dashing: from !== to && span <= DASH_MS * 1.4 };
}
/** 接下来 ahead 毫秒内会不会猛冲，供水花预警。 */
export function fishAboutToDash(session: FishingSession, fightMs: number, ahead: number) {
  const now = fishTrack(session.moves, fightMs), soon = fishTrack(session.moves, fightMs + ahead);
  return !now.dashing && soon.dashing;
}

/** 第一次按下是提竿，之后松开、按下交替。只依赖输入，不读时钟。 */
export function simulateFishing(session: FishingSession, taps: readonly number[], untilMs: number): FishingScene {
  const scene: FishingScene = { phase: 'waiting', elapsedMs: 0, held: false, hook: 50, fish: 50, half: 0, inside: true,
    progress: 0, charge: 0, powerMs: 0, dashing: false, sharp: false, flawless: false, result: null };
  const end = (result: FishingResult, ms: number): FishingScene => ({ ...scene, phase: 'done', result, elapsedMs: ms });
  const strike = taps[0], windowMs = session.calm ? T.calmHookMs : T.hookMs, closes = session.biteMs + windowMs;
  if (strike !== undefined && strike <= untilMs) {
    if (strike < session.biteMs) return end('early', strike);
    if (strike > closes) return end('late', closes);
  } else {
    scene.elapsedMs = Math.max(0, untilMs);
    if (untilMs > closes) return end('late', closes);
    if (untilMs >= session.biteMs) scene.phase = 'biting';
    return scene;
  }
  const r = FISHING.rarities[fishConfig(session.fishId)!.rarity], dt = T.stepMs / 1000;
  scene.phase = 'fighting';
  scene.sharp = strike - session.biteMs <= T.perfectHookMs * (session.calm ? 2 : 1);
  scene.flawless = true;
  scene.progress = scene.sharp ? T.perfectProgress : T.startProgress;
  let tap = 0, leg = 0, speed = 0, strayed = 0;
  for (let ms = strike; ms <= untilMs; ms += T.stepMs) {
    while (tap < taps.length && taps[tap] <= ms) tap++;
    const fightMs = ms - strike, track = fishTrack(session.moves, fightMs, leg);
    leg = track.i;
    scene.elapsedMs = ms;
    scene.held = tap % 2 === 1;
    scene.fish = track.at;
    scene.dashing = track.dashing;
    speed += ((scene.held ? T.hookSpeed : -T.hookSpeed) - speed) * T.smoothing;
    scene.hook += speed * dt;
    // 撞到两端即停，不积攒惯性。
    if (scene.hook <= 0 || scene.hook >= 100) { scene.hook = scene.hook <= 0 ? 0 : 100; speed = 0; }
    const power = scene.powerMs > 0;
    scene.half = r.ring + (power ? T.powerWidth : 0);
    const off = Math.abs(scene.hook - scene.fish);
    scene.inside = off <= scene.half;
    if (scene.inside) {
      scene.progress += r.gain * (power ? T.powerGain : 1) * dt;
      if (!power) scene.charge += (off <= scene.half * T.coreShare ? T.coreCharge : T.ringCharge) * dt;
    } else if (fightMs > T.graceMs) {
      strayed += T.stepMs;
      scene.flawless = strayed <= T.flawlessMs;
      if (!power) scene.progress -= r.loss * dt;
    }
    if (power) scene.powerMs = Math.max(0, scene.powerMs - T.stepMs);
    else if (scene.charge >= 100) { scene.charge = 0; scene.powerMs = T.powerMs; }
    scene.progress = Math.max(0, Math.min(100, scene.progress));
    if (scene.progress >= 100) return end('landed', ms);
    if (scene.progress <= 0 || fightMs >= T.fightMaxMs) return end('escaped', ms);
  }
  return scene;
}

const LONGEST = T.biteMaxMs + T.calmHookMs + T.fightMaxMs + T.stepMs;
const whole = (v: unknown, max = Number.MAX_SAFE_INTEGER, min = 0): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= min && v <= max;
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const rising = (v: unknown, max: number, length: number): v is number[] => Array.isArray(v) && v.length <= length &&
  v.every((n, i) => whole(n, max) && n % T.stepMs === 0 && (i === 0 || n > v[i - 1]));
const validMoves = (v: unknown) => Array.isArray(v) && v.length >= 4 && v.length <= 400 && v.length % 2 === 0 &&
  v.every((n, i) => i % 2 ? whole(n, 100) : whole(n, T.fightMaxMs * 2) && (i === 0 || n >= v[i - 2]));
const RESULTS: readonly unknown[] = ['landed', 'early', 'late', 'escaped', 'left'];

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
        !whole(r.firstDay, 0xffffffff) || !whole(r.flawless, r.count)) return false;
    total += r.count;
  }
  if (total !== value.landed) return false;
  if (value.session !== null) {
    const s = value.session;
    if (!record(s) || s.runId !== value.serial || typeof s.fishId !== 'string' || typeof s.spotId !== 'string') return false;
    const fish = fishingSpot(s.spotId)?.fish.find(f => f.id === s.fishId);
    if (!fish || !whole(s.dayKey, 0xffffffff) || typeof s.paid !== 'boolean' || typeof s.calm !== 'boolean' ||
        !whole(s.castAtMs) || !whole(s.size, fish.max * 10, fish.min * 10) || !whole(s.biteMs, T.biteMaxMs, T.biteMinMs) ||
        s.biteMs % T.stepMs !== 0 || !rising(s.feints, T.biteMaxMs, 3) || !validMoves(s.moves)) return false;
  }
  if (value.receipt !== null) {
    const r = value.receipt;
    if (!record(r) || r.source !== 'fishing' || !whole(r.runId, value.serial) || typeof r.spotId !== 'string' ||
        !fishingSpot(r.spotId) || !RESULTS.includes(r.result) || typeof r.paid !== 'boolean' ||
        (r.result === 'landed') !== (typeof r.fishId === 'string' && !!fishConfig(r.fishId)) ||
        (r.result !== 'landed' && r.fishId !== null) || !whole(r.size) || !whole(r.stones) ||
        typeof r.isNew !== 'boolean' || typeof r.isRecord !== 'boolean' || typeof r.sharp !== 'boolean' ||
        typeof r.flawless !== 'boolean' || !whole(r.streak)) return false;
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
    isRecord: landed && !!known && s.size > known.best, streak, sharp: landed && scene.sharp, flawless: landed && scene.flawless };
  next.fishing = { ...structuredClone(old), session: null, receipt, streak, topStreak: Math.max(old.topStreak, streak),
    landed: old.landed + (landed ? 1 : 0) };
  if (landed) {
    next.fishing.fish[s.fishId] = { count: (known?.count ?? 0) + 1, best: Math.max(known?.best ?? 0, s.size),
      firstDay: known?.firstDay ?? s.dayKey,
      flawless: (known?.flawless ?? 0) + (scene.flawless ? 1 : 0) };
    next.fishing.pity[s.spotId] = isNew ? 0 : (old.pity[s.spotId] ?? 0) + 1;
  }
  return succeedAction(next, receipt);
}
