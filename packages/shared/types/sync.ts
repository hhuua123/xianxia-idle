import progression from '../config/progression.json';
import { discipleCommand } from './disciples';
import { ADVANCED_ENHANCE_MATERIALS } from '../config/enhancement';
import { PURCHASE_LIMIT } from '../engine/purchase';
import { artifactIntentSchema } from '../engine/artifactRules';
import { ARENA_REALMS } from './events';
import {travelCommand} from '../engine/cloudTravel';
import { forgingIntentSchema } from './forging';
import {worldLetterId} from '../engine/worldLetters';
import { estateIntent } from './estate';
import { alchemyIntentSchema } from './alchemy';
import { CAVE_V2_RECRUIT_CAP } from '../engine/qiV2Config';
import { petActionSchema } from './petAction';
import { QI_ECONOMY_RULES_VERSION } from '../engine/qiConfig';
import { z } from 'zod';
import { TOURNAMENT_SCOPES, TOURNAMENT_TRACKS } from '../engine/sectTournament';
import { SECT_IDS, SECT_DUTY_IDS, EQUIPMENT_SLOT_IDS, type PlayerState } from './player';
import { ITEM_QUALITY_IDS } from '../engine/itemConfig';
import { validEquipmentSaleIds } from '../engine/inventory';
import type { TickSummary } from '../engine/tickEngine';
import { SKILL_SYSTEM_VERSION } from '../engine/gongfaConfig';
const id = z.string().min(1).max(100),
  int = z.number().int().min(0).max(1_000_000),
  instance = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
  sectId = z.enum(SECT_IDS),
  slot = z.enum(EQUIPMENT_SLOT_IDS);
const quantity = int.min(1).max(PURCHASE_LIMIT).optional();
const method = z.enum(['compensation', 'intimidation']);
const inheritance = z.strictObject({ offerId: id, itemId: id, sectId }).optional();
const quote = z.string().min(1).max(300).optional();
const action = <K extends string, T extends z.ZodRawShape>(type: K, shape: T) =>
  z.strictObject({ type: z.literal(type), ...shape });
