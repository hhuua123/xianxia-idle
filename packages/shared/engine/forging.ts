import { sandPlan, validSoulMix } from './soulSand';
import { artifactForging } from './artifactLife';
import { PROGRESSION, consumeProgressionItem } from './progressionSupplies';
import { keyedUniform, isValidRngKeyPart } from './prng';
import { COMBAT_STAT_IDS } from '../types/combat';
import type { BattleSeed } from '../types/combat';
import { getGearConfig } from './skillConfig';
import { z } from 'zod';
import raw from '../config/forging.json';
import { forgingIntentSchema, type ForgingIntent, type ForgingState, type ForgingReceipt } from '../types/forging';
import { EQUIPMENT_SLOT_IDS, type PlayerState } from '../types/player';
import { deepFreeze } from './configValidate';
import { REALMS } from './config';
import { RING_BAGS } from './qixianConfig';
import { occupiedSlots, inventoryCapacity } from './inventory';
import { getItemConfig } from './itemConfig';
import { getAlchemy } from './alchemy';
import { addItem, countUnlockedItem, removeItem, validInventoryState } from './inventory';
import { clonePlayerState } from './state';
import { unitsToMicros } from './precision';
import { vesselBlock, hasWorkshopTool, workshopSpiritStoneCost } from './workshopTools';
import { rejectAction, succeedAction } from './action';

