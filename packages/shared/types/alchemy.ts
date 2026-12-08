import { z } from 'zod';
export const alchemyIntentSchema = z.discriminatedUnion('type', [
 z.strictObject({type:z.literal('buyManual'),recipeId:z.string().min(1).max(100)}),
 z.strictObject({type:z.literal('buyPill'),itemId:z.string().min(1).max(100),quantity:z.number().int().min(1).max(20)}),
 z.strictObject({type:z.literal('gift'), profession:z.enum(['alchemy','forging']),instanceId:z.number().int().positive().safe(),quantity:z.number().int().min(1).max(9999)}),
 z.strictObject({type:z.literal('apprentice')}),
 z.strictObject({type:z.literal('examine'),answers:z.tuple([z.number().int().min(0).max(2),z.number().int().min(0).max(2),z.number().int().min(0).max(2)])}),
 z.strictObject({type:z.literal('craft'),recipeId:z.string().min(1).max(100),batches:z.number().int().min(1).max(20)}),
]);
export type AlchemyIntent = z.infer<typeof alchemyIntentSchema>;
export interface AlchemyReceipt {kind:'alchemy';actionId:number;quote:string;command:AlchemyIntent['type'];batches:number;quantity:number;itemId:string|null;stopReason:string|null}
export interface AlchemyState {version:1;rulesVersion?:2;learnedRecipes?:string[];shopDay?:number;dailyPurchases?:Record<string,number>;rank:number;apprenticed:boolean;affinity:Record<string,number>;crafted:Record<string,number>;categories:Record<string,string[]>;used:Record<string,number>;actionId:number;lastReceipt:AlchemyReceipt|null}
