import { SOUL_RULES as R, soulRewards, type SoulBonus } from '../config/soul';
import type { PlayerState } from '../types/player';
import type { SoulState } from '../types/soul';

export function soulUnlocked(p: PlayerState) {
  // 切换前的旧曲线仍按旧有倍率结算，手动渡劫启用后才开始反哺。
  return (
    !!p.tribulation &&
    ['yuanying', 'huashen', 'lianxu', 'heti', 'dacheng', 'dujie'].includes(p.realm.realmId)
  );
}
export function soulCount(s: SoulState) {
  return s.archives.reduce((n, v) => n + v.dates.filter((d) => d !== null).length, 0);
}
export function soulReds(s: SoulState) {
  return s.archives.filter((v) => v.dates[4] !== null).length;
}
export function soulSlots(s: SoulState) {
  return R.slots.filter((n) => soulReds(s) >= n).length;
}
export function soulBuffs(s?: SoulState) {
  const totals: Partial<Record<SoulBonus, number>> = {};
  if (!s) return totals;
  function add(row: Partial<Record<SoulBonus, number>>) {
    for (const k of Object.keys(row) as SoulBonus[]) totals[k] = (totals[k] ?? 0) + (row[k] ?? 0);
  }
  s.archives.forEach((a, i) => {
    let count = 0;
    a.dates.forEach((d, j) => {
      if (d !== null) {
        add(soulRewards[i][j]);
        count++;
      }
    });
    R.tiers.forEach((n, k) => {
      if (count >= n) add(soulRewards[i][5 + k]);
    });
  });
  for (const slot of s.slots) if (slot) add(soulRewards[slot.volume][8]);
  return totals;
}
export function soulBonus(p: PlayerState, key: SoulBonus) {
  return soulBuffs(p.estate?.soul)[key] ?? 0;
}
export const soulCapacity = (p: PlayerState, base: number) =>
  Math.floor((base * (100 + soulBonus(p, 'capacity'))) / 100);
export const soulCapacityNeeded = (p: PlayerState, cost: number) =>
  Math.ceil((cost * 100) / (100 + soulBonus(p, 'capacity')));
export const soulDiscount = (cost: number, pct: number) => Math.ceil((cost * (100 - pct)) / 100);
export function soulFeed(p: PlayerState) {
  return !soulUnlocked(p)
    ? 0
    : p.realm.realmId === 'yuanying'
      ? (R.phases[p.realm.periodIndex] ?? 0)
      : 10;
}
export function soulEscape(p: PlayerState, gate: 'layer' | 'period' | 'realm') {
  const mode = p.estate?.soul?.policy ?? 'all';
  return (
    soulUnlocked(p) &&
    !p.tribulation?.escaped &&
    (mode === 'all' ||
      (mode === 'period' && gate !== 'layer') ||
      (mode === 'realm' && gate === 'realm'))
  );
}
export function soulWork(p: PlayerState, ms: number, k: 'dan' | 'forge' | 'plot' | 'fruit') {
  const s = p.estate?.soul;
  if (!s) return ms;
  const i = ['dan', 'forge', 'plot', 'fruit'].indexOf(k);
  const work = ms * soulBonus(p, k) + s.carry[i];
  s.carry[i] = work % 100;
  return ms + Math.floor(work / 100);
}
export function soulTimeRemaining(p: PlayerState, work: number, k: 'fruit' | 'plot') {
  const carry = p.estate?.soul?.carry[k === 'plot' ? 2 : 3] ?? 0;
  return Math.max(0, Math.ceil((work * 100 - carry) / (100 + soulBonus(p, k))));
}
