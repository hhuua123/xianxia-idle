import {z} from 'zod';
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
  eager:z.boolean().optional(),spend:z.array(count).length(9).optional(),star:z.boolean(),paid:count,day:count
});
export type AuctionLot=z.infer<typeof lot>;
export const auctionBook=z.strictObject({
  day:count,lots:z.array(lot).min(3).max(6),preview:lot.optional(),vip:lot.optional(),rare:lot.optional(),request:request.optional(),reserve:lot.optional(),drawing:lot.optional(),iceDay:count.optional()
});
export type AuctionBook=z.infer<typeof auctionBook>;
export const nextBid=(l:AuctionLot)=>l.step*(8+2*l.bidders.length);
export const directPrice=(l:AuctionLot)=>15*l.step;
export const auctionNames=['林小友','柳夫人','顾药师','白灵儿','陆婆婆','方道长','程少侠','苏坊主','许长老'];
