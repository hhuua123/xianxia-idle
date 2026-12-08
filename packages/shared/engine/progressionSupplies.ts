import { z } from 'zod';
import raw from '../config/progression.json';
import type { PlayerState } from '../types/player';
import { REALMS } from './config';
import { deepFreeze } from './configValidate';
import { addItem, removeItem, countUnlockedItem } from './inventory';
import { getItemConfig } from './itemConfig';
import { clonePlayerState } from './state';
import { unitsToMicros } from './precision';
import { rejectAction, succeedAction } from './action';
const whole=z.number().int().nonnegative().safe();
export const PROGRESSION=deepFreeze(z.object({version:z.literal(1),affinityDiscountBp:whole.min(1000).max(1500),mapSweepDailyLimit:whole.min(1),forgedMinBp:whole.min(1),forgedMaxBp:whole,refineIncreaseBp:whole.min(1),supplies:z.array(z.object({itemId:z.string().refine(id=>!!getItemConfig(id)),vendor:z.enum(['market','forging']),price:whole.min(1),limits:z.record(z.string(),whole)}))}).parse(raw));
export function getSupplyOffers(p:PlayerState,vendor:'market'|'forging') {
  const index=REALMS.findIndex(r=>r.id===p.realm.realmId);
  return PROGRESSION.supplies.filter(s=>s.vendor===vendor).map(s=>{
    const limit=Object.entries(s.limits).filter(([realm])=>REALMS.findIndex(r=>r.id===realm)<=index).at(-1)?.[1]??0;
    const used=p.dailySupplies?.dayKey===p.stamina.lastResetDayKey?p.dailySupplies.counts[s.itemId]??0:0;
    return {...s,limit,remaining:Math.max(0,limit-used)};
  }).filter(s=>s.limit>0);
}
export function validDailySupplies(p:PlayerState) {
  const s=p.dailySupplies;
  return s===undefined||!!s&&Number.isSafeInteger(s.dayKey)&&s.dayKey>=0&&s.dayKey<=p.stamina.lastResetDayKey&&!!s.counts&&typeof s.counts==='object'&&!Array.isArray(s.counts)&&Object.entries(s.counts).every(([id,n])=>{
    const offer=PROGRESSION.supplies.find(s=>s.itemId===id);
    return !!offer&&Number.isSafeInteger(n)&&n>=0&&n<=Math.max(...Object.values(offer.limits));
  });
}
export function buyProgressionSupply(p:PlayerState,itemId:string,quantity:number) {
  if(!validDailySupplies(p)||p.stamina.lastResetDayKey<0)return rejectAction(p,'invalid_supply_state');
  if(!p.sect.currentSectId)return rejectAction(p,'sect_required');
  const def=PROGRESSION.supplies.find(s=>s.itemId===itemId);
  const offer=def&&getSupplyOffers(p,def.vendor).find(s=>s.itemId===itemId);
  if(!offer)return rejectAction(p,'supply_realm_required');
  if(!Number.isSafeInteger(quantity)||quantity<1||quantity>offer.remaining)return rejectAction(p,'supply_daily_limit');
  const cost=unitsToMicros(offer.price*quantity);
  if(p.resources.spiritStone<cost)return rejectAction(p,'insufficient_spirit_stone');
  const added=addItem(p,itemId,quantity);if(!added.ok)return added;
  const next=added.nextState;
  next.resources.spiritStone-=cost;
  next.dailySupplies={dayKey:p.stamina.lastResetDayKey,counts:{...(p.dailySupplies?.dayKey===p.stamina.lastResetDayKey?p.dailySupplies.counts:{}),[itemId]:(p.dailySupplies?.dayKey===p.stamina.lastResetDayKey?p.dailySupplies.counts[itemId]??0:0)+quantity}};
  return succeedAction(next,{itemId,quantity});
}
/** Across unlocked stacks; callers retain the original state on any later failure. */
export function consumeProgressionItem(p:PlayerState,itemId:string,quantity:number) {
  if(!Number.isSafeInteger(quantity)||quantity<1||countUnlockedItem(p,itemId)<quantity)return rejectAction(p,'sweep_token_missing');
  let next=clonePlayerState(p),left=quantity;
  for(const entry of next.inventory.filter(e=>e.itemId===itemId&&!e.locked)){
    const count=Math.min(left,entry.quantity);if(!count)break;
    const removed=removeItem(next,entry.instanceId,count);if(!removed.ok)return rejectAction(p,removed.reason);
    next=removed.nextState;left-=count;
  }
  return succeedAction(next,{quantity});
}
