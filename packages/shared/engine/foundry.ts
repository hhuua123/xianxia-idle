import { z } from 'zod';
import type { PlayerState } from '../types/player';
import type { ClientAction } from '../types/sync';
import type { BattleSeed } from '../types/combat';
import { foundry, plans, vesselPlan, vessels, type Workshop } from '../config/foundry';
import { getXuanluEnemy } from './xuanluConfig';
import { getXuanluState } from './xuanluState';
import { realmMeets } from './sect';
import { createPlayerTeam } from './stats';
import { createEnemyUnit } from './battleFormations';
import { runTeamBattle } from './combatEngine';
import { getPuppet } from './puppet';
import { clonePlayerState } from './state';
import { rejectAction, succeedAction } from './action';
import { addItem, countUnlockedItem } from './inventory';
import { consumeProgressionItem } from './progressionSupplies';
import { unitsToMicros, resourceUnits } from './precision';
import { vesselTier } from './workshopTools';
import { elixirBoard, smithBoard } from './foundryPuzzle';

const stageId = z.union([z.literal(0), z.literal(1)]);
const unique = z
  .array(z.enum(plans as [string, ...string[]]))
  .max(plans.length)
  .refine((a) => new Set(a).size === a.length);
const schema = z.strictObject({
  serial: z.number().int().nonnegative().safe(),
  gates: unique,
  learned: unique,
  gifts: z
    .array(stageId)
    .max(2)
    .refine((a) => new Set(a).size === a.length),
  job: z
    .strictObject({
      kind: z.enum(['alchemy', 'forging']),
      stage: stageId,
      remainingMs: z.number().int().nonnegative().safe(),
    })
    .optional(),
});
export type FoundryState = z.infer<typeof schema>;
export function foundryState(p: PlayerState): FoundryState {
  return p.foundry ?? { serial: 0, gates: [], learned: [], gifts: [] };
}
export function validFoundry(p: PlayerState) {
  if (p.foundry === undefined) return true;
  if (!schema.safeParse(p.foundry).success) return false;
  const { job, gates, learned, gifts } = p.foundry;
  const floor = getXuanluState(p).maxFloor;
  if (
    gifts.some((i) => floor < foundry.stages[i].floor) ||
    gates.some((id) => floor < foundry.stages[plans.indexOf(id) % 2].floor) ||
    learned.some((id) => !gates.includes(id) || p.inventory.some((i) => i.itemId === id))
  )
    return false;
  return (
    !job ||
    (!p.forging?.job &&
      !p.artifacts?.job &&
      !(job.kind === 'alchemy' && p.alchemy?.job) &&
      job.remainingMs <= foundry.stages[job.stage].minutes * 60000 &&
      vesselTier(p, job.kind) === job.stage + 2 &&
      learned.includes(vesselPlan(job.kind, job.stage)))
  );
}
export function foundryAccess(p: PlayerState, stage: number) {
  const row = foundry.stages[stage];
  if (!realmMeets(p, row.realm)) return stage ? '需元婴期' : '需金丹期';
  return getXuanluState(p).maxFloor < row.floor ? '需通关玄炉第' + row.floor + '层' : '';
}
export function recastPlan(p: PlayerState, kind: Workshop, stage: number) {
  const r = foundry.stages[stage],
    c = r[kind],
    s = foundryState(p);
  const stock = getPuppet(p).stock,
    main = kind === 'alchemy' ? 3 : 2;
  const basic = (['spiritStone', 'iron', 'wood', 'herb'] as const)
    .filter((id) => c[id])
    .map((id) => ({ id, held: Math.floor(resourceUnits(p.resources[id])), need: c[id] }));
  const rare = [
    [1, 0, c.wood100],
    [1, 1, c.wood1000],
    [main, 0, c.main100],
    [main, 1, c.main1000],
  ]
    .filter(([, , need]) => need)
    .map(([i, j, need]) => ({ i, j, need, held: stock[i][j] }));
  const heart = { held: countUnlockedItem(p, foundry.heart), need: r.hearts };
  const reason =
    s.job || p.forging?.job || p.artifacts?.job
      ? '炼器房正在使用'
      : kind === 'alchemy' && p.alchemy?.job
        ? '请先取丹'
        : !p.sect.currentSectId
          ? '请先拜入宗门'
          : !p.forging?.apprenticed
            ? '请先向炼器长老拜师'
            : vesselTier(p, kind) !== stage + 2
              ? '需持有上一阶' + (kind === 'alchemy' ? '丹炉' : '器鼎')
              : vesselTier(p, 'forging') < stage + 2
                ? '需自有' + (stage + 2) + '阶器鼎'
                : !s.learned.includes(vesselPlan(kind, stage))
                  ? '需在纳戒学习本阶图纸'
                  : !realmMeets(p, r.realm)
                    ? stage
                      ? '需元婴期'
                      : '需金丹期'
                    : [...basic, ...rare, heart].some((x) => x.held < x.need)
                      ? '重铸材料不足'
                      : '';
  return { basic, rare, heart, reason };
}
type Command = Extract<Extract<ClientAction, { kind: 'world' }>['command'], { type: 'foundry' }>;
export function executeFoundry(p: PlayerState, c: Command, seed: BattleSeed) {
  const { kind, stage, op } = c,
    r = foundry.stages[stage],
    id = vesselPlan(kind, stage),
    current = foundryState(p);
  const fail = (message: string) => rejectAction(p, message);
  if (!r || !plans.includes(id) || c.serial !== current.serial + 1) return fail('炉鼎进度已更新');
  let next = clonePlayerState(p);
  next.foundry = foundryState(next);
  const s = next.foundry;
  s.serial = c.serial;
  if (op === 'gift') {
    if (s.gifts.includes(stage) || getXuanluState(p).maxFloor < r.floor) return fail('尚无可领首通礼');
    s.gifts.push(stage);
    const grant = addItem(next, foundry.heart, r.gift);
    return grant.ok ? grant : fail('纳戒空间不足');
  }
  if (op === 'claim') {
    if (!s.job || s.job.kind !== kind || s.job.stage !== stage || s.job.remainingMs) return fail('尚未铸成');
    const item = next.inventory.find((i) => i.itemId === vessels[kind][stage + 1]);
    if (!item) return fail('未找到原炉鼎');
    item.itemId = vessels[kind][stage + 2];
    if (kind === 'forging' && next.forging) next.forging.furnace = 'owned';
    delete s.job;
    return succeedAction(next, { itemId: item.itemId });
  }
  if (op === 'start') {
    const plan = recastPlan(p, kind, stage);
    if (plan.reason) return fail(plan.reason);
    for (const b of plan.basic) next.resources[b.id] -= unitsToMicros(b.need);
    const stock = getPuppet(next).stock;
    for (const m of plan.rare) stock[m.i][m.j] -= m.need;
    if (next.estate) next.estate.revision++;
    s.job = { kind, stage, remainingMs: r.minutes * 60000 };
    const paid = consumeProgressionItem(next, foundry.heart, r.hearts);
    return paid.ok ? succeedAction(paid.nextState, { minutes: r.minutes }) : fail('地火精魄不足');
  }
  const block = foundryAccess(p, stage);
  if (block || s.learned.includes(id) || p.inventory.some((i) => i.itemId === id))
    return fail(block || '已取得传承');
  if (op === 'guard') {
    if (s.gates.includes(id)) return fail('守关者已败');
    const enemy = { ...getXuanluEnemy(r.floor), name: kind === 'alchemy' ? '守炉丹灵' : '镇鼎神将' };
    const report = runTeamBattle(
      {
        allies: createPlayerTeam(p),
        enemies: [
          createEnemyUnit(enemy, 0, { kind: 'puppet', portrait: '/assets/foundry/guard-' + kind + '.png' }),
        ],
      },
      seed,
    );
    const won = report.winner === 'player';
    if (won) s.gates.push(id);
    return succeedAction(next, { report, won });
  }
  if (
    op !== 'solve' ||
    !s.gates.includes(id) ||
    !c.moves ||
    c.moves.length > r.steps ||
    !(kind === 'alchemy' ? elixirBoard : smithBoard)(stage, c.moves)?.won
  )
    return fail('尚未通过试炼');
  const grant = addItem(next, id);
  return grant.ok ? succeedAction(grant.nextState, { itemId: id }) : fail('纳戒空间不足');
}