// Strict objects reject client state, clock, seed and claimed random outcomes at every level.
const sect = z.discriminatedUnion('type', [
  action('join', { sectId }),
  action('promote', {}),
  action('salary', {}),
  action('bounty', { bountyId: id }),
  action('preach', {}),
  action('deepRetreat', { day: int, floor: int.min(1).max(3) }),
  action('retreat', {tier:z.enum(['foundation','jindan','yuanying']).optional()}),
  action('buyWorkshopTool', {profession: z.enum(['alchemy','forging']), itemId: id}),
  action('buy', { sectId, itemId: id, quantity }),
  action('study', { itemId: id }),
  action('dutyStart', { dutyId: z.enum(SECT_DUTY_IDS) }),
  action('dutyChange', {
    change: z.discriminatedUnion('type', [
      action('stop', {}),
      action('switch', { nextDutyId: z.enum(SECT_DUTY_IDS) }),
    ]),
    when: z.enum(['roundEnd', 'now']),
  }),
  action('dutyCancel', {}),
  action('betray', {}),
  action('appease', { sectId, method }),
  action('tournament', { scope: z.enum(TOURNAMENT_SCOPES), track: z.enum(TOURNAMENT_TRACKS) }),
]);
const skill = z.discriminatedUnion('type', [
  action('learn', { instanceId: instance }),
  action('gear', { instanceId: instance }),
  action('upgrade', { skillId: id, quote }),
  action('evolve', { skillId: id, quote }),
  action('passive', { skillId: id }),
  action('origin', { skillId: id.nullable() }),
  action('order', { ids: z.array(id).max(3) }),
  action('unequip', { slot }),
]);
const growth = z.discriminatedUnion('type', [
  action('buySupply', {itemId:id, street:z.literal(true).optional(), quantity:int.min(1).max(1000)}),
  action('forging',{intent:forgingIntentSchema,actionId:z.number().int().min(1).max(100000000),quote:z.string().min(1).max(1000)}),
  action('readWorldLetter',{id:worldLetterId}),
  action('estate', {intent:estateIntent,revision:z.number().int().nonnegative().safe()}),
  action('alchemy', {intent:alchemyIntentSchema,actionId:z.number().int().min(1).max(100000000),quote:z.string().min(1).max(32000)}),
  action('craft', { recipeId: id, useSectFire: z.boolean() }),
  action('enhance', { slot, quote:z.object({instanceId:instance,level:int.max(19),serial:int.max(99999999)}).strict().optional() }),
  action('refine', { materialId: id, batches: int.min(1) }),
  action('donate', { materialId: id, amount: int.min(1) }),
  action('contract', { instanceId: instance }),
  action('learnBlueprint',{instanceId:instance}),
  action('useRingBag',{instanceId:instance,quantity}),
  action('discardConsumable',{instanceId:instance,itemId:z.string().min(1).max(100),quantity:int.min(1)}),
  action('usePill', { instanceId: instance, quantity }),
  action('companions', { ids: z.array(id).max(2) }),
  action('feedCompanion', { companionId: id, pillInstanceId: instance }),
]);
const map = z.discriminatedUnion('type', [
  action('travel', { nodeId: id }),
  action('lesson', { module: id }),
  action('streetFight', { stage: int.min(1).max(10) }),
  action('move', { roomId: id }),
  action('explore', { realmId: id, path: int.max(2).optional() }),
  action('retreat', { realmId: id }),
  action('choice', { choiceIndex: int.max(1) }),
  action('chest', { realmId: id, milestone: int }),
  action('sweep', { realmId: id, times: int.min(1).max(progression.mapSweepDailyLimit), autoSellEquipment: z.boolean().optional() }),
  action('autoRun', {realmId:id}),
  action('cityBuy', { itemId: id, inheritance, quantity }),
  action('appease', { sectId, method }),
]);
const commerce = z.discriminatedUnion('type', [
  action('bribe', {}),
  action('challenge', { golemId: id }),
  action('buy', { locationId: id, itemId: id, quantity }),
]);
const world = z.discriminatedUnion('type', [
  action('xuanluChallenge',{floor:int.min(1).max(12),actionId:z.number().int().min(1).max(0xffffffff)}),
  action('xuanluSweep',{floors:int.min(1).max(12),dayKey:z.number().int().min(0).max(0xffffffff),actionId:z.number().int().min(1).max(0xffffffff)}),
  action('foundry',{serial:int.min(1),kind:z.enum(['alchemy','forging']),stage:z.union([z.literal(0),z.literal(1)]),
    op:z.enum(['guard','solve','gift','start','claim']),moves:z.array(int.max(624)).min(1).max(16).optional()}),
  action('mifaStudy',{id:id.nullable()}),
  action('mifaBuy',{id:z.enum(['sun','moon','lianshen']),tier:int.min(1).max(5)}),
  action('mifaGuard',{id:z.enum(['pine','lotus']),tier:int.min(1).max(2)}),
  action('mifaSolve',{id:z.enum(['pine','lotus']),tier:int.min(1).max(2),moves:z.array(int.min(0).max(24)).min(1).max(31)}),
  action('mifaLearn',{instanceId:instance}),
  action('forbidden', { floor: int.min(1).max(6), inheritance }),
  action('tower', { floor: int.min(1).max(99) }),
  action('arena', { sectId, realmId: z.enum(ARENA_REALMS) }),
  action('arenaLadder', { realmId: z.enum(ARENA_REALMS), streak: int.min(0).max(998) }),
  action('towerSalary', {}),
  action('towerSweep', {floors:int.min(1).max(99)}),
  action('portal', {}),
]);
const facility = z.enum(['farm', 'forest', 'mine', 'garden', 'vein']);
export const clientActionSchema = z.discriminatedUnion('kind', [
  petActionSchema,
  z.strictObject({kind:z.literal('travel'),seq:z.number().int().nonnegative(),command:travelCommand}),
  z.strictObject({kind:z.literal('artifact'),serial:z.int().positive(),intent:artifactIntentSchema}),
  z.strictObject({kind:z.literal('dailyRealm'),command:z.discriminatedUnion('type',[
    action('sweep',{realmId:z.enum(['ice','fire','dragon','shadow']),day:int,serial:instance,from:int.min(1).max(6),floor:int.min(1).max(6)}),
    action('reset',{realmId:z.enum(['ice','fire','dragon','shadow']),day:int,serial:instance,resetNo:int.min(1).max(2)}),
    action('challenge',{realmId:z.enum(['ice','fire','dragon','shadow','sha','fu']),floor:int.min(1).max(6),day:int,serial:instance,choice:z.enum(ADVANCED_ENHANCE_MATERIALS).optional()}),
    action('towerStart',{floor:int.min(1).max(4),day:int,serial:instance}),
    action('reveal',{cell:int.max(48),day:int,serial:instance}),
    action('flag',{cell:int.max(48),day:int,serial:instance}),
    action('chord',{cell:int.max(48),day:int,serial:instance}),
  ])}),
  z.strictObject({kind:z.literal('disciples'),serial:int.min(0),day:int.min(0),command:discipleCommand}),
  z.strictObject({kind:z.literal('spiritPool'), day:z.int().nonnegative(), serial:instance,
    command:z.discriminatedUnion('type',[
      action('begin',{}), action('choose',{pick:int.max(5)}), action('offer',{}), action('provoke',{}),
    ])}),
  z.strictObject({kind:z.literal('sumeru'),command:z.discriminatedUnion('type',[
    action('start',{bossId:z.enum(['jiao','hou']),petIds:z.array(instance).max(9),serial:instance}),
    action('finish',{runId:instance,hits:z.array(int.max(45000)).max(188),elapsedMs:int.max(45000)}),
  ])}),
  z.strictObject({kind:z.literal('fishing'),command:z.discriminatedUnion('type',[
    action('cast',{spotId:id,serial:instance,calm:z.boolean().optional()}),
    action('finish',{runId:instance,taps:z.array(int.max(45000)).max(400),leave:z.boolean().optional()}),
  ])}),
  z.strictObject({kind:z.literal('system'),command:z.discriminatedUnion('type',[
    action('checkin',{day:int.optional()}),
    action('makeup',{day:int}),
    action('draw',{pool:z.enum(['bronze','iron','silver','gold','amethyst','platinum','diamond']),count:z.union([z.literal(1),z.literal(10)])}),
    action('synthesize',{system:id}),
    action('levelUp',{system:id,times:int.min(1).max(10).optional()}),
    action('claim',{system:id,pick:id.optional(),card:z.boolean().optional()}),
    action('recycle',{source:z.enum(['cultivation','spiritStone']),points:int.min(1).max(100_000)}),
    action('openChest',{item:z.enum(['bloodChest','artifactChest']),pick:id}),
    action('activityChest',{index:int.max(3)}),
    action('shop',{item:z.literal('immortalFate'),quantity:int.min(1).max(100_000)}),
  ])}),
  z.strictObject({ kind: z.literal('equipTitle'), titleId: id }),
  z.strictObject({ kind: z.literal('story'), command: z.discriminatedUnion('type', [
    action('complete', { storyId: id, endingId: id }),
  ]) }),
  z.strictObject({ kind: z.literal('sect'), command: sect }),
  z.strictObject({ kind: z.literal('skill'), command: skill }),
  z.strictObject({ kind: z.literal('growth'), command: growth }),
  z.strictObject({ kind: z.literal('map'), command: map }),
  z.strictObject({ kind: z.literal('world'), command: world }),
  z.strictObject({ kind: z.literal('commerce'), command: commerce }),
  z.strictObject({ kind: z.literal('testRoots') }),
  z.strictObject({ kind: z.literal('midBreakthrough') }),
  z.strictObject({
    kind: z.literal('realmBreakthrough'),
    pillCount: int.min(0).max(10).optional(),
    demonPillCount:int.min(0).max(10).optional(),
  }),
  z.strictObject({
    kind: z.literal('upgradeRoot'),
    quote,
    element: z.enum(['metal', 'wood', 'water', 'fire', 'earth']),
  }),
  z.strictObject({ kind: z.literal('upgradeArray'), quote }),
  z.strictObject({
    kind: z.literal('assign'),
    facility,
    amount: int.max(CAVE_V2_RECRUIT_CAP),
  }),
  z.strictObject({ kind: z.literal('balance') }),
  z.strictObject({
    kind: z.literal('preset'),
    id: z.enum(['balanced', 'array_focus', 'herb_focus']),
  }),
  z.strictObject({ kind: z.literal('upgradeFacility'), facility, quote }),
  z.strictObject({ kind: z.literal('withdrawQi'), from: z.enum(['pool', 'escrow']),
    resource: z.enum(['qi', 'reserve', 'wood', 'iron', 'herb', 'food', 'rawOre']), amount: instance, quote }),
  z.strictObject({kind:z.literal('recruitServant'),quantity:z.number().int().positive().max(CAVE_V2_RECRUIT_CAP).optional(),quote}),
  z.strictObject({kind:z.literal('exchangeQiPool'),itemId:z.enum(['healing_pill','insight_pill']),quantity:int.min(1).max(3),quote}),
  z.strictObject({ kind: z.literal('refineOre'), amount: int.min(1) }),
  z.strictObject({
    kind: z.literal('encounter'),
    instanceId: instance,
    choiceIndex: int.max(1),
  }),
  z.strictObject({ kind: z.literal('dismissEncounter'), instanceId: instance }),
  z.strictObject({ kind: z.literal('lockItem'), instanceId: instance }),
  z.strictObject({ kind: z.literal('sellGongfaBook'), instanceId: instance, quantity: int.min(1) }),
  z.strictObject({
    kind: z.literal('sellEquipmentInstances'),
    instanceIds: z.array(instance).refine(validEquipmentSaleIds),
  }),
  z.strictObject({
    kind: z.literal('sell'),
    quality: z.enum(ITEM_QUALITY_IDS),
  }),
]);
export type ClientAction = z.infer<typeof clientActionSchema>;
export const CULTIVATION_NUMERIC_VERSION = 3 as const;
export const ATTRIBUTE_RULES_VERSION = 2 as const;
export const QI_SYNC_PROTOCOL = 5;
export const qiRequestIdSchema = z.string().regex(/^[0-9a-f]{32}$/);
export const syncRequestSchema = z.strictObject({
  clientPetRulesVersion: z.literal(3).optional(),
  clientTribulationRulesVersion: z.literal(1).optional(),
  clientSkillSystemVersion: z.literal(SKILL_SYSTEM_VERSION),
  clientQiV2: z.literal(2).optional(),
  clientQiEconomyRulesVersion: z.literal(QI_ECONOMY_RULES_VERSION).optional(),
  clientAttributeRulesVersion: z.literal(ATTRIBUTE_RULES_VERSION),
  clientCultivationRulesVersion: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).optional(),
  clientNumericVersion: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).optional(),
  baseVersion: z
    .number()
    .int()
    .min(1)
    .max(Number.MAX_SAFE_INTEGER - 1),
  actions: z.array(clientActionSchema).max(100),
  qiRequestId: qiRequestIdSchema.optional(),
});
export interface SyncResponse {
  /** 邮箱角标仅供显示，领取仍需服务端独立校验。 */
  inboxAttention?: boolean;
  tribulationRulesVersion?: 1;
  qiEconomyCapability?: 1;
  qiQuoteRefresh?: true;
  /** Original write version. A quote-refresh conflict may certify just the committed prefix. */
  qiActionCommit?: { version: number; requestId?: string };
  qiEconomyRulesVersion?: 1 | 2;
  qiV2Capability?: 2;
  skillSystemVersion: typeof SKILL_SYSTEM_VERSION;
  attributeRulesVersion: typeof ATTRIBUTE_RULES_VERSION;
  version: number;
  serverNow: number;
  /** Active rules can differ from a legacy snapshot awaiting the first empty migration sync. */
  economicRulesVersion?: 2;
  economicVersion?: 2 | 3;
  /** 服务端已结算时间保留的毫秒余量；旧响应缺省为0。请求不接受此字段。 */
  pendingMs?: number;
  state: PlayerState;
  tickSummary?: TickSummary;
  actionResults: unknown[];
  message?: string;
}
export const SYNC_INTERVAL_MS = 360000;
export const IDLE_SYNC_INTERVAL_MS = 540000;
export const FOREGROUND_SYNC_COOLDOWN_MS = 120000;
/** 只检查心跳是否到期，不是网络请求间隔。 */
export const SYNC_HEARTBEAT_POLL_MS = 10000;
/** 自动故障重试：6/12/24分钟，之后最多每30分钟一次。 */
export const SYNC_RETRY_MAX_MS = 30 * 60000;
/** Random/valuable actions never receive a speculative success result. */
export function hasQiActionQuote(action: ClientAction) {
  return action.kind === 'skill' ? 'quote' in action.command && !!action.command.quote : 'quote' in action && !!action.quote;
}
export function requiresImmediateSync(a: ClientAction): boolean {
  if (a.kind==='growth' && (a.command.type==='estate'||a.command.type==='readWorldLetter')) return true;
  if (a.kind === 'recruitServant' || a.kind === 'exchangeQiPool' || a.kind === 'withdrawQi' || hasQiActionQuote(a)) return true;
  if (a.kind === 'skill' && a.command.type === 'evolve') return true;
  // 本地只预演可确定重放的操作。带随机掉落的原石精炼仍单独结算。
  if (a.kind === 'map' && ['travel', 'lesson', 'move'].includes(a.command.type)) return false;
  if (a.kind === 'growth' && ['refine', 'companions'].includes(a.command.type)) return false;
  return ![
    'story',
    'assign',
    'balance',
    'preset',
    'upgradeFacility',
    'upgradeRoot',
    'upgradeArray',
    'lockItem',
    'skill',
  ].includes(a.kind);
}

