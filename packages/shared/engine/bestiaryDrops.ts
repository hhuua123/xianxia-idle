import { mapSandItems } from './soulSand';
import { SECRET_REALMS } from './mapConfig';
import { isMonsterId } from './bestiary';
import { deepFreeze } from './configValidate';
export interface BestiaryDropSource {
  id:string;
  realmId:string;
  realmName:string;
  kind:'ordinary'|'boss';
  spiritStoneMin:number;
  spiritStoneMax:number;
  items:{itemId:string;chanceBp:number;min:number;max:number}[];
  sand: string[];
  equipment?:{chanceBp:number;itemIds:string[]};
}
export const CHUANGUO_BESTIARY_IDS:readonly string[]=Object.freeze([...new Set(SECRET_REALMS.flatMap(r=>[...r.enemies,...(r.bossPool??[r.boss])]).map(e=>e.monsterId!).filter(isMonsterId))].sort());
/** 图鉴不复制拟掉落：普通遭遇读取秘境基础表，守关读取保证奖励。 */
export function getBestiaryDropSources(monsterId:string):readonly BestiaryDropSource[] {
  if(!isMonsterId(monsterId))return [];
  const sources:BestiaryDropSource[]=[];
  for(const r of SECRET_REALMS){
    const sand=mapSandItems(r.id,r.requiredRealm).map(item=>item.itemId);
    if(r.enemies.some(e=>e.monsterId===monsterId))sources.push({id:`${r.id}/ordinary`,realmId:r.id,realmName:r.name,kind:'ordinary',sand,
      spiritStoneMin:r.drops.spiritStoneMin,spiritStoneMax:r.drops.spiritStoneMax,items:r.drops.items.map(e=>({...e})),equipment:{...r.drops.equipment,itemIds:[...r.drops.equipment.itemIds]}});
    if((r.bossPool??[r.boss]).some(e=>e.monsterId===monsterId))sources.push({id:`${r.id}/boss`,realmId:r.id,realmName:r.name,kind:'boss',sand,
      spiritStoneMin:r.bossReward.spiritStones,spiritStoneMax:r.bossReward.spiritStones,items:r.bossReward.items.map(e=>({itemId:e.itemId,chanceBp:10000,min:e.quantity,max:e.quantity}))});
  }
  return deepFreeze(sources);
}
