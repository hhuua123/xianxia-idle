import {z} from 'zod';
import {SPIRIT_POOL} from '../engine/spiritEyeRules';
const count=z.number().int().nonnegative().max(100000000);
export const requestKind=z.enum(['丹方','炼器图纸','炼器心得','装备','灵兽精血','灵材','法宝材料']);
const request=z.strictObject({
  kind:requestKind,
  id:z.string().min(1).max(80).optional(),
});
export const auctionIntent=z.strictObject({
  type:z.literal('auction'),op:z.enum(['open','bid','buy','skip','star','batch','wish']),
  day:count,index:count.max(9),price:count,request:request.optional(),
});
export type AuctionIntent=z.infer<typeof auctionIntent>;
const lot=z.strictObject({
  kind:z.enum(['丹方','炼器图纸','炼器心得','装备','灵兽精血','灵材','法宝材料','洞府信物','机关图谱','破境丹']),
  id:z.string().min(1).max(80),step:count.positive(),qty:count.positive(),
  bidders:z.array(count.max(8)).min(2).max(6),status:z.enum(['open','sold','passed','held']),
  // 成交后按当时的折扣回看。未成交的拍品始终读取玩家当前的灵目等级。
  settledDiscount:count.refine(n=>SPIRIT_POOL.eyes.auction.values.includes(n)).optional(),
  eager:z.boolean().optional(),spend:z.array(count).length(9).optional(),star:z.boolean(),paid:count,day:count
});
export type AuctionLot=z.infer<typeof lot>;
export const auctionBook=z.strictObject({
  day:count,lots:z.array(lot).min(3).max(6),preview:lot.optional(),vip:lot.optional(),rare:lot.optional(),request:request.optional(),reserve:lot.optional(),drawing:lot.optional(),iceDay:count.optional()
});
export type AuctionBook=z.infer<typeof auctionBook>;
// 以整笔报价折算，避免先把单口取整再连乘，导致不同拍品折扣不一致。
export const auctionPrice=(base:number,discount:number)=>Math.max(1,Math.floor(base*(100-discount)/100));
export const nextBid=(l:AuctionLot,discount=0)=>auctionPrice(l.step*(8+2*l.bidders.length),discount);
export const directPrice=(l:AuctionLot,discount=0)=>auctionPrice(15*l.step,discount);
export const auctionNames=['林小友','柳夫人','顾药师','白灵儿','陆婆婆','方道长','程少侠','苏坊主','许长老'];
