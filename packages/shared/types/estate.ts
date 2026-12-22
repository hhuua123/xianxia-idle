import {soulSchema,soulIntent} from './soul';
import {visitIntent,visitorBook} from './visitors';
import {puppetIntent,puppetSchema} from './puppet';
import {auctionIntent,auctionBook,auctionPrice} from './auction';
import {SPIRIT_POOL} from '../engine/spiritEyeRules';
import {z} from 'zod';

export const estates = [
  {name:'山野茅舍',realm:'',level:1,array:1,wood:0,iron:0,herb:0},
  {name:'清幽小院',realm:'qi',level:3,array:2,wood:300,iron:100,herb:100},
  {name:'灵秀山庄',realm:'foundation',level:8,array:10,wood:2000,iron:960,herb:960},
] as const;
export const earthheart={start:1500,step:150,ceiling:3000};
import {gardenIntent,gardenSchema,cropId} from './garden';
export {cropId,type Dew} from './garden';
export {crops,cropTime} from '../config/garden';
import {crops,cropTime} from '../config/garden';
export function cropEffect(id:keyof typeof crops){
 const {grass,essence}=crops[id];
 return [grass&&('同阶灵草 −'+grass),essence&&('同阶精魄 −'+essence)].filter(Boolean).join('、');
}
const count=z.number().int().min(0).max(10000000);
const price=z.number().int().min(earthheart.start).max(earthheart.ceiling).multipleOf(earthheart.step);
// 地母石成交后可能跨日留在府库，仅额外允许真实可达的灵目折后成交价。
const discountedStones=new Set(SPIRIT_POOL.eyes.auction.values.flatMap(discount=>
  [12,14,15,16,18,20].map(units=>auctionPrice(earthheart.step*units,discount))));
const paidPrice=price.or(z.int().refine(n=>discountedStones.has(n)));
const page=z.number().int().min(0).max(2);
const site=z.enum(['east','west']);
const name=z.string().trim().max(10).regex(/^[\p{L}\p{N}·]*$/u);
const orderFields=z.strictObject({
  prepare:z.union([z.literal(1),z.literal(2)]).optional(),from:z.number().int().positive().max(60),target:z.number().int().min(2).max(60),
  array:z.boolean(),crew:z.boolean(),minimal:z.boolean().optional(),wood:count,iron:count,herb:count,spiritStone:count,
});
const validSteps=(o:{target:number;from:number;prepare?:number})=>(o.target>o.from||!!o.prepare&&o.target===o.from)&&o.target<=o.from+10;
export const estateIntent=z.discriminatedUnion('type',[
  soulIntent,
  puppetIntent,
  visitIntent,
  gardenIntent,
  z.strictObject({type:z.literal('promote'),rank:z.union([z.literal(1),z.literal(2)]),site,name}),
  z.strictObject({type:z.literal('rename'),site,name}),
  auctionIntent,
  z.strictObject({type:z.literal('plant'),crop:cropId}),
  z.strictObject({type:z.literal('harvest')}),
  z.strictObject({type:z.literal('discard'),dew:cropId}),
]);
export type EstateIntent=z.infer<typeof estateIntent>;
const estateSchema=z.strictObject({
  soul:soulSchema.optional(),
  visitors:visitorBook.optional(),garden:gardenSchema.optional(),
  auction:auctionBook.optional(),puppet:puppetSchema.optional(),
  report:z.strictObject({
    target:count.min(2).max(60),builds:count.max(96),hires:count.max(72),arrays:count.max(10),
    wood:z.number().int().nonnegative().safe(),iron:count,herb:count,food:count,spiritStone:count,
    status:z.enum(['active','done','partial','stopped']),
  }).optional(),
  revision:count,rank:page,site,name,paid:paidPrice.nullable(),outbid:price.nullable(),
  placedAt:z.number().nonnegative().nullable(),order:orderFields.extend({buildsLeft:count.max(96),hiresLeft:count.max(72)}).refine(validSteps).nullable(),
  planted:z.boolean(),growing:cropId.nullable(),dew:cropId.nullable(),elapsed:z.number().int().min(0).max(86400000),
});
export type Estate=z.infer<typeof estateSchema>;
export function validEstate(value:unknown){
  if(value===undefined)return true;
  const parsed=estateSchema.safeParse(value);
  if(!parsed.success)return false;
  const s=parsed.data;

  if(s.order&&(!s.report||s.report.status!=='active'||s.order.target!==s.report.target||
    s.order.buildsLeft+s.report.builds>96||s.order.hiresLeft+s.report.hires>72||
    (s.order.crew&&s.order.minimal)))return false;
  if(!s.order&&s.report?.status==='active')return false;
  if(s.garden&&(s.rank!==2||s.growing||s.dew))return false;
  if(s.planted&&s.rank!==2||!s.planted&&(s.growing||s.dew)||s.dew&&s.growing)return false;
  if(s.growing?s.elapsed>cropTime(s.growing):s.elapsed!==0)return false;
  return (s.rank===2)===(s.placedAt!==null) && (s.rank!==2||!!s.paid) &&
    (s.rank>0||(!s.outbid&&!s.paid)) && !(s.outbid&&s.paid);
}
