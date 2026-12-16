import {GARDEN} from '../config/garden';
import {cropId} from './estate';
import { z } from 'zod';
export const alchemyIntentSchema = z.discriminatedUnion('type', [
 z.strictObject({type:z.literal('buyManual'),recipeId:z.string().min(1).max(100)}),
 z.strictObject({type:z.literal('buyPill'),itemId:z.string().min(1).max(100),quantity:z.number().int().min(1).max(30)}),
 z.strictObject({type:z.literal('gift'), profession:z.enum(['alchemy','forging']),instanceId:z.number().int().positive().safe(),quantity:z.number().int().min(1).max(9999)}),
 z.strictObject({type:z.literal('giftBatch'), profession:z.enum(['alchemy','forging']),items:z.array(z.strictObject({instanceId:z.number().int().positive().safe(),quantity:z.number().int().min(1).max(9999)})).min(1).max(500)}),
 z.strictObject({type:z.literal('apprentice')}),
 z.strictObject({type:z.literal('examine'),answers:z.tuple([z.number().int().min(0).max(2),z.number().int().min(0).max(2),z.number().int().min(0).max(2)])}),
 z.strictObject({type:z.literal('collect')}),
 z.strictObject({type:z.literal('craft'),recipeId:z.string().min(1).max(100),batches:z.number().int().min(1).max(GARDEN.batchLimit),dew:cropId.optional()}),
]);
export type AlchemyIntent = z.infer<typeof alchemyIntentSchema>;
export interface AlchemyReceipt {kind:'alchemy';actionId:number;quote:string;command:AlchemyIntent['type'];batches:number;quantity:number;itemId:string|null;stopReason:string|null;returnedQuantity?:number}
export interface AlchemyJob {recipeId:string;quantities:number[];elapsedMs:number;delivered:number;
 reserve?:{herb:number;rent:number;rolls:number[];paused?:'herb'|'rent'|'bag';extra:number;saved:number}
}
export interface AlchemyState {version:1;rulesVersion?:2;learnedRecipes?:string[];shopDay?:number;dailyPurchases?:Record<string,number>;rank:number;apprenticed:boolean;affinity:Record<string,number>;crafted:Record<string,number>;categories:Record<string,string[]>;used:Record<string,number>;actionId:number;lastReceipt:AlchemyReceipt|null;job?:AlchemyJob|null}
