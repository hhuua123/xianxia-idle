import { eyeValue } from './spiritEyeRules';
import {AUCTION_PRIVILEGES,RENOWN} from '../config/renown';
import {puppetRules} from '../config/puppet';
import {getPuppet} from './puppet';
import type {PlayerState} from '../types/player';
import type {BattleSeed} from '../types/combat';
import {type AuctionBook,type AuctionIntent,type AuctionLot,nextBid,directPrice,auctionPrice} from '../types/auction';
import {earthheart} from '../types/estate';
import {getAlchemy,getAlchemyShop,knowsAlchemyRecipe} from './alchemy';
import {canViewRealmGoods} from './shopVisibility';
import {getItemConfig} from './itemConfig';
import {FORGING,getForging} from './forging';
import {ARTIFACT_REALM_IDS,dailyRealmState,SECRET_REALM_DAILY} from './secretRealms';
import {keyedUniform} from './prng';
import {addItem} from './inventory';
import {unitsToMicros} from './precision';
import {moduleUnlocked} from './guide';

import { BAG_RECIPES, knowsBlueprint } from './forging';
const interest:Record<AuctionLot['kind'],number[]>={
  炼器图纸:[5,7,8,3,2],炼器心得:[8,5,7,6,3],丹方:[7,2,1,4,0],装备:[5,6,0,1,8],灵兽精血:[0,1,3,6,7],
  灵材:[0,4,2,3,5],法宝材料:[8,7,1,2,4],洞府信物:[0,1,8,2,5],机关图谱:[5,8,1,4,2],破境丹:[2,5,4,7,8],
};
export const auctionSeats=(lot:AuctionLot)=>interest[lot.kind];
export function auctionQuote(l:AuctionLot,p?:PlayerState) {
 const discount=l.paid ? l.settledDiscount??0 : p ? eyeValue(p,'auction') : 0;
 const next=nextBid(l,discount),buy=directPrice(l,discount);
 const at=(units:number)=>auctionPrice(l.step*units,discount);
 const lead=at(7+2*l.bidders.length);
 return {discount,buy,next,lead,increment:next-lead,ceiling:at(20),at,
   estimate:l.paid || (l.bidders.length===2?buy:next)};
}
export const auctionCost=(l:AuctionLot,p?:PlayerState)=>auctionQuote(l,p).estimate;
export function auctionName(l:AuctionLot,p:PlayerState){
 if(l.kind==='机关图谱')return puppetRules.drawing.name;
 if(l.kind==='炼器图纸')return getItemConfig(l.id)!.name+'图纸';
 if(l.kind==='炼器心得')return FORGING.ranks.find(r=>r.rank===Number(l.id))?.manualName??l.kind;
 if(l.kind==='丹方')return (getAlchemyShop(p).find(a=>a.recipeId===l.id)?.recipe.name??'丹药')+'方';
 return l.kind==='洞府信物'?'聚灵地母石':getItemConfig(l.id)?.name??l.id;
}
function make(day:number,kind:AuctionLot['kind'],id:string,step:number,qty=1):AuctionLot{
 return {day,kind,id,step,qty,bidders:interest[kind].slice(0,2),star:false,paid:0,status:'open'};
}
const stone=(day:number)=>make(day,'洞府信物','earthheart',earthheart.step);
const eligible=(p:PlayerState)=>p.estate?.rank===1&&!p.estate.paid;
const hasStone=(b:AuctionBook)=>!!b.reserve||b.lots.some(l=>l.id==='earthheart');
export function auctionBenefits(p:PlayerState){
 const rights = {preview:false,vip:false,category:false,rare:false,exact:false,master:false};
 for(const {id,at} of AUCTION_PRIVILEGES) rights[id]=p.reputation>=at;
 return rights;
}
function missingBenefits(b:AuctionBook,p:PlayerState){
 const rights=auctionBenefits(p);
 return rights.preview&&!b.preview||rights.vip&&!b.vip||rights.rare&&!b.rare;
}
export function needsAuction(p:PlayerState){
 const b=p.estate?.auction;
 return !b||b.day!==p.sect.dayIndex||missingBenefits(b,p)||eligible(p)&&!hasStone(b)||!b.drawing&&getPuppet(p).drawing==='missing';
}
function passLot(b:AuctionBook,l:AuctionLot,p:PlayerState){
 if(l.id==='earthheart'){
   l.status='held';l.spend??=Array.from({length:9},(_,id)=>auctionSpend(b,id));
 }else{
   const {lead,discount}=auctionQuote(l,p);
   l.status='passed';l.paid=lead;
   if(discount)l.settledDiscount=discount;
 }
}
// The catalogue contains only lots the character is currently entitled to buy.
// Never generate hidden bids or future prices on the client.
function availableLots(p:PlayerState,day:number,random:(i:number)=>number,all:boolean){
 const grade=canViewRealmGoods(p,'yuanying')?4:canViewRealmGoods(p,'jindan')?3:2;
 const candidates:AuctionLot[]=[];
 function item(kind:AuctionLot['kind'],id:string,step:number,qty=1){
   const cfg=getItemConfig(id);
   if(cfg)candidates.push(make(day,kind,id,Math.max(step,Math.ceil((cfg.sellPrice*qty+1)/10)),qty));
 }
 const pets=p.pets?.owned.filter(pet=>pet.v3)??[];
 if(pets.length&&moduleUnlocked(p,'beasts')){
   const species=all?[...new Set(pets.map(p=>p.speciesId))]:[pets[Math.floor(random(2)*pets.length)].speciesId];
   for(const id of species)item('灵兽精血','pet_blood_'+id+'_wisp',16,3);
 }
 const parts=['armor','weapon','helm','boots','ring','necklace'];
 const part=Math.floor(random(3)*parts.length);
 for(const offset of all?[0,1,2,3,4,5]:[0,1])item('装备','starter_'+grade+'_'+parts[(part+offset)%parts.length],grade*20+5);
 const books=getAlchemyShop(p).filter(x=>!x.learned&&x.manualPrice>0);
 if(books.length&&moduleUnlocked(p,'sect')){
   for(const book of all?books:[books[Math.floor(random(4)*books.length)]])
     candidates.push(make(day,'丹方',book.recipeId,Math.floor(book.manualPrice/20)));
 }
 const forge=getForging(p);
 const manual=FORGING.ranks.find(r=>canViewRealmGoods(p,r.realmId)&&!forge.manualRanks.includes(r.rank));
 if(p.sect.currentSectId&&forge.apprenticed&&manual)candidates.push(make(day,'炼器心得',String(manual.rank),manual.manualPrice/20));
 for(const r of BAG_RECIPES){
   if(canViewRealmGoods(p,r.realmId) && !knowsBlueprint(p,r.id) && !p.inventory.some(i=>i.itemId===r.planId))
     candidates.push(make(day,'炼器图纸',r.id,r.step));
 }
 const {cleared,best}=dailyRealmState(p);
 const sources=ARTIFACT_REALM_IDS.filter(id=>Math.max(cleared[id]??0,best?.[id]??0)>=3);
 if(grade>=3&&sources.length&&day-(p.estate?.auction?.iceDay??-7)>=7){
   for(const source of all?sources:[sources[Math.floor(random(5)*sources.length)]])
     item('法宝材料',SECRET_REALM_DAILY.realms.find(r=>r.id===source)!.material3,48);
 }
 for(const id of ['lingcao','jingpo','yaorou'])item('灵材',id+'_'+grade,grade*12,id==='lingcao'?3:1);
 return candidates;
}
export function auctionCatalogue(p:PlayerState){
 return availableLots(p,p.sect.dayIndex+1,()=>0,true);
}
function specialLots(p:PlayerState,b:AuctionBook,seed:BattleSeed,request?:AuctionBook['request']){
 const rights=auctionBenefits(p);
 const random=(n:number)=>keyedUniform(seed.keyLow,seed.keyHigh,b.day*100+n);
 const pick=(list:AuctionLot[],n:number)=>list[Math.floor(random(n)*list.length)];
 const hold=(l:AuctionLot,n:number):AuctionLot=>({...l,status:'held',eager:random(n)<.5});
 if(rights.preview&&!b.preview){
   const materials=auctionCatalogue(p).filter(l=>l.kind==='灵材');
   b.preview=pick(materials,50);
 }
 const available=availableLots(p,b.day,()=>0,true).filter(l=>!b.lots.some(x=>x.id===l.id||x.kind==='法宝材料'&&l.kind===x.kind));
 if(rights.vip&&!b.vip){
   const targets=available.filter(l=>request?.kind===l.kind&&(!request.id||l.id===request.id));
   const preferred=rights.master?available.filter(l=>l.kind!=='装备'&&l.kind!=='灵材'):[];
   b.vip=hold(pick(targets.length?targets:preferred.length?preferred:available,51),52);
 }
 if(rights.rare&&!b.rare){
   const grade=canViewRealmGoods(p,'yuanying')?4:canViewRealmGoods(p,'jindan')?3:2;
   const id='pojing_pill_'+grade;
   const step=Math.max(grade*RENOWN.rareAuctionStepPerGrade,Math.ceil((getItemConfig(id)!.sellPrice+1)/10));
   b.rare=hold(make(b.day,'破境丹',id,step),53);
 }
 return b;
}
function prepare(p:PlayerState,seed:BattleSeed):AuctionBook{
 const day=p.sect.dayIndex,old=p.estate?.auction;
 const drawing:AuctionLot|undefined=getPuppet(p).drawing==='missing'
   ? old?.drawing??{...make(day,'机关图谱','artisan',puppetRules.drawing.step),status:'held',spend:Array(9).fill(0)}
   :undefined;
 if(old?.day===day){
   if(drawing)old.drawing=drawing;
   if(eligible(p)&&!hasStone(old))old.reserve={...stone(day),status:'held',spend:Array(9).fill(0)};
   return specialLots(p,old,seed);
 }
 const reserve=old?.reserve?.status==='held'?old.reserve:old?.lots.find(l=>l.id==='earthheart'&&l.status!=='sold');
 if(old&&reserve)passLot(old,reserve,p);
 const random=(n:number)=>keyedUniform(seed.keyLow,seed.keyHigh,day*100+n);
 const candidates=availableLots(p,day,random,false);
 // A weekly material may occupy only one slot, including the VIP lot.
 const wish=old?.request;
 if(wish?.kind==='法宝材料'&&wish.id){
   const slot=candidates.findIndex(l=>l.kind===wish.kind);
   if(slot>=0){
     const match=availableLots(p,day,random,true).find(l=>l.kind===wish.kind&&l.id===wish.id);
     if(match)candidates[slot]=match;
   }
 }
 const promised=old?.preview?.day===day?old.preview:undefined;

 // A preview guarantees this one lot. A requested lot can be in the ordinary
 // catalogue too. Never duplicate a unique blueprint or a weekly material.
 const score=candidates.map((l,i)=>({l,priority:random(10+i)+(old?.lots.some(x=>x.id===l.id)?1:0)}));
 score.sort((a,b)=>a.priority-b.priority);
 const draw=random(1),size=draw<.25?3:draw<.65?4:draw<.9?5:6;
 const key=eligible(p)&&!reserve;
 const lots:AuctionLot[]=promised?[promised]:[];
 for(const {l} of score){
   if(lots.length===size-Number(key))break;
   if(lots.some(x=>x.id===l.id))continue;
   if(lots.filter(x=>x.kind===l.kind).length<2)lots.push(l);
 }
 if(key)lots.push(stone(day));
 lots.forEach((lot,i)=>{lot.eager=random(30+i)<.5;});
 return specialLots(p,{day,lots,...(wish?{request:wish}:{}),...(drawing?{drawing}:{}),...(reserve?{reserve:{...reserve,status:'held'}}:{}),...(old?.iceDay===undefined?{}:{iceDay:old.iceDay})},seed,wish);
}
export function auctionSpend(b:AuctionBook,id:number){
 return [...b.lots,...(b.vip?[b.vip]:[]),...(b.rare?[b.rare]:[])].reduce((n,l)=>n+(l.status==='passed'&&l.bidders.at(-1)===id?l.paid:0),0);
}
// Hidden willingness is derived only on the server. A retained lot keeps its
// original day and the price already reached, even after the public sale ends.
function rival(b:AuctionBook,l:AuctionLot,seed:BattleSeed,discount:number){
 // 跟价意愿仍按原价阶梯与折后心理上限比较，避免同步下调门槛抵消灵目的劝退效果。
 const ask=nextBid(l)+l.step;
 if(ask>20*l.step)return;
 const seats=auctionSeats(l);
 const offset=l.bidders.length;
 for(let i=0;i<seats.length;i++){
   const id=seats[(offset+i)%seats.length];
   const spent=l.spend?.[id]??auctionSpend(b,id);
   const roll=keyedUniform(seed.keyLow,seed.keyHigh,l.day*1000+(l.id==='earthheart'?90:l.id==='artisan'?80:l===b.vip?60:l===b.rare?70:b.lots.indexOf(l)*10)+id);
   const cap=l.step*(11+Math.floor(roll*(id===seats[2]?(l.eager?11:7):id===seats[1]?(l.eager?8:5):4)));
   if(ask<=cap*(100-discount)/100-spent)return id;
 }
}
export function runAuction(next:PlayerState,a:AuctionIntent,seed:BattleSeed):PlayerState|string{
 const s=next.estate!,b=s.auction;
 if(!canViewRealmGoods(next,'foundation')||!moduleUnlocked(next,'market')||a.day!==next.sect.dayIndex)return 'auction_closed';
 if(a.op!=='wish'&&a.request)return 'auction_changed';
 if(a.op==='open'){
   if(!needsAuction(next))return 'auction_changed';
   s.auction=prepare(next,seed);return next;
 }
 if(!b||b.day!==a.day)return 'auction_changed';
 const rights=auctionBenefits(next);
 if(a.op==='wish'){
   if(!rights.category||a.index!==0||a.price!==0||(!rights.exact&&a.request?.id))return 'auction_locked';
   if(a.request){
     const request=a.request;
     if(!auctionCatalogue(next).some(l=>l.kind===request.kind&&(!request.id||request.id===l.id)))return 'auction_changed';
     b.request=request;
   }else delete b.request;
   return next;
 }
 if((a.index===8&&!rights.vip)||(a.index===9&&!rights.rare))return 'auction_locked';
 const l=a.index===9?b.rare:a.index===8?b.vip:a.index===7?b.drawing:a.index===6?b.reserve:b.lots[a.index];
 if(!l||!['held','open'].includes(l.status)||l.id==='earthheart'&&!eligible(next))return 'auction_changed';
 if(l.kind==='机关图谱'&&(getPuppet(next).drawing!=='missing'||a.op==='skip'))return 'auction_changed';
 if(a.op==='star'){l.star=!l.star;return next;}
 if(l.status==='open'&&b.lots.find(x=>x.status==='open')!==l)return 'auction_order';
 const quote=auctionQuote(l,next);
 const cost=a.op==='buy'?quote.buy:quote.next;
 if(a.price!==cost)return 'auction_changed';
 if(a.op==='batch'){
   if(l.status!=='open'||l.star)return 'auction_changed';
   for(const entry of b.lots.slice(a.index)){
     if(entry.status!=='open'||entry.star)break;
     passLot(b,entry,next);
   }
   return next;
 }
 if(a.op==='skip'){
   passLot(b,l,next);
   return next;
 }
 if(a.op==='buy'&&l.bidders.length!==2)return 'auction_changed';
 if(next.resources.spiritStone<unitsToMicros(cost))return 'insufficient_spirit_stone';
 const recipe=l.kind==='炼器图纸'?BAG_RECIPES.find(r=>r.id===l.id):undefined;
 if(l.kind==='炼器图纸'&&(!recipe || !canViewRealmGoods(next,recipe.realmId) ||
    knowsBlueprint(next,l.id) || next.inventory.some(i=>i.itemId===recipe.planId)))return 'forging_manual_unavailable';
 if(l.kind==='丹方'&&knowsAlchemyRecipe(next,l.id))return 'alchemy_recipe_known';
 if(l.kind==='炼器心得'&&(!next.sect.currentSectId||!next.forging?.apprenticed||next.forging.manualRanks.includes(Number(l.id))))return 'forging_manual_unavailable';
 if(a.op==='bid'){
   const who=rival(b,l,seed,quote.discount);
   if(who!==undefined){l.bidders.push(who);return next;}
 }
 l.status='sold';l.paid=cost;
 if(quote.discount)l.settledDiscount=quote.discount;
 next.resources.spiritStone-=unitsToMicros(cost);
 if(l.id==='earthheart'){s.paid=cost;s.outbid=null;}
 else if(l.kind==='机关图谱'||recipe){
   const itemId=recipe?.planId??puppetRules.drawing.itemId;
   if(next.inventory.some(i=>i.itemId===itemId))return 'auction_changed';
   const added=addItem(next,itemId);
   if(!added.ok)return added.reason??'inventory_full';
   if(l.kind==='机关图谱')added.nextState.estate!.puppet={...getPuppet(added.nextState),drawing:'owned'};
   return added.nextState;
 }
 else if(l.kind==='炼器心得'){
   next.forging={...next.forging!,manualRanks:[...next.forging!.manualRanks,Number(l.id)]};
 }
 else if(l.kind==='丹方'){
   const al=getAlchemy(next);
   next.alchemy={...al,learnedRecipes:[...(al.learnedRecipes??[]),l.id]};
 }else{
   if(l.kind==='法宝材料')b.iceDay=b.day;
   const added=addItem(next,l.id,l.qty);
   if(!added.ok)return added.reason??'inventory_full';
   return added.nextState;
 }
 return next;
}
