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
export const PROGRESSION = deepFreeze(z.object({
  version: z.literal(1),
  affinityDiscountBp: whole.min(1000).max(1500),
  streetToken: z.object({ price: whole.min(1), limit: whole.min(1) }),
  mapSweepDailyLimit: whole.min(1),
  sweepBonusInterval: whole.min(1),
  sweepBonuses: z.array(z.object({
    realmId: z.enum(['qi', 'foundation', 'jindan', 'yuanying']),
    bone: whole.min(1),
    core: whole.min(1),
  })).length(4).refine(rows => new Set(rows.map(row => row.realmId)).size === rows.length),
  forgedMinBp: whole.min(1),
  forgedMaxBp: whole,
  refineIncreaseBp: whole.min(1),
  supplies: z.array(z.object({
    itemId: z.string().refine(id => !!getItemConfig(id)),
    vendor: z.enum(['market', 'forging']),
    price: whole.min(1),
    limits: z.record(z.string(), whole),
  })),
}).refine(r => r.mapSweepDailyLimit % r.sweepBonusInterval === 0).parse(raw));
export function getSupplyOffers(p:PlayerState,vendor:'market'|'forging') {
  const index=REALMS.findIndex(r=>r.id===p.realm.realmId);
  return PROGRESSION.supplies.filter(s=>s.vendor===vendor).map(s=>{
    const limit=Object.entries(s.limits).filter(([realm])=>REALMS.findIndex(r=>r.id===realm)<=index).at(-1)?.[1]??0;
    const used=p.dailySupplies?.dayKey===p.stamina.lastResetDayKey?p.dailySupplies.counts[s.itemId]??0:0;
    return {...s,contribution:s.itemId==='map_token',limit,remaining:Math.max(0,limit-used)};
  }).filter(s=>s.limit>0);
}
export function streetTokenOffer(p:PlayerState) {
  const {price,limit}=PROGRESSION.streetToken;
  const used=p.dailySupplies?.dayKey===p.stamina.lastResetDayKey?p.dailySupplies.counts.streetToken??0:0;
  return {price,limit,remaining:limit-used};
}
export function validDailySupplies(p:PlayerState) {
  const s=p.dailySupplies;
  return s===undefined||!!s&&Number.isSafeInteger(s.dayKey)&&s.dayKey>=0&&s.dayKey<=p.stamina.lastResetDayKey&&!!s.counts&&typeof s.counts==='object'&&!Array.isArray(s.counts)&&Object.entries(s.counts).every(([id,n])=>{
    if(id==="streetToken")return Number.isSafeInteger(n)&&n>=0&&n<=PROGRESSION.streetToken.limit;
    const offer=PROGRESSION.supplies.find(s=>s.itemId===id);
    return !!offer&&Number.isSafeInteger(n)&&n>=0&&n<=Math.max(...Object.values(offer.limits));
  });
}
export function buyProgressionSupply(p:PlayerState,itemId:string,quantity:number,street=false) {
  if(!validDailySupplies(p)||p.stamina.lastResetDayKey<0)return rejectAction(p,'invalid_supply_state');
  if(street && itemId!=='map_token')return rejectAction(p,'supply_realm_required');
  if(!street&&!p.sect.currentSectId)return rejectAction(p,'sect_required');
  const def=PROGRESSION.supplies.find(s=>s.itemId===itemId);
  const offer=street?{...streetTokenOffer(p),contribution:false}:def&&getSupplyOffers(p,def.vendor).find(s=>s.itemId===itemId);
  if(!offer)return rejectAction(p,'supply_realm_required');
  if(!Number.isSafeInteger(quantity)||quantity<1||quantity>offer.remaining)return rejectAction(p,'supply_daily_limit');
  const cost=offer.price*quantity;
  if(offer.contribution && p.sect.contribution<cost)return rejectAction(p,'insufficient_contribution');
  if(!offer.contribution && p.resources.spiritStone<unitsToMicros(cost))return rejectAction(p,'insufficient_spirit_stone');
  const added=addItem(p,itemId,quantity);if(!added.ok)return added;
  const next=added.nextState;
  if(offer.contribution)next.sect.contribution-=cost;
  else next.resources.spiritStone-=unitsToMicros(cost);
  const dayKey=p.stamina.lastResetDayKey;
  const counts=p.dailySupplies?.dayKey===dayKey?p.dailySupplies.counts:{};
  next.dailySupplies={dayKey,counts:{...counts,[street?'streetToken':itemId]:offer.limit-offer.remaining+quantity}};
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
