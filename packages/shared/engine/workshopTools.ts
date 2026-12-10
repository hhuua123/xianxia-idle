import { SECT_PROGRESSION } from './sectProgressionConfig';
import type { PlayerState } from '../types/player';
import { REALMS } from './config';

export function hasWorkshopTool(p: PlayerState, profession: 'alchemy' | 'forging') {
  const tool = SECT_PROGRESSION.tools.find((t) => t.profession === profession)!;
  return REALMS.findIndex((r) => r.id === p.realm.realmId) >= REALMS.findIndex((r) => r.id === tool.realmId) &&
    p.inventory.some((i) => i.itemId === tool.itemId && i.quantity > 0);
}
export function workshopSpiritStoneCost(p: PlayerState, profession: 'alchemy' | 'forging', base: number) {
  const tool = SECT_PROGRESSION.tools.find((t) => t.profession === profession)!;
  return (profession!=='forging'||p.forging?.furnace!=='public') && hasWorkshopTool(p, profession) ? Math.ceil(base * (100 - tool.discountPercent) / 100) : base;
}
