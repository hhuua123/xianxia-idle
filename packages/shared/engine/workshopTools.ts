import { SECT_PROGRESSION } from './sectProgressionConfig';
import type { PlayerState } from '../types/player';
import { REALMS } from './config';

import {vessels,type Workshop} from '../config/foundry';
export function vesselTier(p:PlayerState,kind:Workshop){
  return vessels[kind].findIndex(id=>p.inventory.some(i=>i.itemId===id))+1;
}
export function vesselBlock(p:PlayerState,kind:Workshop,realm:string){
  if(p.foundry?.job && (kind==='forging'||p.foundry.job.kind===kind))return '炉鼎重铸中，请先取回';
  const tier=realm==='yuanying'?4:realm==='jindan'?3:2;
  const selected=kind==='forging'&&p.forging?.furnace==='public'?0:vesselTier(p,kind);
  return tier>2&&selected<tier?'需使用自有'+tier+'阶'+(kind==='alchemy'?'丹炉':'器鼎'):null;
}
export function hasWorkshopTool(p: PlayerState, profession: 'alchemy' | 'forging') {
  const tool = SECT_PROGRESSION.tools.find((t) => t.profession === profession)!;
  return REALMS.findIndex((r) => r.id === p.realm.realmId) >= REALMS.findIndex((r) => r.id === tool.realmId) &&
    vesselTier(p,profession)>=2;
}
export function workshopSpiritStoneCost(p: PlayerState, profession: 'alchemy' | 'forging', base: number) {
  const tool = SECT_PROGRESSION.tools.find((t) => t.profession === profession)!;
  return (profession!=='forging'||p.forging?.furnace!=='public') && hasWorkshopTool(p, profession) ? Math.ceil(base * (100 - tool.discountPercent) / 100) : base;
}
