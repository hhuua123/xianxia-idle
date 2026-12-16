import type { PlayerState } from '../types/player';
import { baths, blends, trees, treeLevel, GARDEN, HOUR, type Tree, type Bath } from '../config/garden';
import type { CombatStatId } from '../types/combat';

export function treeBonus(p: PlayerState, id: Tree) {
  const g = p.estate?.garden,
    t = g?.trees[id];
  return t && g?.active === id ? trees[id].bonus[treeLevel((t.age * GARDEN.yearsPerHour) / HOUR)] : 0;
}
export function gardenQiBp(p: PlayerState) {
  return (
    100 *
    (treeBonus(p, 'origin') + (p.estate?.garden?.incense?.id === 'gather' ? blends.gather.bonus : 0))
  );
}
export function gardenCultivationBp(p: PlayerState) {
  return p.estate?.garden?.incense?.id === 'focus' ? blends.focus.bonus * 100 : 0;
}
export function gardenMifaRate(p: PlayerState) {
  const g = p.estate?.garden;
  return (
    100 +
    treeBonus(p, 'wisdom') +
    (g?.tea ? blends.tea.bonus : g?.incense?.id === 'thought' ? blends.thought.bonus : 0)
  );
}
export function gardenBathStats(p: PlayerState) {
  const result: Partial<Record<CombatStatId, number>> = {};
  p.estate?.garden?.baths.forEach((row, i) => {
    for (const [k, n] of Object.entries(row)) {
      const b = baths[k as Bath];
      result[b.stat] = Math.round(((result[b.stat] ?? 0) + b.gain[i] * n) * 100) / 100;
    }
  });
  return result;
}
export const gardenTribulationBonus = (p: PlayerState) =>
  p.estate?.garden?.incense?.id === 'heaven' ? blends.heaven.bonus / 100 : 0;
export function gardenWorkshopMs(p: PlayerState, ms: number) {
  const g = p.estate?.garden;
  if (g?.incense?.id !== 'craft') return ms;
  const timed = Math.min(g.incense.left, ms),
    total = timed + g.craftCarry;
  g.craftCarry = total % 4;
  return ms + Math.floor(total / 4);
}
export function gardenWorkshopRemaining(p: PlayerState, work: number) {
  const g = p.estate?.garden;
  if (g?.incense?.id !== 'craft') return work;
  const active = g.incense.left + (g.auto ? (g.stock.craft ?? 0) * blends.craft.hours * HOUR : 0);
  return Math.max(
    Math.ceil((work * 4 - g.craftCarry) / 5),
    work - Math.floor((active + g.craftCarry) / 4),
  );
}
