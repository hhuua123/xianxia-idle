import { z } from 'zod';
import { DISCIPLE_RULES as R, DISCIPLE_TIERS } from '../config/disciples';

const n = z.number().nonnegative().int().safe(),
  id = n.min(1),
  tier = z.enum(DISCIPLE_TIERS);
const track = z.enum(['qi', 'foundation']),
  scope = z.enum(['sect', 'chuanguo']);
const unit = z.strictObject({
  id,
  tier,
  name: z.string().max(8),
  title: z.string().max(8),
  gender: z.enum(['male', 'female']),
  avatar: z.string(),
  root: n.max(R.roots.length - 1),
  apt: n.max(100),
  fate: n.max(R.fates.length - 1),
  level: n.max(R.stages.at(-1)!.end - 1),
  progress: n,
  rootMiss: n.max(R.washPity - 1),
  aptMiss: n.max(R.washPity - 1),
  depot: z.strictObject({
    spiritStones: n,
    items: z.array(z.strictObject({ itemId: z.string(), quantity: id })),
  }),
  station: z.string(),
  pending: n,
  carry: n.max(R.roundMs - 1),
  gifts: n.max(R.dailyGifts),
});
const team = z.strictObject({
  track,
  scope,
  sect: z.string(),
  home: z.array(z.string()).max(8),
  results: z
    .array(
      z.strictObject({
        id,
        name: z.string(),
        rank: id,
        power: id,
        stones: n,
        renown: n,
        items: z.array(z.strictObject({ itemId: z.string(), quantity: id })),
      }),
    )
    .min(1)
    .max(R.teamSize),
});
export const discipleBookSchema = z.strictObject({
  serial: n,
  nextId: id,
  lastMs: n,
  day: n,
  pity: z.partialRecord(tier, n.max(R.pity - 1)),
  units: z.array(unit).max(R.seats * DISCIPLE_TIERS.length),
  teams: z.array(team).max(4),
  visitor: n,
  notice: z.string(),
});
export const discipleCommand = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('recruit'), tier, count: z.union([z.literal(1), z.literal(10)]) }),
  z.strictObject({ type: z.literal('wash'), id, field: z.enum(['apt', 'root']) }),
  z.strictObject({ type: z.literal('rename'), id, name: z.string().max(16), title: z.string().max(16) }),
  z.strictObject({ type: z.literal('gift'), id, itemId: z.string().max(64) }),
  z.strictObject({ type: z.literal('station'), id, realmId: z.string().max(64) }),
  z.strictObject({ type: z.literal('claim'), id }),
  z.strictObject({ type: z.literal('end'), id, furnace: z.boolean() }),
  z.strictObject({ type: z.literal('visit'), id }),
  z.strictObject({ type: z.literal('compete'), track, scope, ids: z.array(id).min(1).max(R.teamSize) }),
]);
export type Disciple = z.infer<typeof unit>;
export type DiscipleBook = z.infer<typeof discipleBookSchema>;
export type DiscipleCommand = z.infer<typeof discipleCommand>;
export type DiscipleTeam = z.infer<typeof team>;
