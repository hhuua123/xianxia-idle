import { z } from 'zod';
import {
  GARDEN,
  HOUR,
  treeMax,
  trees,
  crops,
  goods,
  baths,
  blends,
  cropTime,
  immortalHerbs,
} from '../config/garden';
const keys = <T extends object>(o: T) =>
  Object.keys(o) as [Extract<keyof T, string>, ...Extract<keyof T, string>[]];
export const cropId = z.enum(keys(crops));
export type Dew = z.infer<typeof cropId>;
const tree = z.enum(keys(trees)),
  blend = z.enum(keys(blends)),
  bath = z.enum(keys(baths));
const whole = z.number().int().nonnegative().safe();
const slot = whole.max(14),
  tier = whole.max(4),
  rank = whole.max(3);
const plot = z.strictObject({
  crop: cropId.nullable(),
  elapsed: whole,
  fed: z.boolean(),
  repeat: z.boolean(),
  fertilize: z.boolean(),
});
const specimen = z.strictObject({
  age: whole.max(treeMax),
  fruitMs: whole.max(Math.max(...Object.values(trees).map((t) => t.hours)) * HOUR),
});
export const gardenSchema = z
  .strictObject({
    plots: z.array(plot.nullable()).length(15),
    stock: z.record(z.string(), whole),
    baths: z.array(z.record(z.string(), whole.max(40))).length(4),
    trees: z.record(z.string(), specimen),
    active: tree.nullable(),
    cooldown: whole.max(GARDEN.switchHours * HOUR),
    chosen: z.boolean(),
    incense: z.strictObject({ id: blend, left: whole.max(8 * HOUR) }).nullable(),
    auto: z.boolean(),
    tea: whole.max(12 * HOUR),
    life: whole.max(GARDEN.lifeLimit),
    mifaCarry: whole.max(99),
    craftCarry: whole.max(3),
  })
  .refine(
    (g) =>
      g.plots[0] &&
      g.plots.every(
        (p, i) =>
          !p ||
          (p.crop
            ? p.elapsed <= cropTime(p.crop) && i >= 12 === immortalHerbs.includes(p.crop)
            : !p.elapsed && !p.fed),
      ) &&
      Object.keys(g.stock).every((k) => Object.hasOwn(goods, k)) &&
      g.baths.every((row, i) =>
        Object.entries(row).every(([k, n]) => Object.hasOwn(baths, k) && n <= GARDEN.bathCaps[i]),
      ) &&
      Object.entries(g.trees).every(
        ([k, t]) => Object.hasOwn(trees, k) && t.fruitMs <= trees[k as keyof typeof trees].hours * HOUR,
      ) &&
      (!g.active || !!g.trees[g.active]) &&
      (!g.incense ||
        (g.incense.id !== 'tea' &&
          (g.incense.id === 'heaven' ? g.incense.left === 0 : g.incense.left > 0))),
  );
export type Garden = z.infer<typeof gardenSchema>;
export type Plot = NonNullable<Garden['plots'][number]>;
export const gardenIntent = z.strictObject({
  type: z.literal('garden'),
  action: z.discriminatedUnion('op', [
    z.strictObject({ op: z.literal('open'), slot }),
    z.strictObject({ op: z.literal('plant'), slot, crop: cropId }),
    z.strictObject({ op: z.literal('harvest'), slot: slot.optional() }),
    z.strictObject({ op: z.literal('fertilize'), slot }),
    z.strictObject({ op: z.literal('manage'), slot, repeat: z.boolean(), fertilize: z.boolean() }),
    z.strictObject({ op: z.literal('bath'), id: bath, rank, substitute: z.boolean().optional() }),
    z.strictObject({ op: z.literal('make'), id: blend, count: whole.min(1).max(GARDEN.batchLimit) }),
    z.strictObject({ op: z.literal('use'), id: blend, replace: blend.optional() }),
    z.strictObject({ op: z.literal('auto'), enabled: z.boolean() }),
    z.strictObject({
      op: z.literal('fruit'),
      id: z.enum(['lifeFruit', 'qiFruit', 'fireSeed', 'dragonFruit']),
    }),
    z.strictObject({ op: z.literal('tree'), id: tree }),
    z.strictObject({ op: z.literal('seed'), id: tree, day: whole }),
    z.strictObject({ op: z.literal('feed'), id: tree, tier }),
    z.strictObject({ op: z.literal('pick'), id: tree }),
  ]),
});
export type GardenAction = z.infer<typeof gardenIntent>['action'];
