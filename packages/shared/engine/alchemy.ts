import {getGarden} from './garden';
import {crops,GARDEN} from '../config/garden';
import { artifactAlchemy, beginArtifactBatch } from './artifactLife';
import {canViewRealmGoods} from './shopVisibility';
import { vesselBlock, workshopSpiritStoneCost } from './workshopTools';
import data from '../config/alchemy.json';
import type { PlayerState } from '../types/player';
import type { CombatStatId, BattleSeed } from '../types/combat';
import { alchemyIntentSchema, type AlchemyIntent, type AlchemyState, type AlchemyReceipt } from '../types/alchemy';
import { clonePlayerState } from './state';
import { countUnlockedItem, addItem, removeItem } from './inventory';
import { getItemConfig } from './itemConfig';
import { unitsToMicros } from './precision';
import { keyedUniform, isValidRngKeyPart } from './prng';
import { rejectAction, succeedAction, type GameActionResult } from './action';
export const ALCHEMY = data;
export const freshAlchemy = ():AlchemyState => ({version:1,rulesVersion:2,learnedRecipes:[],shopDay:0,dailyPurchases:{},rank:0,apprenticed:false,affinity:{},crafted:{},categories:{},used:{},actionId:0,lastReceipt:null});
/** Development rule cutover: revoke old qualifications, preserve assets, used pills and receipt sequence. */
export function getAlchemy(p:PlayerState):AlchemyState {
 const state=!p.alchemy?freshAlchemy():p.alchemy.rulesVersion===2?p.alchemy:{...p.alchemy,rulesVersion:2 as const,rank:0,apprenticed:false,crafted:{},categories:{},learnedRecipes:[],shopDay:p.sect.dayIndex,dailyPurchases:{}};
 return Object.values(state.affinity).some(value=>value>data.giftThreshold)?{...state,affinity:Object.fromEntries(Object.entries(state.affinity).map(([key,value])=>[key,Math.min(data.giftThreshold,value)]))}:state;
}
export function normalizeAlchemy(p:PlayerState):PlayerState {if(!p.alchemy)return p;const state=getAlchemy(p);return state===p.alchemy?p:{...p,alchemy:state};}
export const alchemyManualId=(id:string)=>data.shop.find(x=>x.recipeId===id)?.recipeId;
export const knowsAlchemyRecipe=(p:PlayerState,id:string)=>getAlchemy(p).learnedRecipes?.includes(alchemyManualId(id)??'')??false;
export const getAlchemyRealmRanks=(p:PlayerState)=>[1,2,3].filter(rank=>data.recipes.some(r=>r.rank===rank&&canViewRealmGoods(p,r.realmId)));
export function getAlchemyShop(p:PlayerState) {
 const a=getAlchemy(p),purchases=a.shopDay===p.sect.dayIndex?a.dailyPurchases??{}:{};
 const attributeUsed=data.shop.filter(x=>data.recipes.find(r=>r.id===x.recipeId)?.category==='attribute').reduce((n,x)=>n+(purchases[x.itemId]??0),0);
 return data.shop.filter(x=>canViewRealmGoods(p,data.recipes.find(r=>r.id===x.recipeId)!.realmId)).map(x=>{const recipe=data.recipes.find(r=>r.id===x.recipeId)!;
  return {...x,recipe,learned:knowsAlchemyRecipe(p,x.recipeId),remaining:Math.max(0,Math.min(x.dailyLimit-(purchases[x.itemId]??0),recipe.category==='attribute'?data.attributeDailyLimit-attributeUsed:Infinity))};});
}
export function getAlchemyPillOffers(p: PlayerState) {
 const a=getAlchemy(p),counts=a.shopDay===p.sect.dayIndex?a.dailyPurchases??{}:{};
 return [
  ...data.pillOnlyShop.filter(x=>canViewRealmGoods(p,x.realmId)&&!getAlchemyShop(p).some(o=>o.itemId===x.itemId)).map(x=>({...x,remaining:Math.max(0,x.dailyLimit-(counts[x.itemId]??0))})),
  ...getAlchemyShop(p).filter(x=>x.recipe.category==='breakthrough'&&x.pillPrice!==null).map(x=>({itemId:x.itemId,realmId:x.recipe.realmId,price:x.pillPrice!,dailyLimit:x.dailyLimit,remaining:x.remaining})),
 ];
}
const natural=(n:unknown):n is number=>typeof n==='number' && Number.isSafeInteger(n) && n>=0;
export function validAlchemy(p:PlayerState) {
 const s=p.alchemy;if(s===undefined)return true;
 if(!s || s.version!==1 || !natural(s.rank) || s.rank>3 || typeof s.apprenticed!=='boolean' || (!s.apprenticed&&s.rank!==0) || !natural(s.actionId))return false;
 for(const record of [s.affinity,s.crafted,s.used])if(!record || typeof record!=='object'||Array.isArray(record)||!Object.values(record).every(natural))return false;
 if(Object.entries(s.used).some(([id,n])=>n>data.attributeLimit || !data.recipes.some(r=>r.itemId===id&&r.category==='attribute')))return false;
 if(!s.categories||typeof s.categories!=='object'||Array.isArray(s.categories)||!Object.values(s.categories).every(v=>Array.isArray(v)&&new Set(v).size===v.length&&v.every(x=>['breakthrough','demon','pet','attribute'].includes(x))))return false;
 if(s.job!=null && (!data.recipes.some(r=>r.id===s.job!.recipeId)||!Array.isArray(s.job.quantities)||s.job.quantities.length<1||s.job.quantities.length>GARDEN.batchLimit||!s.job.quantities.every(q=>natural(q)&&q>=8&&q<=(s.job!.reserve?14:12))||!natural(s.job.elapsedMs)||s.job.elapsedMs>s.job.quantities.length*data.batchDurationMs||!natural(s.job.delivered)||s.job.delivered>=s.job.quantities.length||s.job.delivered>Math.floor(s.job.elapsedMs/data.batchDurationMs)))return false;
 if(s.job?.reserve!==undefined){
  const {reserve,quantities,elapsedMs}=s.job;
  const recipe=data.recipes.find(r=>r.id===s.job!.recipeId)!;
  if(!reserve||!natural(reserve.herb)||reserve.herb>recipe.herb||!natural(reserve.rent)||reserve.rent>recipe.rent||
    !Array.isArray(reserve.rolls)||reserve.rolls.length!==quantities.length||!reserve.rolls.every(n=>natural(n)&&n<10000)||
    !natural(reserve.extra)||reserve.extra>2*quantities.length||!natural(reserve.saved)||reserve.saved>recipe.herb*quantities.length||
    (reserve.paused!==undefined&&(!['herb','rent','bag'].includes(reserve.paused)||!elapsedMs||elapsedMs%data.batchDurationMs!==0||
      elapsedMs>=quantities.length*data.batchDurationMs)))return false;
 }
 if(s.rulesVersion!==undefined && s.rulesVersion!==2)return false;
 if(s.rulesVersion===2 && (!Array.isArray(s.learnedRecipes)||new Set(s.learnedRecipes).size!==s.learnedRecipes.length||s.learnedRecipes.some(id=>!data.shop.some(x=>x.recipeId===id))||!natural(s.shopDay)||!s.dailyPurchases||typeof s.dailyPurchases!=='object'||Array.isArray(s.dailyPurchases)||Object.entries(s.dailyPurchases).some(([id,n])=>!natural(n)||(!data.shop.some(x=>x.itemId===id&&x.pillPrice!==null&&n<=x.dailyLimit)&&!data.pillOnlyShop.some(x=>x.itemId===id&&n<=x.dailyLimit)))))return false;
 if(s.rulesVersion===2 && data.shop.filter(x=>data.recipes.find(r=>r.id===x.recipeId)?.category==='attribute').reduce((n,x)=>n+(s.dailyPurchases?.[x.itemId]??0),0)>data.attributeDailyLimit)return false;
 return s.lastReceipt===null ? s.actionId===0 : s.lastReceipt.kind==='alchemy'&&s.lastReceipt.actionId===s.actionId&&typeof s.lastReceipt.quote==='string'&&natural(s.lastReceipt.batches)&&natural(s.lastReceipt.quantity)&&(s.lastReceipt.returnedQuantity===undefined||natural(s.lastReceipt.returnedQuantity));
}
export function alchemyBonuses(p:PlayerState) {
 const result:Partial<Record<CombatStatId,number>>={};
 for(const r of data.recipes)if(r.category==='attribute') { const key=r.stat as CombatStatId; result[key]=(result[key]??0)+(p.alchemy?.used[r.itemId]??0)*r.increment; }
 return result;
}
export const dewRecipe=(id:string)=>data.recipes.some(r=>r.id===id);
export function gardenHerbChoices(p:PlayerState,id:string){
 const stock=getGarden(p).stock;
 return (Object.keys(crops) as (keyof typeof crops)[]).filter(k=>stock[k]>0&&(!id.endsWith('_pet')||k==='blood'));
}
export function getAlchemyPlan(p:PlayerState,id:string,dew?:import('../types/estate').Dew) {
 if(dew&&(!dewRecipe(id)||!gardenHerbChoices(p,id).includes(dew)))return null;
 const recipe=data.recipes.find(r=>r.id===id);if(!recipe)return null;
 const a=getAlchemy(p),materials=Object.entries(recipe.materials).filter((entry):entry is [string,number]=>typeof entry[1]==='number').map(([itemId,quantity])=>({itemId,quantity,held:countUnlockedItem(p,itemId)}));
 if(dew)for(const m of materials){
   if(m.itemId.startsWith('lingcao_'))m.quantity-=crops[dew].grass;
   if(m.itemId.startsWith('jingpo_'))m.quantity-=crops[dew].essence;
   if(m.itemId.startsWith('yaorou_'))m.quantity-=GARDEN.beastMeatSaved;
 }
 const rent=workshopSpiritStoneCost(p,'alchemy',recipe.rent);
 const bonus=artifactAlchemy(p,recipe.herb);
 const reason=a.job?'alchemy_busy':!p.sect.currentSectId?'sect_required':!canViewRealmGoods(p,recipe.realmId)?'alchemy_realm_required':a.rank<recipe.rank?'alchemy_rank_required':!knowsAlchemyRecipe(p,id)?'alchemy_recipe_required':vesselBlock(p,'alchemy',recipe.realmId)??(p.resources.herb<unitsToMicros(bonus.herb.paid)?'alchemy_herb_missing':p.resources.spiritStone<unitsToMicros(rent)?'alchemy_rent_missing':materials.some(m=>m.held<m.quantity)?'alchemy_material_missing':!addItem(p,recipe.itemId,bonus.max).ok?'inventory_full':null);
 const max=Math.max(0,Math.min(dew?Math.min(GARDEN.batchLimit,getGarden(p).stock[dew]):1,Math.floor(p.resources.herb/unitsToMicros(bonus.herb.paid)),Math.floor(p.resources.spiritStone/unitsToMicros(rent)),...materials.map(m=>Math.floor(m.held/m.quantity))));
 return {recipe,materials,reason,max,rent,bonus};
}
export const alchemyQuote=(p:PlayerState,intent:AlchemyIntent)=>JSON.stringify([data.rulesVersion,p.sect.currentSectId,getAlchemy(p).rank,intent,data.priceVersion,
 ...(intent.type==='craft'?[getAlchemyPlan(p,intent.recipeId)?.bonus,getAlchemyPlan(p,intent.recipeId)?.rent]:[])]);