const whole=z.number().int().nonnegative().safe(),positive=whole.min(1);
const realm=z.enum(['foundation','jindan','yuanying']);
export const FORGING=deepFreeze(z.object({version:z.literal(3),giftThreshold:positive,durationMs:positive,
  ranks:z.array(z.object({rank:positive.max(3),realmId:realm,name:z.string(),manualName:z.string(),manualPrice:positive,rent:positive})).length(3),
  recipes:z.array(z.object({id:z.string(),itemId:z.string().refine(id=>getItemConfig(id)?.category==='equipment'),rank:positive.max(3),realmId:realm,
    slot:z.enum(EQUIPMENT_SLOT_IDS),iron:positive,materials:z.array(z.object({itemId:z.string().refine(id=>getItemConfig(id)?.category==='material'),quantity:positive})).min(1)})).length(18),
}).parse(raw));
for(const rank of FORGING.ranks) {
  const recipes=FORGING.recipes.filter(r=>r.rank===rank.rank);
  if(recipes.length!==6||new Set(recipes.map(r=>r.slot)).size!==6||recipes.some(r=>r.realmId!==rank.realmId))throw new Error('Invalid forging full set');
}
export const freshForging=():ForgingState=>({version:1,rank:0,apprenticed:false,manualRanks:[],crafted:{},actionId:0,lastReceipt:null});
export const getForging=(p:PlayerState)=>p.forging??freshForging();
export const BAG_RECIPES=deepFreeze(RING_BAGS.recipes.map(r=>({
  ...r,realmId:FORGING.ranks[r.rank-1].realmId,itemId:r.id,planId:`plan_${r.id}`,slot:null,
  icon:getItemConfig('plan_'+r.id)!.icon,
})));
export const forgingRecipes=[...FORGING.recipes,...BAG_RECIPES];
export function forgingDurationMs(recipeId:string) {
  return BAG_RECIPES.some(r=>r.id===recipeId) ? RING_BAGS.durationMs : FORGING.durationMs;
}
export function knowsBlueprint(p:PlayerState,id:string) {
  const r=BAG_RECIPES.find(b=>b.id===id);
  return !!r && !!p.forging?.blueprints?.includes(id);
}
export function useRingBag(p:PlayerState,instanceId:number,quantity=1){
  const id=p.inventory.find(i=>i.instanceId===instanceId)?.itemId;
  if(!id||!BAG_RECIPES.some(r=>r.id===id)||!validForging(p))return rejectAction(p,'item_missing');
  const used=getForging(p).bagsUsed?.[id]??0;
  if(!Number.isSafeInteger(quantity)||quantity<1)return rejectAction(p,"invalid_quantity");
  if(used+quantity>RING_BAGS.limit)return rejectAction(p,'ring_bag_limit');
  const removed=removeItem(p,instanceId,quantity);
  if(!removed.ok)return removed;
  const next=removed.nextState;
  next.forging={...getForging(next),bagsUsed:{...next.forging?.bagsUsed,[id]:used+quantity}};
  return succeedAction(next,{itemId:id,quantity,slots:RING_BAGS.slots*quantity});
}
const natural=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0;
export function validForging(p:PlayerState) {
  const s=p.forging;if(s===undefined)return true;if(!s)return false;
  if(s.blueprints!==undefined&&(!Array.isArray(s.blueprints)||new Set(s.blueprints).size!==s.blueprints.length||
    s.blueprints.some(id=>!BAG_RECIPES.some(r=>r.id===id&&r.step))))return false;
  if(s.bagsUsed!==undefined&&(!s.bagsUsed||typeof s.bagsUsed!=='object'||Array.isArray(s.bagsUsed)||
    Object.entries(s.bagsUsed).some(([id,n])=>!natural(n)||n>RING_BAGS.limit||!BAG_RECIPES.some(r=>r.id===id))))return false;
  if(s.job!==undefined&&s.job!==null&&(typeof s.job!=='object'||Array.isArray(s.job)))return false;
  const job=s.job,recipe=job&&forgingRecipes.find(r=>r.id===job.recipeId);
  if(job && (!recipe ||
    (job.soulMix !== undefined && (!recipe.slot || recipe.realmId!=='yuanying' || !validSoulMix(job.soulMix))) ||
    (job.ironRefund !== undefined && (!natural(job.ironRefund) || job.ironRefund > Math.floor(recipe.iron/10))) ||
    (job.rentRefund !== undefined && (!natural(job.rentRefund) || job.rentRefund > Math.floor(FORGING.ranks.find(r => r.rank === recipe.rank)!.rent/10))) ||s.lastReceipt?.command!=='craft'||s.lastReceipt.timed!==true||s.lastReceipt.instanceId!==job.instanceId||s.lastReceipt.itemId!==recipe.itemId||!natural(job.remainingMs)||job.remainingMs>forgingDurationMs(job.recipeId)||!natural(job.instanceId)||job.instanceId<1||job.instanceId>=p.inventoryNextId||p.inventory.some(i=>i.instanceId===job.instanceId)||Object.values(p.equipmentSlots).some(i=>i?.instanceId===job.instanceId)||!job.rolls||typeof job.rolls!=='object'||Array.isArray(job.rolls)||Object.keys(job.rolls).length!==Object.keys(getGearConfig(recipe.itemId)?.statBonuses??{}).length||Object.entries(job.rolls).some(([id,value])=>!COMBAT_STAT_IDS.some(stat=>stat===id&&getGearConfig(recipe.itemId)?.statBonuses[stat]!==undefined)||!natural(value)||value<PROGRESSION.forgedMinBp||value>PROGRESSION.forgedMaxBp)))return false;
  if(s.completedInstanceId!==undefined&&(!natural(s.completedInstanceId)||s.completedInstanceId<1||s.completedInstanceId>=p.inventoryNextId||s.completedInstanceId===s.job?.instanceId))return false;
  return (s.furnace===undefined||s.furnace==='public'||s.furnace==='owned')&&!!s&&s.version===1&&natural(s.rank)&&s.rank<=3&&typeof s.apprenticed==='boolean'&&(s.apprenticed||s.rank===0)&&
    Array.isArray(s.manualRanks)&&new Set(s.manualRanks).size===s.manualRanks.length&&s.manualRanks.every(r=>natural(r)&&r>=1&&r<=3)&&
    !!s.crafted&&typeof s.crafted==='object'&&!Array.isArray(s.crafted)&&Object.entries(s.crafted).every(([rank,slots])=>['1','2','3'].includes(rank)&&
      Array.isArray(slots)&&new Set(slots).size===slots.length&&slots.every(slot=>EQUIPMENT_SLOT_IDS.some(id=>id===slot)))&&natural(s.actionId)&&s.actionId<=100000000&&
    (s.lastReceipt===null?s.actionId===0:!!s.lastReceipt&&s.lastReceipt.kind==='forging'&&s.lastReceipt.actionId===s.actionId&&typeof s.lastReceipt.quote==='string'&&
      ['apprentice','buyManual','promote','craft','collect','refine','setFurnace'].includes(s.lastReceipt.command)&&(s.lastReceipt.timed===undefined||s.lastReceipt.timed===true)&&natural(s.lastReceipt.rank)&&s.lastReceipt.rank<=3&&(s.lastReceipt.instanceId===undefined||natural(s.lastReceipt.instanceId)&&s.lastReceipt.instanceId>0&&s.lastReceipt.instanceId<p.inventoryNextId)&&
      (s.lastReceipt.itemId===null||forgingRecipes.some(r=>r.itemId===s.lastReceipt!.itemId)));
}
const realmEligible=(p:PlayerState,id:string)=>REALMS.findIndex(r=>r.id===p.realm.realmId)>=REALMS.findIndex(r=>r.id===id);
export function forgingPromotion(p:PlayerState) {
  const s=getForging(p),next=FORGING.ranks.find(r=>r.rank===s.rank+1);
  const made=s.crafted[String(s.rank)]??[],missing=s.rank?EQUIPMENT_SLOT_IDS.filter(slot=>!made.includes(slot)):[];
  const reason=(p.artifacts?.job||getForging(p).job)?'forging_busy':!p.sect.currentSectId?'sect_required':!s.apprenticed?'forging_apprentice_required':!next?'forging_max_rank':
    !realmEligible(p,next.realmId)?'forging_realm_required':!s.manualRanks.includes(next.rank)?'forging_manual_required':missing.length?'forging_set_required':null;
  return {next,missing,reason,ready:reason===null};
}
export function getForgingPlan(p:PlayerState,id:string,selection?:number[]) {
  const base=forgingRecipes.find(r=>r.id===id);if(!base)return null;
  const rent=workshopSpiritStoneCost(p,'forging',FORGING.ranks.find(r=>r.rank===base.rank)!.rent);
  const price=artifactForging(p,base.iron,rent);
  const recipe={...base,iron:price.iron.paid};
  const sand=recipe.slot&&recipe.realmId==='yuanying'?sandPlan(p,selection):null;
  const vesselReason=recipe.slot?vesselBlock(p,'forging',recipe.realmId):null;
  const materials=recipe.materials.map(m=>({...m,held:countUnlockedItem(p,m.itemId)}));
  const reason=(p.artifacts?.job||getForging(p).job)?'forging_busy':!p.sect.currentSectId?'sect_required':!realmEligible(p,recipe.realmId)?'forging_realm_required':getForging(p).rank<recipe.rank?'forging_rank_required':
    vesselReason?vesselReason:p.foundry?.job?'forging_busy':
    !recipe.slot&&!knowsBlueprint(p,id)?'blueprint_required':
    !recipe.slot&&(getForging(p).bagsUsed?.[id]??0)+p.inventory.filter(i=>i.itemId===id).reduce((sum,i)=>sum+i.quantity,0)>=RING_BAGS.limit?'ring_bag_limit':
    p.resources.iron<unitsToMicros(recipe.iron)?'forging_ore_missing':materials.some(m=>m.held<m.quantity)?'forging_material_missing':
      sand&&!sand.valid?'forging_sand_missing':
      p.resources.spiritStone<unitsToMicros(rent)?'forging_rent_missing':recipe.slot&&!addItem(p,recipe.itemId).ok?'inventory_full':null;
  return {recipe,materials,rent,reason,price,sand};
}
export const forgingQuote=(p:PlayerState,intent:ForgingIntent)=>JSON.stringify([FORGING.version,p.sect.currentSectId,getForging(p).rank,intent,
  ...(intent.type==='craft'?[getForgingPlan(p,intent.recipeId)?.price]:[])]);
