import { z } from 'zod';
import raw from '../config/sectProgression.json';
import { deepFreeze } from './configValidate';
import { getItemConfig } from './itemConfig';

const whole = z.number().int().nonnegative().safe();
const positive = whole.min(1);
const realm = z.enum(['qi', 'foundation', 'jindan', 'yuanying']);
const element = z.enum(['metal', 'wood', 'water', 'fire', 'earth']);
const item = z.object({ itemId: z.string().refine((id) => !!getItemConfig(id)), quantity: positive });
const schema = z.object({
  version: z.literal(2), realms: z.array(realm).length(4),
  duties: z.array(z.object({id: z.string(), name: z.string(), realmId: realm,
    element: element.nullable(), rootStage: whole, roundSeconds: positive.max(28800),
    contribution: positive, description: z.string()})).length(24),
  bounties: z.array(z.object({id: z.string(), name: z.string(), realmId: realm,
    description: z.string(), costItems: z.array(item).min(1), contributionReward: whole,
    spiritStoneReward: whole, itemRewards: z.array(item), dailyLimit: z.literal(1)})),
  market: z.array(z.object({itemId: z.string().refine((id) => !!getItemConfig(id)),
    spiritStonePrice: whole, contributionPrice: whole, minRank: whole,
    currency: z.enum(['spiritStone', 'contribution']), membersOnly: z.boolean()})),
  retreat: z.object({dailyTokenLimit: positive, dailySeconds: z.record(realm, positive), roomNames: z.record(realm, z.string()),
    heartBarriers: z.array(z.strictObject({strength: positive, seconds: positive})).length(3),
    tokens: z.record(z.string(), positive)}),
  tools: z.array(z.object({itemId: z.string().refine((id) => !!getItemConfig(id)),
    profession: z.enum(['alchemy','forging']), realmId: realm, price: positive,
    discountPercent: positive.max(50)})),
});
export function validateSectProgressionConfig(value: unknown) {
  const config = schema.parse(value);
  for (const rows of [config.duties, config.bounties])
    if (new Set(rows.map((r) => r.id)).size !== rows.length) throw new Error('Duplicate sect task');
  for (const r of config.realms) {
    const jobs = config.duties.filter((d) => d.realmId === r);
    if (jobs.length !== 6 || jobs.filter((d) => d.element === null).length !== 1 ||
        new Set(jobs.filter((d) => d.element !== null).map((d) => d.element)).size !== 5)
      throw new Error('Each sect realm requires one basic and five elemental duties');
    if (jobs.some((d) => d.id !== `${r}_${d.element ?? 'basic'}` ||
        (d.element === null ? d.rootStage !== 0 : d.rootStage < 1 || d.rootStage > 40)))
      throw new Error('Invalid sect duty gate');
  }
  return deepFreeze(config);
}
export const SECT_PROGRESSION = validateSectProgressionConfig(raw);
export type SectProgressionDuty = (typeof SECT_PROGRESSION.duties)[number];
export type SectProgressionBounty = (typeof SECT_PROGRESSION.bounties)[number];
