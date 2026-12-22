import { COMBAT_STAT_IDS } from './combat';
import { z } from 'zod';
import { PET_APTITUDES, PET_REALMS, PET_SHOP_MATERIALS, PET_SPECIES } from './pet';

const id = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);
export const PET_BATCH_LIMIT = 64;
const units = z.number().int().min(1).max(PET_BATCH_LIMIT);
const speciesId = z.enum(PET_SPECIES);
const realmId = z.enum(PET_REALMS);
const potential = z.enum(['king', 'emperor']);
const command = <K extends string, S extends z.ZodRawShape>(type: K, shape: S) =>
  z.strictObject({type: z.literal(type), ...shape});

export const petCommandSchema = z.discriminatedUnion('type', [
  command('v3Train', {petId:id,quantity:units}),
  command('v3Absorb', {petId:id,quantity:units}),
  command('v3Combine', {speciesId,quantity:units}),
  command('v3Transmute', {from:speciesId,speciesId,quantity:units}),
  command('v3Refine', {petId:id,quantity:z.number().int().min(1).max(100)}),
  command('v3Evolve', {petId:id,protection:z.enum(['king','emperor','imperial']).nullable(),keep:z.array(z.enum(COMBAT_STAT_IDS)).max(11)}),
  command('v3AptitudeLock', {petId:id,stat:z.enum(COMBAT_STAT_IDS),locked:z.boolean()}),
  command('v3PotentialAll', {petId:id}),
  command('v3Potential', {petId:id,tier:z.enum(['king','emperor','imperial'])}),
  command('v3Buy', {itemId:z.string().min(1).max(80),quantity:units}),
  command('v3LegacyExchange', {itemId:z.string().min(1).max(80),speciesId,quantity:units}),
  command('v3Dissolve', {petId:id}),
  command('v3Bind', {instanceId: id}),
  command('v3DissolveUnbound', {
    stacks: z.array(z.strictObject({instanceId: id, quantity: units})).min(1).max(PET_BATCH_LIMIT)
      .refine(rows => new Set(rows.map(r => r.instanceId)).size === rows.length &&
        rows.reduce((n, r) => n + r.quantity, 0) <= PET_BATCH_LIMIT),
  }),
  command('v3Gift', {}),
  command('migrate', {}),
  command('starter', {speciesId}),
  command('claimPending', {}),
  command('active', {petId: id.nullable()}),
  command('lock', {petId: id, locked: z.boolean()}),
  command('train', {petId: id, quantity: units}),
  command('absorb', {petId: id, quantity: units}),
  command('breakthrough', {petId: id, sacrifice: z.discriminatedUnion('type', [
    command('fragments', {}), command('pet', {petId: id}),
  ])}),
  command('refine', {petId: id, aptitude: z.enum(PET_APTITUDES)}),
  command('activatePotential', {petId: id, potential}),
  command('claimPotential', {potential}),
  command('claimSect', {}),
  command('claimHunts', {}),
  command('hunt', {}),
  command('claimMilestone', {milestone: z.enum(['join', 'foundation', 'jindan', 'yuanying'])}),
  command('buyPet', {speciesId}),
  command('exchangePet', {speciesId}),
  command('buyMaterial', {itemId: z.enum(PET_SHOP_MATERIALS), quantity: units}),
  command('exchangeFeed', {realmId, quantity: units}),
  command('exchangeOrb', {}),
  command('dispose', {petId: id, mode: z.enum(['release','dissolve'])}),
]);

export const petActionSchema = z.strictObject({
  kind: z.literal('pet'),
  actionId: id,
  priceVersion: z.string().min(1).max(80),
  petQuote: z.string().min(1).max(16000),
  command: petCommandSchema,
});
export type PetCommand = z.infer<typeof petCommandSchema>;
export type PetAction = z.infer<typeof petActionSchema>;