export function executeForging(p:PlayerState,c:{intent:ForgingIntent;actionId:number;quote:string},seed?:BattleSeed) {
  if(!validForging(p)||!validInventoryState(p)||!forgingIntentSchema.safeParse(c.intent).success||!natural(c.actionId)||c.actionId<1||c.actionId>100000000)
    return rejectAction(p,'invalid_forging_action');
  const s=getForging(p),{intent}=c;
  if(c.actionId===s.actionId&&s.lastReceipt?.quote===c.quote) {
    try{if(JSON.stringify(JSON.parse(c.quote)[3])===JSON.stringify(intent))return succeedAction(p,s.lastReceipt);}catch{/* rejected below */}
  }
  if(c.actionId!==s.actionId+1||c.quote!==forgingQuote(p,intent))return rejectAction(p,'stale_forging_quote');
  if(intent.type==='collect') {
    const job=s.job;
    if(!job || job.instanceId!==intent.instanceId || job.recipeId!==intent.recipeId ||
      !BAG_RECIPES.some(r=>r.id===job.recipeId))return rejectAction(p,'stale_forging_quote');
    if(job.remainingMs>0)return rejectAction(p,'forging_not_ready');
    const added=addItem(p,job.recipeId);
    if(!added.ok)return rejectAction(p,added.reason??'inventory_full');
    const next=added.nextState;
    const receipt:ForgingReceipt={kind:'forging',actionId:c.actionId,quote:c.quote,command:'collect',
      itemId:job.recipeId,instanceId:job.instanceId,rank:s.rank};
    next.forging={...next.forging!,job:null,completedInstanceId:job.instanceId,actionId:c.actionId,lastReceipt:receipt};
    return succeedAction(next,receipt);
  }
  if(!p.sect.currentSectId)return rejectAction(p,'sect_required');
  if(s.job||p.foundry?.job)return rejectAction(p,'forging_busy');
  let next=clonePlayerState(p);
  next.forging={...s,manualRanks:[...s.manualRanks],crafted:Object.fromEntries(Object.entries(s.crafted).map(([k,v])=>[k,[...v]]))};
  const receipt:ForgingReceipt={kind:'forging',actionId:c.actionId,quote:c.quote,command:intent.type,itemId:null,rank:s.rank};
  if(intent.type==='setFurnace') {
    if(intent.furnace==='owned'&&!hasWorkshopTool(p,'forging'))return rejectAction(p,'forging_tool_required');
    next.forging!.furnace=intent.furnace;
  } else if(intent.type==='apprentice') {
    if(s.apprenticed)return rejectAction(p,'forging_already_apprenticed');
    if(!realmEligible(p,'foundation'))return rejectAction(p,'forging_realm_required');
    if(p.realm.realmId!=='yuanying'&&(getAlchemy(p).affinity[p.sect.currentSectId+':forging']??0)<FORGING.giftThreshold)return rejectAction(p,'forging_affinity_required');
    next.forging!.apprenticed=true;
  } else if(intent.type==='buyManual') {
    if(!s.apprenticed)return rejectAction(p,'forging_apprentice_required');
    const offer=FORGING.ranks.find(r=>r.rank===intent.rank)!;
    if(!realmEligible(p,offer.realmId))return rejectAction(p,'forging_realm_required');
    if(s.manualRanks.includes(offer.rank))return rejectAction(p,'forging_manual_known');
    if(p.resources.spiritStone<unitsToMicros(offer.manualPrice))return rejectAction(p,'insufficient_spirit_stone');
    next.resources.spiritStone-=unitsToMicros(offer.manualPrice);next.forging!.manualRanks.push(offer.rank);
  } else if(intent.type==='promote') {
    const promotion=forgingPromotion(p);if(promotion.reason)return rejectAction(p,promotion.reason);
    next.forging!.rank++;receipt.rank=next.forging!.rank;
  } else if(intent.type==='refine') {
    const gear=p.inventory.find(i=>i.instanceId===intent.instanceId)??Object.values(p.equipmentSlots).find(i=>i?.instanceId===intent.instanceId);
    if(!gear?.forgedRolls||gear.locked)return rejectAction(p,'forging_refine_required');
    if(Object.values(gear.forgedRolls).every(n=>n>=PROGRESSION.forgedMaxBp))return rejectAction(p,'forging_refine_max');
    const consumed=consumeProgressionItem(next,'refine_stone',1);if(!consumed.ok)return rejectAction(p,'forging_refine_stone_missing');next=consumed.nextState;
    const target=next.inventory.find(i=>i.instanceId===intent.instanceId)??Object.values(next.equipmentSlots).find(i=>i?.instanceId===intent.instanceId);
    target!.forgedRolls=Object.fromEntries(Object.entries(gear.forgedRolls).map(([id,n])=>[id,Math.min(PROGRESSION.forgedMaxBp,n+PROGRESSION.refineIncreaseBp)]));
    receipt.itemId=gear.itemId;receipt.instanceId=gear.instanceId;
  } else {
    if(!seed||!isValidRngKeyPart(seed.keyLow)||!isValidRngKeyPart(seed.keyHigh))return rejectAction(p,'invalid_seed');
    const plan=getForgingPlan(p,intent.recipeId,intent.sand);if(!plan||plan.reason)return rejectAction(p,plan?.reason??'unknown_recipe');
    if(!!plan.sand !== !!intent.sand)return rejectAction(p,'invalid_forging_action');
    for(const material of [...plan.materials,...(plan.sand?.consumed??[])]) {
      let left=material.quantity;
      for(const item of next.inventory.filter(i=>!i.locked&&i.itemId===material.itemId)) {
        const n=Math.min(left,item.quantity);if(!n)break;
        const removed=removeItem(next,item.instanceId,n);if(!removed.ok)return rejectAction(p,removed.reason);
        next=removed.nextState;left-=n;
      }
    }
    const instanceId=next.inventoryNextId++;
    receipt.instanceId=instanceId;receipt.timed=true;
    const rolls=Object.fromEntries(COMBAT_STAT_IDS.filter(id=>getGearConfig(plan.recipe.itemId)?.statBonuses[id]!==undefined).map((id,i)=>[id,PROGRESSION.forgedMinBp+Math.floor(keyedUniform(seed.keyLow,seed.keyHigh,c.actionId*32+i)*(PROGRESSION.forgedMaxBp-PROGRESSION.forgedMinBp+1))]));
    next.forging!.job={recipeId:plan.recipe.id,instanceId,remainingMs:forgingDurationMs(plan.recipe.id),rolls,
      ...(plan.sand && {soulMix:plan.sand.mix}),
      ...(plan.price.iron.refund && {ironRefund:plan.price.iron.refund}),
      ...(plan.price.rent.refund && {rentRefund:plan.price.rent.refund})};
    next.resources.iron-=unitsToMicros(plan.recipe.iron);next.resources.spiritStone-=unitsToMicros(plan.rent);
    receipt.itemId=plan.recipe.itemId;
  }
  next.forging!.actionId=c.actionId;next.forging!.lastReceipt=receipt;
  return succeedAction(next,receipt);
}