export function alchemyPromotion(p:PlayerState) {
 const s=getAlchemy(p),rank=s.rank,required=data.promotionCounts[rank]??0,categoryRequired=data.promotionCategories[rank]??0;
 return {nextRank:rank+1,count:s.crafted[String(rank)]??0,required,categories:s.categories[String(rank)]?.length??0,categoryRequired,ready:s.apprenticed&&rank<3&&(s.crafted[String(rank)]??0)>=required&&(s.categories[String(rank)]?.length??0)>=categoryRequired};
}
export const ALCHEMY_EXAM = [
 {question:'一炉投十份药，至少可收几颗？',choices:['十颗','八颗','没有保底'],answer:1},
 {question:'炼制二品丹药，应借哪一档地火？',choices:['任意地火','一品地火','二品地火'],answer:2},
 {question:'开炉前应如何处理珍藏的锁定药材？',choices:['锁定药材不可直接消耗','自动解除锁定','优先消耗锁定药材'],answer:0},
];
export function executeAlchemy(p:PlayerState,command:{intent:AlchemyIntent;actionId:number;quote:string},seed:BattleSeed):GameActionResult<AlchemyReceipt> {
 if(!validAlchemy(p)||!alchemyIntentSchema.safeParse(command.intent).success||!natural(command.actionId)||command.actionId<1||command.actionId>100000000||!isValidRngKeyPart(seed.keyLow)||!isValidRngKeyPart(seed.keyHigh))return rejectAction(p,'invalid_alchemy_action');
 const a=getAlchemy(p),{intent}=command;
 if(command.actionId===a.actionId&&a.lastReceipt?.quote===command.quote) {
  try { if(JSON.stringify(JSON.parse(command.quote)[3])===JSON.stringify(intent))return succeedAction(p,a.lastReceipt); } catch { /* malformed quotes are rejected below */ }
 }
 if(command.actionId!==a.actionId+1||command.quote!==alchemyQuote(p,intent))return rejectAction(p,'stale_alchemy_quote');
 if(!p.sect.currentSectId&&intent.type!=='collect'&&!(intent.type==='buyPill'&&intent.itemId==='alchemy_foundation_demon'&&p.realm.realmId==='qi'))return rejectAction(p,'sect_required');
 let next=clonePlayerState(p);next.alchemy=JSON.parse(JSON.stringify(a)) as AlchemyState;
 const receipt:AlchemyReceipt={kind:'alchemy',actionId:command.actionId,quote:command.quote,command:intent.type,batches:0,quantity:0,itemId:null,stopReason:null};
 if(intent.type==='collect') {
  const job=a.job;
  if(!job || job.elapsedMs<(job.delivered+1)*data.batchDurationMs)return rejectAction(p,'alchemy_not_ready');
  const recipe=data.recipes.find(r=>r.id===job.recipeId)!;
  const quantity=job.quantities[job.delivered];
  const added=addItem(next,recipe.itemId,quantity);
  if(!added.ok)return rejectAction(p,added.reason);
  next=added.nextState;
  const state=next.alchemy!,rank=String(recipe.rank);
  if(++state.job!.delivered===job.quantities.length)state.job=null;
  state.crafted[rank]=(state.crafted[rank]??0)+quantity;
  state.categories[rank]=[...new Set([...(state.categories[rank]??[]),recipe.category])];
  receipt.batches=1;receipt.itemId=recipe.itemId;receipt.quantity=quantity;
 } else if(intent.type==='gift'||intent.type==='giftBatch') {
  if(!canViewRealmGoods(p,'foundation'))return rejectAction(p,'alchemy_foundation_required');
  const items=intent.type==='gift'?[intent]:intent.items;
  if(new Set(items.map(item=>item.instanceId)).size!==items.length)return rejectAction(p,'invalid_alchemy_gift');
  for(const item of items) {
   const entry=p.inventory.find(i=>i.instanceId===item.instanceId),def=entry&&getItemConfig(entry.itemId);
   if(!entry||!def||entry.locked||entry.enhanceLevel>0||entry.quantity<item.quantity||def.sellPrice<=0||Object.values(p.equipmentSlots).some(i=>i?.instanceId===entry.instanceId))return rejectAction(p,'invalid_alchemy_gift');
  }
  const plan=getAlchemyGiftPlan(p,intent.profession,items);
  for(const item of plan.accepted) {
   const removed=removeItem(next,item.instanceId,item.quantity);
   if(!removed.ok)return rejectAction(p,removed.reason);
   next=removed.nextState;
  }
  const key=p.sect.currentSectId+':'+intent.profession;
  next.alchemy!.affinity[key]=Math.min(data.giftThreshold,(a.affinity[key]??0)+plan.value);
  receipt.quantity=plan.accepted.reduce((sum,item)=>sum+item.quantity,0);
  receipt.returnedQuantity=plan.returnedQuantity;
 } else if(intent.type==='buyManual') {
  const offer=getAlchemyShop(p).find(x=>x.recipeId===intent.recipeId);
  if(!offer)return rejectAction(p,'unknown_recipe');
  if(offer.learned)return rejectAction(p,'alchemy_recipe_known');
  if(p.resources.spiritStone<unitsToMicros(offer.manualPrice))return rejectAction(p,'insufficient_spirit_stone');
  next.resources.spiritStone-=unitsToMicros(offer.manualPrice);
  next.alchemy!.learnedRecipes=[...(a.learnedRecipes??[]),offer.recipeId];receipt.quantity=1;
 } else if(intent.type==='buyPill') {
  const normal=getAlchemyShop(p).find(x=>x.itemId===intent.itemId);
  const extra=data.pillOnlyShop.find(x=>x.itemId===intent.itemId&&canViewRealmGoods(p,x.realmId));
  const aCount=a.shopDay===p.sect.dayIndex?a.dailyPurchases?.[intent.itemId]??0:0;
  const offer=normal??(extra?{...extra,pillPrice:extra.price,remaining:Math.max(0,extra.dailyLimit-aCount)}:undefined);
  if(!offer||offer.pillPrice===null)return rejectAction(p,'alchemy_not_for_sale');
  if(intent.quantity>offer.remaining)return rejectAction(p,'alchemy_daily_limit');
  const cost=unitsToMicros(offer.pillPrice*intent.quantity);
  if(p.resources.spiritStone<cost)return rejectAction(p,'insufficient_spirit_stone');
  const added=addItem(next,offer.itemId,intent.quantity);if(!added.ok)return rejectAction(p,added.reason);
  next=added.nextState;next.resources.spiritStone-=cost;
  next.alchemy!.dailyPurchases={...(a.shopDay===p.sect.dayIndex?a.dailyPurchases:{}),[offer.itemId]:(a.shopDay===p.sect.dayIndex?a.dailyPurchases?.[offer.itemId]??0:0)+intent.quantity};next.alchemy!.shopDay=p.sect.dayIndex;
  receipt.itemId=offer.itemId;receipt.quantity=intent.quantity;
 } else if(intent.type==='apprentice') {
  if(!canViewRealmGoods(p,'foundation'))return rejectAction(p,'alchemy_foundation_required');
  if(a.apprenticed)return rejectAction(p,'alchemy_already_apprenticed');
  if(p.realm.realmId!=='yuanying'&&(a.affinity[p.sect.currentSectId+':alchemy']??0)<data.giftThreshold)return rejectAction(p,'alchemy_affinity_required');
  next.alchemy!.apprenticed=true;
 } else if(intent.type==='examine') {
  if(!alchemyPromotion(p).ready)return rejectAction(p,'alchemy_exam_required');
  if(intent.answers.some((answer,i)=>answer!==ALCHEMY_EXAM[i].answer))return rejectAction(p,'alchemy_exam_failed');
  next.alchemy!.rank++;
 } else {
  if(a.job)return rejectAction(p,'alchemy_busy');
  const quantities:number[]=[],rolls:number[]=[];
  if(intent.dew?(getGarden(p).stock[intent.dew]??0)<intent.batches:intent.batches!==1)return rejectAction(p,'invalid_alchemy_action');
  const initial=getAlchemyPlan(p,intent.recipeId,intent.dew);
  if(!initial)return rejectAction(p,'unknown_recipe');
  for(let i=0;i<intent.batches;i++) {
   const plan=getAlchemyPlan(next,intent.recipeId,intent.dew);
   if(!plan||plan.reason){if(!receipt.batches)return rejectAction(p,plan?.reason??'unknown_recipe');receipt.stopReason=plan?.reason??'unknown_recipe';break;}
   const {recipe}=plan;
   for(const m of plan.materials){let left=m.quantity;for(const stack of next.inventory.filter(e=>e.itemId===m.itemId&&!e.locked)){const n=Math.min(left,stack.quantity);if(n){const removed=removeItem(next,stack.instanceId,n);if(!removed.ok)return rejectAction(p,removed.reason);next=removed.nextState;left-=n;}if(!left)break;}}
   next.resources.herb-=unitsToMicros(plan.bonus.herb.paid);next.resources.spiritStone-=unitsToMicros(plan.rent);
   const roll=keyedUniform(seed.keyLow,seed.keyHigh,command.actionId*32+i)*100;
   let cumulative=0,quantity=12;for(let n=0;n<data.yieldWeights.length;n++){cumulative+=data.yieldWeights[n];if(roll<cumulative){quantity=8+n;break;}}
   quantities.push(quantity);
   // Independent lane. Reserve the original result, snapshot the equipment only at ignition.
   rolls.push(Math.floor(keyedUniform(seed.keyLow,seed.keyHigh,3200000032+(command.actionId-1)%30000000*32+i)*10000));
   receipt.batches++;receipt.itemId=recipe.itemId;
  }
  if(intent.dew){
   if(next.estate!.garden)next.estate!.garden.stock[intent.dew]-=receipt.batches;
   else next.estate!.dew=null;
   next.estate!.revision++;
  }
  const extra=beginArtifactBatch(next,initial.bonus,rolls[0]);
  quantities[0]+=extra;
  next.alchemy!.job={recipeId:intent.recipeId,quantities,elapsedMs:0,delivered:0,
   reserve:{herb:initial.bonus.herb.paid,rent:initial.rent,rolls,extra,saved:initial.bonus.herb.saved}};
 }
 next.alchemy!.actionId=command.actionId;next.alchemy!.lastReceipt=receipt;
 return succeedAction(next,receipt);
}
export function consumeAttributePill(p:PlayerState,instanceId:number,quantity=1) {
 if(!Number.isSafeInteger(quantity)||quantity<1)return rejectAction(p,'invalid_quantity');
 const item=p.inventory.find(i=>i.instanceId===instanceId),recipe=item&&data.recipes.find(r=>r.itemId===item.itemId&&r.category==='attribute');
 if(!item||!recipe||item.locked)return rejectAction(p,'invalid_attribute_pill');
 if(['mortal','body','qi','foundation','jindan','yuanying'].indexOf(p.realm.realmId)<['mortal','body','qi','foundation','jindan','yuanying'].indexOf(recipe.realmId))return rejectAction(p,'pill_realm_required');
 const a=getAlchemy(p);if((a.used[item.itemId]??0)+quantity>data.attributeLimit)return rejectAction(p,'attribute_pill_limit');
 const removed=removeItem(p,instanceId,quantity);if(!removed.ok)return removed;
 const next=removed.nextState;next.alchemy={...a,used:{...a.used,[item.itemId]:(a.used[item.itemId]??0)+quantity}};
 return succeedAction(next,{itemId:item.itemId,quantity,increment:recipe.increment*quantity,stat:recipe.stat,patterned:false,multiplier:1});
}

