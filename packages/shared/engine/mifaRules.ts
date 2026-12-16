import {gardenMifaRate} from './gardenEffects';
import cfg from '../config/mifa.json';
import type { PlayerState } from '../types/player';
export const MIFA = cfg;
export interface MifaBook {
  id: string;
  tier: number;
  level: number;
  xp: number;
  ms: number;
}
export interface MifaState {
  lianshenTier?: number;
  books: MifaBook[];
  active: string | null;
  gates: string[];
  work: number;
}
export const mifaItem = (id: string, tier: number) => 'mifa_' + id + '_' + tier;
export const mifaCover = (id: string, tier: number) =>
  '/assets/mifa/' + id + (tier === 1 ? '' : '-' + tier) + '.svg';
export const lianshenGain = (tier: number) =>
  cfg.lianshen.tiers.slice(0, tier).reduce((sum, t) => sum + t.extra, 0);
export const mifaRoundXp = (p: PlayerState) => 1 + lianshenGain(p.mifa?.lianshenTier ?? 0);
export const mifaTitle = (book: { id: string; name: string }, tier: number) =>
  book.name + '·' + (book.id === cfg.lianshen.id ? '一二三四五'[tier - 1] + '层' : tier === 1 ? '初卷' : '续卷');
export const mifaPrice = (id: string, tier: number) =>
  id === cfg.lianshen.id ? cfg.lianshen.tiers[tier - 1].price : cfg.prices[tier - 1];
export const mifaScrolls = [...cfg.books
  .filter((b) => b.source !== '挑战')
  .flatMap((b) => [1, 2].map((tier) => ({ book: b, tier, id: mifaItem(b.id, tier) }))),
  ...cfg.lianshen.tiers.map((_, i) => ({book: cfg.lianshen, tier: i + 1, id: mifaItem(cfg.lianshen.id, i + 1)})),
];
export function mifaStat(p: MifaBook) {
  const i = cfg.books.findIndex((b) => b.id === p.id),
    b = cfg.books[i],
    t = p.tier,
    l = p.level;
  const a = t === 1 ? b.start : Math.round((b.ends[t - 2] * 11) / 10);
  const gain10 = a * 10 + Math.floor(((b.ends[t - 1] - a) * (l - 1) * 10) / 99);
  const [base, step] = cfg.cost[i],
    factor = cfg.factors[b.source as keyof typeof cfg.factors][t - 1];
  return {
    book: b,
    gain10,
    gain: gain10 / 10,
    cost: l === 100 ? 0 : Math.ceil(((base + step * (l - 1)) * factor) / 10),
  };
}
export function validMifa(p: PlayerState) {
  const m = p.mifa;
  if (m === undefined) return true;
  const int = (n: number, max: number) => Number.isSafeInteger(n) && n >= 0 && n <= max;
  if (
    !m ||
    !p.qiV2 ||
    (m.lianshenTier !== undefined && !int(m.lianshenTier, cfg.lianshen.tiers.length)) ||
    !Array.isArray(m.books) ||
    !Array.isArray(m.gates) ||
    !int(m.work, mifaBonus(p,'修为') * (p.cultivationV3?.phaseMs ?? 0))
  )
    return false;
  if (
    new Set(m.gates).size !== m.gates.length ||
    m.gates.some((id) => !mifaScrolls.some((s) => s.id === id && s.book.source === '宗门'))
  )
    return false;
  return (
    new Set(m.books.map((b) => b.id)).size === m.books.length &&
    (m.active === null || m.books.some((b) => b.id === m.active && b.level < 100)) &&
    m.books.every(
      (b) =>
        b.id !== cfg.lianshen.id && mifaScrolls.some((s) => s.id === mifaItem(b.id, b.tier)) &&
        int(b.tier, 2) &&
        int(b.level, 100) &&
        b.level > 0 &&
        int(b.ms, cfg.interval - 1) &&
        int(b.xp, Math.max(0, mifaStat(b).cost - 1)) &&
        (b.level < 100 || (!b.ms && !b.xp)),
    )
  );
}
export function mifaBonus(p: PlayerState, kind: string) {
  return (
    p.mifa?.books.reduce((s, b) => {
      const r = mifaStat(b);
      return s + (r.book.kind === kind ? r.gain10 : 0);
    }, 0) ?? 0
  );
}
// Split at level boundaries so the new bonus only applies to subsequent time.
export function mifaSegment(p: PlayerState, ms: number, eligible: boolean) {
  const m = p.mifa,
    b = m?.books.find((b) => b.id === m.active);
  const rate = gardenMifaRate(p), rest = p.estate?.garden?.mifaCarry ?? 0;
  const xp = mifaRoundXp(p);
  const rounds = b ? Math.ceil((mifaStat(b).cost - b.xp) / xp) : 0;
  const duration = b && eligible ? Math.min(ms, Math.ceil(((rounds * cfg.interval - b.ms)*100-rest)/rate)) : ms;
  if (duration <= 0) throw new Error('Invalid mifa training interval');
  return {
    duration,
    advance() {
      if (!b || !m || !eligible) return;
      const scaled = duration*rate+rest;
      b.ms += Math.floor(scaled/100);
      if(p.estate?.garden) p.estate.garden.mifaCarry = scaled%100;
      b.xp += Math.floor(b.ms / cfg.interval) * xp;
      b.ms %= cfg.interval;
      while (b.level < 100 && b.xp >= mifaStat(b).cost) {
        b.xp -= mifaStat(b).cost;
        b.level++;
        if (b.level === 100) { b.xp=0; b.ms=0; m.active = null; if(p.estate?.garden)p.estate.garden.mifaCarry=0; }
      }
    },
  };
}