/** Shared authoritative clock; reserve output until it can be placed in the bag. */
export function advanceForgingTime(p:PlayerState,elapsedMs:number):PlayerState {
  if(p.foundry?.job?.remainingMs&&Number.isSafeInteger(elapsedMs)&&elapsedMs>0){
    const job=p.foundry.job;
    return {...p,foundry:{...p.foundry,job:{...job,remainingMs:Math.max(0,job.remainingMs-elapsedMs)}}};
  }
  if(!p.forging?.job)return p;
  if(!Number.isSafeInteger(elapsedMs)||elapsedMs<0)throw new Error('Invalid forging interval');
  if(!p.forging.job.remainingMs && BAG_RECIPES.some(r=>r.id===p.forging!.job!.recipeId))return p;
  const next=clonePlayerState(p);
  const job=next.forging!.job!;
  job.remainingMs=Math.max(0,job.remainingMs-elapsedMs);
  if(job.remainingMs>0)return next;
  const recipe=forgingRecipes.find(r=>r.id===job.recipeId)!;
  // Completion is independent of bag space. A delayed claim cannot replay the refund.
  if (job.ironRefund) next.resources.iron += unitsToMicros(job.ironRefund);
  if (job.rentRefund) next.resources.spiritStone += unitsToMicros(job.rentRefund);
  delete job.ironRefund;
  delete job.rentRefund;
  // Blueprints occupy the furnace until the owner collects the finished bag.
  if(!recipe.slot)return next;
  if(occupiedSlots(next)>=inventoryCapacity(next))return next;
  next.inventory.push({instanceId:job.instanceId,itemId:recipe.itemId,quantity:1,locked:false,enhanceLevel:0,forgedRolls:{...job.rolls},...(job.soulMix && {soulMix:[...job.soulMix]})});
  const key=String(recipe.rank);next.forging!.crafted[key]=[...new Set([...(next.forging!.crafted[key]??[]),recipe.slot])];
  next.forging!.completedInstanceId=job.instanceId;
  next.forging!.job=null;
  return next;
}