/** Whole gifts are accepted in selection order, stopping at the recognition threshold. */
export function getAlchemyGiftPlan(p:PlayerState,profession:'alchemy'|'forging',items:ReadonlyArray<{instanceId:number;quantity:number}>) {
 let remaining=Math.max(0,data.giftThreshold-(getAlchemy(p).affinity[`${p.sect.currentSectId}:${profession}`]??0)),value=0,returnedQuantity=0;
 const accepted:Array<{instanceId:number;quantity:number}>=[];
 for(const item of items) {
  const entry=p.inventory.find(i=>i.instanceId===item.instanceId),price=entry?getItemConfig(entry.itemId)?.sellPrice??0:0;
  const quantity=price>0?Math.min(item.quantity,Math.ceil(remaining/price)):0;
  const gain=Math.min(remaining,price*quantity);
  if(quantity>0)accepted.push({instanceId:item.instanceId,quantity});
  value+=gain;remaining-=gain;returnedQuantity+=item.quantity-quantity;
 }
 return {accepted,value,returnedQuantity};
}
/** Settled by the shared clock, never by a UI timer. Full bags keep completed pills in the furnace. */
export function advanceAlchemyTime(p:PlayerState,elapsedMs:number):PlayerState {
 if(!p.alchemy?.job)return p;
 if(!Number.isSafeInteger(elapsedMs)||elapsedMs<0)throw new Error('Invalid alchemy interval');
 let next=clonePlayerState(p);
 const first=next.alchemy!.job!,recipe=data.recipes.find(r=>r.id===first.recipeId)!;
 const duration=data.batchDurationMs,total=first.quantities.length;
 const until=Math.min(total*duration,first.elapsedMs+Math.min(elapsedMs,86400000));
 // The original transaction reserves all materials. Re-price just the difference at
 // each furnace boundary. Never re-roll an already started or undelivered furnace.
 while(next.alchemy!.job) {
  const job=next.alchemy!.job;
  const prior=Math.floor(job.elapsedMs/duration);
  const finished=job.reserve?.paused ? prior : Math.min(prior+1,Math.floor(until/duration));
  job.elapsedMs=finished>prior || job.reserve?.paused ? finished*duration : until;
  // Only a collect action delivers pills. Previously paid queues retain their original rolls.
  if(finished===total)break;
  const r=job.reserve;
  if(finished===prior&&!r?.paused)break;
  if(r) {
   const bonus=artifactAlchemy(next,recipe.herb);
   const herbs=unitsToMicros(bonus.herb.paid-r.herb);
   const rent=unitsToMicros(workshopSpiritStoneCost(next,'alchemy',recipe.rent)-r.rent);
   if(next.resources.herb<herbs){r.paused='herb';break;}
   if(next.resources.spiritStone<rent){r.paused='rent';break;}
   if(!addItem(next,recipe.itemId,bonus.max).ok){r.paused='bag';break;}
   delete r.paused;
   next.resources.herb-=herbs;
   next.resources.spiritStone-=rent;
   const extra=beginArtifactBatch(next,bonus,r.rolls[finished]);
   r.extra+=extra;
   r.saved+=bonus.herb.saved;
   job.quantities[finished]+=extra;
  }
  if(job.elapsedMs===until)break;
 }
 return next;
}
