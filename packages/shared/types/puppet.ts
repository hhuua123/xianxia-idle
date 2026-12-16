import { validateDisplayName } from '../engine/playerProfile';
import { z } from 'zod';
import { puppetPartTarget, puppetRules as rules } from '../config/puppet';
import { RESOURCE_MICROS_PER_UNIT } from '../engine/precision';

const integer = z.number().int().nonnegative().safe();
const facility = z.enum(['farm', 'forest', 'mine', 'garden', 'vein']);
const plan = z
  .array(z.strictObject({ id: facility, target: integer.positive() }))
  .min(1)
  .max(rules.buildSlots)
  .refine((rows) => new Set(rows.map((row) => row.id)).size === rows.length);
const duty = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('idle') }),
  z.strictObject({ kind: z.literal('garden') }),
  z.strictObject({ kind: z.literal('battle') }),
  z.strictObject({ kind: z.literal('refine') }),
  z.strictObject({ kind: z.literal('build'), targets: plan }),
  z.strictObject({ kind: z.literal('array') }),
  z.strictObject({ kind: z.literal('root'), element: z.enum(['metal', 'wood', 'water', 'fire', 'earth', 'all']) }),
]);
export type PuppetDuty = z.infer<typeof duty>;
const slot = integer.positive().max(rules.seats.length);
export const puppetIntent = z.strictObject({
  type: z.literal('puppet'),
  action: z.discriminatedUnion('op', [
    z.strictObject({
      op: z.literal('refine'),
      resource: integer.max(rules.resources.length - 1),
      tier: integer.max(rules.ages.length - 1),
      quantity: integer.positive(),
    }),
    z.strictObject({ slot, op: z.literal('rename'), name: z.string().max(32) }),
    z.strictObject({ slot, op: z.literal('cast') }),
    z.strictObject({
      slot,
      op: z.literal('upgrade'),
      part: integer.max(rules.parts.length - 1),
      levels: integer.positive().max(rules.finalParts.level),
    }),
    z.strictObject({ slot, op: z.literal('activate'), petId: integer.positive() }),
    z.strictObject({ slot, op: z.literal('advance') }),
    z.strictObject({ slot, op: z.literal('assign'), duty }),
  ]),
});
export type PuppetAction = z.infer<typeof puppetIntent>['action'];
const common = {
  stock: z.array(z.array(integer).length(rules.ages.length)).length(rules.resources.length),
  carry: z.array(integer).length(rules.resources.length),
  drawing: z.enum(['missing', 'owned', 'learned']),
};
const parts = z.array(integer).length(rules.parts.length);
const grade = integer.max(rules.grades.length);
const unit = z.strictObject({ parts, grade, duty, name: z.string().refine(raw => {
  const check = validateDisplayName(raw);
  return check.ok && check.value === raw;
}).optional() });
export type PuppetUnit = z.infer<typeof unit>;
const workshop = z.strictObject({ ...common, units: z.array(unit).max(rules.seats.length) });
export type PuppetState = z.infer<typeof workshop>;

// Read the original single puppet as slot one. New commands write the roster format.
const original = z
  .strictObject({ ...common, parts: parts.nullable(), grade, duty })
  .refine((s) => s.parts || (!s.grade && s.duty.kind === 'idle'));
export function puppetUnits(s?: PuppetState | z.infer<typeof original>): PuppetUnit[] {
  if (!s) return [];
  if ('units' in s) return s.units;
  return s.parts ? [{ parts: s.parts, grade: s.grade, duty: s.duty }] : [];
}
export const puppetSchema = z.union([workshop, original]).refine((s) => {
  const units = puppetUnits(s);
  return (
    (!units.length || s.drawing === 'learned') &&
    s.carry.every((n, i) => n < rules.resources[i].base * RESOURCE_MICROS_PER_UNIT) &&
    units.every((u) => {
      const min = rules.grades[u.grade - 1]?.level ?? 0;
      const max = puppetPartTarget(u.grade).level;
      // 旧模具可有 0–10 级部件，旧绿、蓝、紫各自比新门槛高一档。只接纳整具合法的旧区间。
      const oldMin = u.grade === 0 ? 0 : puppetPartTarget(u.grade).level;
      const oldMax = puppetPartTarget(u.grade + 1).level;
      return (u.grade > 0 || u.duty.kind === 'idle') && (
        u.parts.every(v => v >= min && v <= max) || u.parts.every(v => v >= oldMin && v <= oldMax)
      );
    })
  );
});
