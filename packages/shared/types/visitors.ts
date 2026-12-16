import { z } from 'zod';
const day = z.number().int().nonnegative().max(100000000);
const guest = z.enum([
  'wanderer',
  'healer',
  'smith',
  'trader',
  'refugee',
  'elder',
  'hermit',
  'challenger',
]);
export type GuestId = z.infer<typeof guest>;
const answer = z.enum(['accept', 'tea', 'decline']);
export const visitIntent = z.strictObject({
  type: z.literal('visit'),
  day,
  action: z.union([
    z.strictObject({ op: z.literal('open') }),
    z.strictObject({ op: answer, id: guest }),
  ]),
});
export type VisitIntent = z.infer<typeof visitIntent>;
const receipt = z.strictObject({
  seed:z.boolean().optional(),
  choice: answer,
  stones: z.number().int().safe(),
  fame: z.number().int().min(0).max(100),
  won: z.boolean().optional(),
  gift: z.string().min(1).max(80).optional(),
  qty: z.number().int().min(0).max(20),
});
export const visitorBook = z
  .strictObject({
    day,
    grade: z.number().int().min(1).max(4),
    entries: z
      .array(z.strictObject({ id: guest, receipt: receipt.optional() }))
      .min(1)
      .max(4),
  })
  .refine((b) => new Set(b.entries.map((e) => e.id)).size === b.entries.length);
export type VisitorBook = z.infer<typeof visitorBook>;
