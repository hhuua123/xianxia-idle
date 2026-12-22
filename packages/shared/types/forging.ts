import { SAND_REQUIRED, SAND_TYPES, SAND_VALUES } from '../config/soulSand';
import { z } from 'zod';
import type { CombatStatId } from './combat';
export const forgingIntentSchema = z.discriminatedUnion('type', [
  z.strictObject({type:z.literal('apprentice')}),
  z.strictObject({type:z.literal('setFurnace'),furnace:z.enum(['public','owned'])}),
  z.strictObject({type:z.literal('buyManual'),rank:z.number().int().min(1).max(3)}),
  z.strictObject({type:z.literal('promote')}),
  z.strictObject({type:z.literal('collect'),instanceId:z.number().int().positive().safe(),recipeId:z.string().min(1).max(100)}),
  z.strictObject({type:z.literal('craft'),recipeId:z.string().min(1).max(100),
    sand:z.array(z.number().int().min(0).max(SAND_REQUIRED)).length(SAND_TYPES.length*SAND_VALUES.length).optional()}),
  z.strictObject({type:z.literal('refine'),instanceId:z.number().int().positive().safe()}),
]);
export type ForgingIntent = z.infer<typeof forgingIntentSchema>;
export interface ForgingReceipt {
  instanceId?:number;
  timed?:true;
  kind:'forging';actionId:number;quote:string;command:ForgingIntent['type'];itemId:string|null;rank:number;
}
export interface ForgingState {
  blueprints?: string[];
  bagsUsed?: Record<string,number>;
  furnace?:'public'|'owned';
  completedInstanceId?:number;
  job?:{soulMix?:number[];recipeId:string;instanceId:number;remainingMs:number;ironRefund?:number;rentRefund?:number;rolls:Partial<Record<CombatStatId,number>>}|null;
  version:1;rank:number;apprenticed:boolean;manualRanks:number[];
  crafted:Record<string,string[]>;actionId:number;lastReceipt:ForgingReceipt|null;
}