/** V4 transactions retain their request identity until the authoritative receipt is recovered. */
export function isDailyProgressionAction(a:ClientAction):boolean {
  return a.kind==='spiritPool'||(a.kind==='commerce'&&a.command.type==='buy'&&a.command.locationId==='qixian')||a.kind==='artifact'||a.kind==='travel'||a.kind==='system'||a.kind==='dailyRealm'||a.kind==='growth'&&a.command.type==='enhance'||a.kind==='disciples'||a.kind==='sumeru'||a.kind==='fishing'||a.kind==='growth'&&a.command.type==='buySupply'||a.kind==='world'&&['arena','arenaLadder','tower','towerSweep','xuanluChallenge','xuanluSweep','foundry'].includes(a.command.type)||a.kind==='map'&&['sweep','autoRun','streetFight'].includes(a.command.type);
}

/** 客户端和服务端共同决定哪些操作可按原请求号取回结果。保留各玩法原有的拒绝与回滚规则。 */
export function requiresProgressionReceipt(action: ClientAction) {
  switch (action.kind) {
    case 'map':
      return requiresImmediateSync(action);
    case 'growth':
      return isDailyProgressionAction(action) ||
        ['estate','readWorldLetter','usePill','learnBlueprint','useRingBag','discardConsumable'].includes(action.command.type);
    case 'sect':
      return ['retreat','deepRetreat','buyWorkshopTool','bounty','tournament'].includes(action.command.type);
    default:
      return isDailyProgressionAction(action);
  }
}
