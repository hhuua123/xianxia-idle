import { z } from 'zod';
import { SOUL_BOOK, SOUL_RULES as R } from '../config/soul';
import { PET_SPECIES } from './pet';
const count = z.number().int().nonnegative().safe();
const index = count.max(SOUL_BOOK.volumes.length - 1);
const item = count.max(59);
const policy = z.enum(['all', 'period', 'realm', 'off']);
const answer = z.union([z.literal(0), z.literal(1)]);
const steps = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(6)]);
const tripPlan = z.strictObject({
  wish: index.nullable(),
  steps,
  food: z.boolean(),
  petId: count.positive().nullable(),
});
export const soulIntent = z.strictObject({
  type: z.literal('soul'),
  action: z.discriminatedUnion('op', [
    z.strictObject({ op: z.literal('intro') }),
    tripPlan.extend({ op: z.literal('start') }),
    z.strictObject({ op: z.literal('recall') }),
    z.strictObject({ op: z.literal('revisit'), volume: index }),
    z.strictObject({ op: z.literal('reply'), volume: index, choice: answer }),
    z.strictObject({ op: z.literal('place'), volume: index, slot: count.max(2) }),
    z.strictObject({ op: z.literal('protect'), policy }),
  ]),
});
export type SoulAction = z.infer<typeof soulIntent>['action'];
const archive = z.strictObject({
  visits: count.max(14),
  ink: count.max(3),
  choice: answer.nullable(),
  alternate: z.boolean(),
  dates: z.array(z.number().nonnegative().finite().nullable()).length(5),
});
const trip = z.strictObject({
  kind: z.enum(['intro', 'journey', 'revisit']),
  target: index.nullable(),
  wish: index.nullable(),
  food: z.boolean(),
  pet: z.strictObject({ speciesId: z.enum(PET_SPECIES), bloodStage: count.min(1).max(4) }).nullable(),
  steps,
  done: count.max(6),
  elapsed: count.max(R.visitMs - 1),
  bag: z.array(item).max(6),
  log: z.array(z.string().max(80)).max(6),
});
export const soulSchema = z
  .strictObject({
    policy,
    archives: z.array(archive).length(12),
    visits: count.max(167),
    plan: tripPlan,
    slots: z.array(z.strictObject({ volume: index, lock: count.max(R.lockMs) }).nullable()).length(3),
    trip: trip.nullable(),
    report: z.array(z.string().max(80)).max(8),
    // Hundredths of a millisecond left when splitting progress across synchronizations.
    carry: z.array(count.max(99)).length(4),
  })
  .refine((s) => {
    if (s.archives.length !== SOUL_BOOK.volumes.length || s.archives.some((v) => v.dates.length !== 5))
      return false;
    const red = s.archives.filter((a) => a.dates[4] != null).length;
    const filled = s.slots.flatMap((t) => (t ? [t.volume] : []));
    const t = s.trip;
    const intro = s.archives[0].dates[0] === null;
    if (intro && (s.visits !== 0 || (!!t && t.kind !== 'intro'))) return false;
    if (t?.kind === 'revisit') {
      if (t.target === null) return false;
      const a = s.archives[t.target];
      if (!a || a.choice === null || a.dates[4] === null || a.alternate) return false;
    }
    if (
      t?.kind === 'journey' &&
      (t.food !== s.plan.food ||
        t.wish !== s.plan.wish ||
        t.steps !== s.plan.steps ||
        (t.pet !== null) !== (s.plan.petId !== null) ||
        t.done > s.visits ||
        (t.done === 0 && t.target !== t.wish) ||
        (t.target !== null && s.visits - t.done < R.unlockVisits[t.target >> 1]))
    )
      return false;
    if (
      new Set(filled).size !== filled.length ||
      s.slots.some((x, i) => x && (red < R.slots[i] || s.archives[x.volume].dates[4] === null))
    )
      return false;
    if (
      t &&
      (t.done >= t.steps ||
        t.done !== t.log.length ||
        t.bag.length > t.done ||
        new Set(t.bag).size !== t.bag.length ||
        (t.kind === 'intro' && (t.elapsed >= R.introMs || s.archives[0].dates[0] !== null)) ||
        (t.kind !== 'journey' && (t.steps !== 1 || t.food)) ||
        (t.kind === 'revisit' && t.target === null) ||
        t.bag.some((i) => s.archives[Math.floor(i / 5)].dates[i % 5] !== null))
    )
      return false;
    return (
      s.visits === s.archives.reduce((a, v) => a + v.visits, 0) &&
      s.archives.every((v, i) => {
        const owned = v.dates.map((d, j) => d !== null || !!t?.bag.includes(i * 5 + j));
        return !(
          (v.visits > 0 && s.visits - v.visits < R.unlockVisits[i >> 1]) ||
          v.ink > v.visits ||
          (v.choice !== null && v.visits < R.letterVisit) ||
          (v.alternate && (v.choice === null || !owned[4])) ||
          (owned[4] && (!owned.every(Boolean) || v.visits < R.finalVisit)) ||
          owned.filter(Boolean).length > v.visits + Number(i === 0)
        );
      })
    );
  });
export type SoulState = z.infer<typeof soulSchema>;
export type SoulTrip = NonNullable<SoulState['trip']>;
