import {executeDailyRealm, type DailyRealmCommand} from '@xianxia/shared';
import { executeSumeru, type SumeruCommand } from '@xianxia/shared';
import { executeSystem, type SystemCommand } from '@xianxia/shared';
import { systemReasonText } from '../lib/systemPresentation';
import { autoRunSecretRealm } from '@xianxia/shared';
import {challengeXuanlu,sweepXuanlu} from '@xianxia/shared';
import {XUANLU_ACTION_MESSAGES} from '../utils/xuanluFeedback';
import { sweepWendingTower } from '@xianxia/shared';
import { buyProgressionSupply } from '@xianxia/shared';
import { executeForging } from '@xianxia/shared';
import { doDailySectRetreat, buyWorkshopTool } from '@xianxia/shared';
import { enableManualTribulation } from '@xianxia/shared';
import { executePetAction, migratePetsV3, queryPetOffer, type PetAction, type PetCommand } from '@xianxia/shared';
import type { PetReceipt } from '../services/petActions';
import { formatEncounterReceipt } from '../lib/encounterPresentation';
import { formatGameNumber } from '../utils/formatNumber';
import {
  planCaveAssignments,
  sameAssignments,
  type CaveAssignments,
} from '../lib/caveDispatch';
import {
  announceBreakthrough,
  announceTribulationFailure,
} from '../services/breakthroughPresentation';
import { equipTitle } from '@xianxia/shared';
import { syncClient } from '../services/syncClient';
import {
  getWorldCycleStatus,
  CYCLE_CONFIG,
  TRIAL_CONFIG,
  challengeSectForbidden,
  challengeWendingTower,
  claimWendingDailyReward,
  challengeSwordArena,
  enterSectTournament,
  type TournamentScope,
  type TournamentTrack,
  prepareDajinPortal,
  buyTianchuanFairItem,
  type TrialDetail,
  type ClientAction,
  type CommerceBattleDetail,
  bribeGatekeeper,
  buyCommerceItem,
  challengeCommerceGolem,
  getCommerceGolem,
} from '@xianxia/shared';
import {
  getItemConfig,
  getSpiritArrayLevel,
  CRAFTING_CONFIG,
  executeAlchemy,
  enhanceEquipment,
  feedNatalArtifact,
  refineMaterialTier,
  setActiveCompanions,
  feedPillToCompanion,
  useCraftedPill,
  SECTS,
} from '@xianxia/shared';
import {
  getMapDayKey,
  applyDailyStaminaReset,
  exploreSecretRealm,
  MAP_CONFIG,
  retreatExpedition,
  travelToNode,
  resolveSecretEncounter,
  claimMilestoneChest,
  sweepSecretRealm,
  moveMudRoom,
  buyCityItem,
  claimWandererGift,
  buyWandererTrade,
  appeaseCitySect,
  type ExploreDetail,
} from '@xianxia/shared';
/**
 * 本地推演状态仓库（Ticket 1.2 演示壳）：
 * - 每秒整数秒调用 applyTimeTick 驱动视觉（符合引擎整数秒时间契约）；
 * - 渡劫/测灵根使用本地占位密钥经 keyedUniform 派生 roll——
 *   仅用于当前演示壳；Phase 4 同步服务接管后，roll 一律由服务端生成
 *   并持久化于 action_logs，客户端不得自产随机值（防作弊红线）。
 */

import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import {
  learnSkillFromManual,
  upgradeSkill,
  equipOriginSkill,
  setActiveSkillOrder,
  togglePassiveSkill,
  equipGear,
  unequipGear,
  type EquipmentSlot,
} from '@xianxia/shared';
import { SECT_RULE_LABELS } from '../lib/sectPresentation';
import {
  allowSaveReset,
  clearSectDeskSelections,
  getLocalSaveResetId,
  LOCAL_SAVE_FAILED,
  LOCAL_SAVE_KEY,
  LOCAL_SAVE_READ_FAILED,
  LOCAL_SAVE_REPLACED,
  type LoadedLocalSave,
  type LocalSaveIdentity,
  type LocalSaveProblem,
  LOCAL_SAVE_STALE,
  LOCAL_SAVE_UNREADABLE,
  readLocalSave,
  readSaveRecovery,
  replaceLocalSave,
  restartLocalSave,
  sameSaveIdentity,
  writeLocalSave,
} from './localSave';
import { canWriteLocalSave, localWriterMessage, usesIndexedLocalSave } from './localWriter';
import { withIndexedLocalSave } from './indexedLocalSave';
import {
  advanceSectDay,
  joinSect,
  promoteSectRank,
  claimSectSalary,
  completeSectBounty,
  doDailyPreach,
  buySectShopItem,
  startSectDuty,
  cancelDutyChange,
  scheduleDutyChange,
  redeemSectManual,
  type SectDutyId,
  type SectDutyChange,
  betraySect,
  appeaseSectHostility,
  addItem,
  removeItem,
  toggleItemLock,
  batchSellByQuality,
  sellEquipmentInstances,
  sellGongfaBook, evolveGongfa,
  getInventoryPillCounts,
  countUnlockedItem,
  clonePlayerState,
  realmMeets,
  getRealmConfig,
  SECT_CONFIG,
  unitsToMicros,
  type SectId,
  type AppeasementMethod,
  type ItemQuality,
  type GameActionResult,
  applyTimeTick,
  accumulateWholeSeconds,
  applyCultivationTime,
  migrateCultivationV3,
  migrateCultivationRulesV2,
  getCultivationTutorial,
  settleCultivationRulesCutover, settleQiEconomyCutover, migrateQiEconomyV1, settleQiV2Cutover, migrateQiEconomyV2,
  replayAction,
  creditResourceMicro, withdrawQiEconomy, type QiEscrowResource, withQiActionQuote,
  settleCultivationCutover,
  assignServants,
  autoBalanceFood,
  applyCavePreset,
  refineRawOre,
  resourceUnits,
  resolveEncounterChoice,
  dismissEncounter,
  upgradeCaveFacility,
  useLongevityPill,
  POJING,
  LONGEVITY_PILLS,
  CULTIVATION_MICROS_PER_POINT,
  isValidRngKeyPart,
  RNG_KEY_PART_MAX,
  type CaveFacilityId,
  attemptMidStageBreakthrough,
  attemptRealmBreakthrough,
  createInitialPlayerState,
  keyedUniform,
  SPIRIT_ELEMENTS,
  testSpiritRoots,
  upgradeSpiritArray,
  upgradeSpiritRoot,
  type ElementId,
  type TestSpiritRootsResult,
  type UpgradeSpiritRootResult,
  type UpgradeSpiritArrayResult,
  type PlayerState,
  type TickSummary,
} from '@xianxia/shared';

// A standalone install activates only for an explicitly configured build. Cloud
// projection always follows the last server-confirmed state, never this instant.
const localCutoverMs = Date.parse(import.meta.env.VITE_CULTIVATION_BALANCE_EFFECTIVE_AT ?? '');
const localQiV2At = Date.parse(import.meta.env.VITE_QI_ECONOMY_V2_EFFECTIVE_AT ?? '');
const localQiAt = Date.parse(import.meta.env.VITE_QI_ECONOMY_EFFECTIVE_AT ?? '');
const localQiReady = (now: number, rulesAt: number) => Number.isSafeInteger(localQiAt) && localQiAt >= rulesAt && now >= localQiAt;
const localRulesAt = Date.parse(import.meta.env.VITE_CULTIVATION_RULES_EFFECTIVE_AT ?? '');
const localRulesReady = (now: number, numericAt: number) =>
  Number.isSafeInteger(localRulesAt) && localRulesAt >= numericAt && now >= localRulesAt;
const localCutoverReady = (now: number) =>
  Number.isSafeInteger(localCutoverMs) && localCutoverMs >= 0 && now >= localCutoverMs;
function createLocalPlayerBeforeTribulation(now: number) {
  const player = createInitialPlayerState();
  if (!Number.isFinite(localCutoverMs) && !Number.isFinite(localRulesAt) && !Number.isFinite(localQiAt) &&
      (!Number.isFinite(localQiV2At) || now >= localQiV2At)) {
    return migrateQiEconomyV2(migrateCultivationRulesV2(migrateCultivationV3(player,now),now),now,true);
  }
  if (!localCutoverReady(now)) return player;
  const modern = migrateCultivationV3(player, localCutoverMs);
  if (!localRulesReady(now, localCutoverMs)) return modern;
  const playerV2 = migrateCultivationRulesV2(modern, localRulesAt);
  const initial = localQiReady(now,localRulesAt) ? migrateQiEconomyV1(playerV2,localQiAt) : playerV2;
  return Number.isSafeInteger(localQiV2At) && now >= localQiV2At && localQiV2At >= (initial.qiEconomy?.migration.effectiveAt ?? localRulesAt)
    ? migrateQiEconomyV2(initial,localQiV2At,true) : initial;
}

function createLocalPlayer(now: number) { return enableManualTribulation(createLocalPlayerBeforeTribulation(now)); }

const initialPlayerView = {
  activeTab: 'cultivate',
  cultivateView: 'meditate',
  neishiPanel: 'gear',
  gongfaFocusId: null,
  gongfaDestination: null,
  gearJourney: null,
  rootJourney: null,
  lastSummary: null,
  offlineSummary: null,
} as const;

/** 本地占位密钥（Phase 4 由服务端私有密钥替代） */
const DEV_KEY_LOW = 0x1a2b3c4d;
const DEV_KEY_HIGH = 0x5e6f7081;

/** 灵根元素 ID → 中文名（展示文案用，不裸拼 ID） */
const ELEMENT_NAMES: Record<ElementId, string> = SPIRIT_ELEMENTS.reduce(
  (map, element) => ({ ...map, [element.id]: element.name }),
  {} as Record<ElementId, string>,
);

export type TabId =
  | 'cultivate'
  | 'cave'
  | 'sect'
  | 'map'
  | 'inventory'
  | 'skills'
  | 'roots'
  | 'market'
  | 'bag'
  | 'beasts'
  | 'bestiary'
  | 'friends'
  | 'system';
/** 修炼 Tab 内部子视图（GDD 五大主 Tab 未单列灵根，由修炼页承载） */
export type CultivateView = 'meditate' | 'roots';

export interface TribulationFeedback {
  success: boolean;
  message: string;
}

export type SectCommand =
  | { type: 'join'; sectId: SectId }
  | { type: 'promote' }
  | { type: 'salary' }
  | { type: 'bounty'; bountyId: string }
  | { type: 'preach' }
  | { type: 'retreat'; tier?: 'foundation'|'jindan'|'yuanying' }
  | { type: 'buyWorkshopTool'; profession: 'alchemy' | 'forging'; itemId: string }
  | { type: 'buy'; sectId: SectId; itemId: string }
  | { type: 'study'; itemId: string }
  | { type: 'dutyStart'; dutyId: SectDutyId }
  | { type: 'dutyChange'; change: SectDutyChange; when: 'roundEnd' | 'now' }
  | { type: 'dutyCancel' }
  | { type: 'betray' }
  | { type: 'appease'; sectId: SectId; method: AppeasementMethod }
  | { type: 'tournament'; scope: TournamentScope; track: TournamentTrack };
type LocalResult<T> = T | Promise<T>;
type LocalChange = Partial<Pick<GameStore, 'player' | 'pills' | 'devNonce' | 'lastSummary' | 'offlineSummary'>>;
let localSession = new AbortController();
let localRead: Promise<void> | undefined;
let pendingLocalWrite: Promise<unknown> | undefined;

export interface ActionFeedback {
  ok: boolean;
  pending?: boolean;
  message: string;
  completion?: Promise<this>;
}

interface RecoveryFeedback extends ActionFeedback {
  invalidated?: boolean;
}

export function settledLocalAction<T extends ActionFeedback>(feedback: T): T | Promise<T> {
  return feedback.completion ?? feedback;
}

function commitFeedback<T extends ActionFeedback>(result: LocalResult<string | null>, success: () => T): T | ActionFeedback {
  const finish = (error: string | null) => error ? { ok: false, message: error } : success();
  return result instanceof Promise
    ? { ok: false, pending: true, message: '正在保存本地操作', completion: result.then(finish) }
    : finish(result);
}

function loadLocal(now: number): LocalResult<LoadedLocalSave> {
  const captureQiSource = Number.isSafeInteger(localQiAt) && now >= localQiAt;
  if (!usesIndexedLocalSave()) return readLocalSave(localCutoverReady(now), localStorage, canWriteLocalSave(), captureQiSource);
  return withIndexedLocalSave('readonly', localSession.signal,
    (slots) => readLocalSave(localCutoverReady(now), slots, false, captureQiSource))
    .catch(() => ({ error: LOCAL_SAVE_READ_FAILED }));
}

const ACTION_MESSAGES: Record<string, string> = {
  ...XUANLU_ACTION_MESSAGES,
  cultivation_source_paused: '旧修为收益调整中，此操作暂不可用',
  invalid_duty: '差事无效，请重新选择',
  duty_active: '已有差事，请通过管理差事调整',
  duty_inactive: '当前没有差事',
  duty_paused: '差事已暂停，可恢复或立即调整',
  duty_no_pending_change: '当前没有排队的指令',
  commerce_gate_open: '主阁门禁已解，无需再次打点',
  commerce_floor_locked: '尚未解锁该楼层',
  commerce_floor_order: '请依次挑战当前守阁甲人',
  invalid_commerce_state: '商盟进度或账目异常，请刷新后重试',
  unknown_sect: '未找到此宗门',
  realm_too_low: '需达练气期方可拜师',
  already_in_sect: '已有师门，请先处理当前师承',
  sect_hostile: '此门视你为仇敌，请先化解仇恨',
  inventory_full: '纳戒已满，请先整理物品',
  promotion_requirements: '境界或宗门贡献不足，暂不可晋升',
  not_in_sect: '尚未拜入宗门',
  salary_already_claimed: '今日俸禄已领取',
  duty_requirements: '仅可执行当前境界差事，进阶差事还需对应灵根达标',
  bounty_realm_required: '仅可交付当前境界的悬赏',
  retreat_already_claimed: '今日已闭关，明日零时重置',
  retreat_rules_required: '请使用新版修炼规则进行闭关',
  retreat_realm_required: '筑基起可选择对应境界的闭关',
  retreat_storage_full: '修为储备空间不足，请先突破；闭关令和次数均未消耗',
  workshop_realm_required: '筑基后方可使用此炉鼎',
  workshop_tool_owned: '已持有此炉鼎，无需重复购买',
  sect_donation_removed: '灵材捐献已停用，请交付丹药或副本物资',
  bounty_already_completed: '此悬赏今日已完成，转派也不可重复领取',
  tournament_already_entered: '今日已参加过这场大比，明日再来',
  tournament_track_unavailable: '当前境界没有对应的大比场次',
  chuanguo_not_qualified: '需当日宗门大比进入前八，方可报名川国大比',
  insufficient_materials: '所需材料不足，请先经营洞府',
  preach_rank_required: `传功堂需${SECT_RULE_LABELS.preachRankName}及以上职务`,
  preach_already_claimed: '今日已听过讲道',
  cultivation_full: '当前修为已满，请先破境，今日讲道次数不会消耗',
  sect_core_forbidden: '仇恨宗门禁止出售此核心商品',
  library_members_only: '藏书阁只向本门弟子开放',
  shop_rank_required: '当前职务尚未解锁此商品',
  alchemy_exam_failed:'辨药与火候尚欠，请重新参悟后呈交答卷',
  alchemy_exam_required:'尚未达到考核要求',
  alchemy_affinity_required:'导师认可尚未达到五千',
  alchemy_qi_required:'练气后方可拜师',
  use_alchemy_workshop:'请前往丹堂使用正式丹方',
  attribute_pill_limit:'此境此类丹药已服满20颗',
  pill_realm_required:'境界尚不足以承受此丹',
  invalid_crafting_state: '养成数据异常，操作未执行',
  unknown_recipe: '丹方不存在',
  recipe_realm_required: '境界尚未达到此丹方门槛',
  sect_workshop_required: '宗门地火需筑基且真传及以上',
  enhancement_inherit_conflict: '两件装备均已强化，无法合并；请选择 +0 新装备继承',
  equipment_missing_or_max: '该槽位未穿戴装备或已强化至上限',
  artifact_realm_required: '本命法宝需筑基解锁',
  invalid_artifact_feed: '请选择未锁定装备或有效的玄铁数量',
  artifact_max_level: '本期法宝已达最高阶',
  invalid_material_amount: '请指定有效的灵材数量',
  invalid_companion_order: '助战位不足，或包含重复/未契约灵兽',
  companion_missing: '未找到此灵兽',
  not_feed_pill: '此丹药暂不可喂食',
  pill_not_outdated: '仅可喂食低于当前境界的过期丹药',
  companion_maxed: '灵兽等级与亲密度均已满',
  not_injured: '当前没有需要疗愈的伤势',
  use_breakthrough_panel: '破境丹需在修炼页渡劫时服用',
  grade_mismatch: '延寿丹必须与当前境界同阶',
  limit_reached: '本境界延寿丹已达服用上限',
  invalid_map_state: '地图或精力数据异常，操作未执行',
  sweep_token_missing:'扫荡令不足，请前往宗门坊市购置',
  supply_daily_limit:'今日可购数量不足，子时补货',
  supply_realm_required:'当前境界尚未开放此物资',
  tower_sweep_claimed:'今日已扫荡问鼎碑，明日可再扫荡',
  tower_sweep_floor:'只能扫荡历史已通关且今日未登临的层数',
  tower_salary_retired:'问鼎俸禄已改为每日爬塔与扫荡奖励',
  forging_refine_required:'请先选择未锁定的打造装备',
  forging_refine_max:'各项打造属性已达120%上限',
  forging_refine_stone_missing:'洗练石不足，请向炼器师购买',
  insufficient_stamina: '精力不足，待明日再行',
  secret_realm_locked: '尚未达到此秘境所需境界',
  realm_daily_limit: '此秘境的今日历练次数已用尽，明日再来',
  map_travel_required: '请先前往该秘境',
  secret_encounter_pending: '尚有秘境奇遇待抉择，请先处理',
  realm_cleared: '此秘境已开荒完毕，可一键历练',
  expedition_path_required: '请先选择一条路',
  expedition_path_invalid: '段末关卡不可择路，请直接迎战',
  expedition_at_checkpoint: '已在本段起点，无需重新开始',
  no_secret_encounter: '这段机缘已经了结',
  invalid_choice: '请选择有效的奇遇选项',
  sweep_not_unlocked: '需击败守关 Boss 后方可一键历练',
  invalid_sweep_count: '请指定有效的历练次数',
  milestone_locked: '探索度尚未达标，或守关 Boss 尚未击败',
  chest_already_claimed: '此宝箱已经领取',
  wrong_city_room: '请先前往对应街区',
  room_not_connected: '两地不相邻，请沿街路前行',
  wanderer_not_here: '今日散修不在此处',
  wanderer_already_claimed: '今日已与散修交换见闻',
  wanderer_trade_exhausted: '今日特价已售罄',
  map_nonce_overflow: '历练记录已达安全上限',
  invalid_loadout: '配装数据异常，操作未执行',
  not_skill_manual: '此物不是可学习的功法秘籍',
  skill_already_learned: '已学会此功法，可前往内视升重',
  skill_sect_required: '此功法需要对应宗门师承',
  skill_unlearned_or_max: '功法未学会或已达最高重',
  skill_not_learned: '需先学习对应功法',
  invalid_skill_order: '出战槽位不足，或含未学招式/重复招式',
  passive_capacity_full: '识海容量已满，请先卸下其他被动',
  not_equipment: '此物尚不可穿戴',
  empty_gear_slot: '装备槽为空',
  insufficient_qi: '灵气不足，请先静候聚灵',
  insufficient_currency: '灵石或宗门贡献不足',
  insufficient_health: '气血不足以支付此代价',
  not_hostile: '当前无须化解仇恨',
  intimidation_realm_required: `需${SECT_RULE_LABELS.intimidationRealmName}及以上方可威慑`,
  item_locked: '物品已锁定，请先解锁',
  item_missing: '物品已不在纳戒中',
  skill_realm_required: '境界尚未达到传承要求',
  stale_skill_offer: '传承条件已变化，请核对门派与境界',
  skill_spirit_pool_required: '当前聚灵阵容量无法支付实扣灵气',
  nothing_to_sell: '没有符合条件的可售物品',
  resource_overflow: '资源达到安全上限，操作未执行',
};
function consumePill(player: PlayerState, id: string): PlayerState {
  const entry = player.inventory.find((i) => i.itemId === id && !i.locked);
  return entry ? removeItem(player, entry.instanceId, 1).nextState : player;
}
function debugSectPlayer(initial: PlayerState) {
  let player = clonePlayerState(initial);
  if (player.qiV2 && !player.qiV2.rootTested)
    player = testSpiritRoots(player,DEV_KEY_LOW,DEV_KEY_HIGH).nextState;
  else if (!player.qiV2 && !player.spiritRoots.fateRemark)
    player.spiritRoots = testSpiritRoots(createInitialPlayerState(),DEV_KEY_LOW,DEV_KEY_HIGH).nextState.spiritRoots;
  if (!realmMeets(player, 'qi')) {
    player.realm = {
      realmId: 'qi',
      periodIndex: 0,
      layer: 1,
      cultivationMicro: player.numericVersion === 3 ? player.realm.cultivationMicro : 0,
    };
    player.lifespan.base = getRealmConfig('qi').baseLifespan;
  }
  const balance =
    player.resources.spiritStone + unitsToMicros(SECT_CONFIG.debug.spiritStones);
  if (Number.isSafeInteger(balance)) player.resources.spiritStone = balance;
  return player;
}

function debugGrowthPlayer(initial: PlayerState) {
  let p = debugSectPlayer(initial);
  if (!realmMeets(p, 'foundation')) {
    p.realm = {
      realmId: 'foundation',
      periodIndex: 0,
      layer: 1,
      cultivationMicro: p.numericVersion === 3 ? p.realm.cultivationMicro : 0,
    };
    p.lifespan.base = getRealmConfig('foundation').baseLifespan;
  }
  p.natalArtifact.unlocked = true;
  if (!p.sect.currentSectId) {
    const sect = SECTS.find((s) => p.sect.sectRelations[s.id] !== 'hostile');
    if (sect) p = joinSect(p, sect.id).nextState;
  }
  if (
    p.sect.currentSectId &&
    (p.sect.rank ?? 0) < CRAFTING_CONFIG.sectWorkshop.minRank
  )
    p.sect.rank = CRAFTING_CONFIG.sectWorkshop.minRank;
  for (const id of ['herb', 'iron', 'spiritStone'] as const) {
    const total =
      p.resources[id] + unitsToMicros(CRAFTING_CONFIG.debug.resourceUnits);
    if (Number.isSafeInteger(total)) creditResourceMicro(p, p.resources, id, unitsToMicros(CRAFTING_CONFIG.debug.resourceUnits));
  }
  p.spiritQi = Math.max(
    p.spiritQi,
    Math.min(
      CRAFTING_CONFIG.debug.spiritQi,
      getSpiritArrayLevel(p.spiritArrayLevel, p.qiEconomyRulesVersion).poolCapacity,
    ),
  );
  for (const item of CRAFTING_CONFIG.debug.items) {
    const r = addItem(p, item.itemId, item.quantity);
    if (r.ok) p = r.nextState;
  }
  return p;
}

export type SkillCommand =
  | { type: 'learn' | 'gear'; instanceId: number }
  | { type: 'upgrade' | 'evolve' | 'passive'; skillId: string }
  | { type: 'origin'; skillId: string | null }
  | { type: 'order'; ids: string[] }
  | { type: 'unequip'; slot: EquipmentSlot };
export type MapCommand = Extract<ClientAction, { kind: 'map' }>['command'];
export interface MapFeedback extends ActionFeedback {
  detail?: ExploreDetail;
}
export type GrowthCommand =
  | Extract<Extract<ClientAction,{kind:'growth'}>['command'],{type:'alchemy'|'forging'|'buySupply'}>
  | { type: 'craft'; recipeId: string; useSectFire: boolean }
  | { type: 'enhance'; slot: EquipmentSlot }
  | { type: 'artifact'; instanceIds: number[]; iron: number }
  | { type: 'refine'; materialId: string; batches: number }
  | { type: 'donate'; materialId: string; amount: number }
  | { type: 'usePill'; instanceId: number }
  | { type: 'companions'; ids: string[] }
  | { type: 'feedCompanion'; companionId: string; pillInstanceId: number };
export interface GrowthFeedback extends ActionFeedback {
  patterned?: boolean;
  failed?: boolean;
}
export type WorldCommand = Extract<ClientAction, { kind: 'world' }>['command'];
export interface WorldFeedback extends ActionFeedback {
  detail?: TrialDetail;
}
export type CommerceCommand = Extract<ClientAction, { kind: 'commerce' }>['command'];
export interface CommerceFeedback extends ActionFeedback {
  detail?: CommerceBattleDetail;
}
interface GameStore {
  dailyRealmAction: (command: DailyRealmCommand) => ActionFeedback;
  sumeruAction: (command: SumeruCommand) => ActionFeedback;
  systemAction: (command: SystemCommand) => ActionFeedback;
  commerceAction: (command: CommerceCommand) => CommerceFeedback;
  equipPlayerTitle: (titleId: string) => ActionFeedback;
  worldAction: (command: WorldCommand) => WorldFeedback;
  debugNextCycle: () => LocalResult<string | null | undefined>;
  debugTrialRealm: (realm: 'jindan' | 'yuanying') => LocalResult<string | null | undefined>;

  petAction: (intent: PetCommand | PetAction) => {ok: boolean; message: string; pending?: boolean; receipt?: PetReceipt};
  growthAction: (command: GrowthCommand) => GrowthFeedback;
  debugGrowthStart: () => LocalResult<string | null | undefined>;
  mapAction: (command: MapCommand) => MapFeedback;
  debugCrossDay: () => LocalResult<string | null | undefined>;
  skillAction: (command: SkillCommand) => ActionFeedback;
  neishiPanel: 'gear' | 'skills' | 'companions' | 'training';
  setNeishiPanel: (panel: 'gear' | 'skills' | 'companions' | 'training') => void;
  openSkillLoadout: (skillId?: string) => void;
  gongfaFocusId: string | null;
  gongfaDestination: 'library' | 'duties' | 'array' | number | null;
  visitGongfaDestination: (destination: 'library' | 'duties' | 'array' | number, fromSkill?:string) => void;
  gearJourney: { slot: EquipmentSlot; candidateId: number | null; generation: number; saveEpoch: number; returning: boolean } | null;
  visitGearBag: (slot: EquipmentSlot, candidateId: number | null) => void;
  returnToGear: () => void;
  clearGearJourney: () => void;
  rootJourney: { facility: CaveFacilityId; element: ElementId; generation: number; saveEpoch: number; returning: boolean } | null;
  visitRootMaterialSource: (facility: CaveFacilityId, element: ElementId) => void;
  returnToRootArray: () => void;
  clearRootJourney: () => void;
  returnToGongfaFromArray: () => void;
  player: PlayerState;
  sectAction: (command: SectCommand) => ActionFeedback;
  lockItem: (instanceId: number) => ActionFeedback;
  sellInventory: (quality: ItemQuality) => ActionFeedback;
  sellEquipment: (instanceIds: readonly number[]) => ActionFeedback;
  sellManual: (instanceId: number, quantity: number) => ActionFeedback;
  inventorySaveEpoch: number;
  localSaveResetId?: string;
  localSaveRevision: number;
  localSaveSource?: string | null;
  localSaveProblem: LocalSaveProblem | null;
  debugSectStart: () => LocalResult<string | null | undefined>;
  offlineSummary: TickSummary | null;
  clockAtMs: number;
  pendingMs: number;
  booted: boolean;
  storageMessage: string | null;
  /** 展示兼容投影，消耗/出售只读取 player.inventory。 */
  pills: Record<string, number>;
  initialize: () => LocalResult<void>;
  leaveLocalSession: () => void;
  advanceClock: (nowMs: number) => void;
  saveLocal: (change?: LocalChange) => LocalResult<string | null>;
  refreshLocalSave: (force?: boolean) => LocalResult<boolean>;
  simulateOffline: (seconds: number) => LocalResult<string | null | undefined>;
  dismissOffline: () => void;
  dispatchServants: (
    baseline: CaveAssignments,
    target: CaveAssignments,
    options?: { reactivate?: boolean; syncNow?: boolean },
  ) => ActionFeedback & { sync?: Promise<void> };
  assign: (id: CaveFacilityId, delta: number) => LocalResult<string>;
  balance: () => LocalResult<string>;
  preset: (id: string) => LocalResult<string>;
  upgradeFacility: (id: CaveFacilityId) => LocalResult<string>;
  economyV2Action: (action: Extract<ClientAction,{kind:'recruitServant'|'exchangeQiPool'}>) => ActionFeedback;
  withdrawQi: (from: 'pool' | 'escrow', resource: QiEscrowResource, amount: number) => ActionFeedback;
  refineAll: () => ActionFeedback & {
    detail?: NonNullable<ReturnType<typeof refineRawOre>['detail']>;
  };
  chooseEncounter: (id: number, choice: number | null) => ActionFeedback;
  grantPills: () => LocalResult<string | null | undefined>;
  takeLongevity: () => LocalResult<string>;
  lastSummary: TickSummary | null;
  activeTab: TabId;
  cultivateView: CultivateView;
  isDark: boolean;
  devNonce: number;
  /** 每秒一次：整数秒入账（本地推演） */
  debugTimeScale: 1 | 10 | 20;
  setDebugTimeScale: (scale: 1 | 10 | 20) => void;
  tick: () => void;
  setActiveTab: (tab: TabId) => void;
  setCultivateView: (view: CultivateView) => void;
  toggleTheme: () => void;
  /** 凡人期测灵根 */
  testRoots: () => ActionFeedback & {
    detail?: TestSpiritRootsResult['detail'];
  };
  upgradeRoot: (element: ElementId) => ActionFeedback & {
    detail?: UpgradeSpiritRootResult['detail'];
  };
  upgradeArray: () => ActionFeedback & {
    detail?: UpgradeSpiritArrayResult['detail'];
  };
  midBreakthrough: () => ActionFeedback;
  realmBreakthrough: (options?: { pillCount?: number; demonPillCount?:number }) => ActionFeedback & {
    feedback?: TribulationFeedback;
  };
  resetPlayer: (confirmed?: { source: LocalSaveIdentity; raw: string }) => RecoveryFeedback;
  readRecovery: (source: LocalSaveIdentity) => Promise<ReturnType<typeof readSaveRecovery>>;
  retryReadLocalSave: () => Promise<'same-character' | 'current-character' | null>;
}

export const useGameStore = create<GameStore>()(
  persist(
    (set, get) => ({
      player: createInitialPlayerState(),
      ...initialPlayerView,
      equipPlayerTitle: (titleId) => {
        const online = syncClient.queue({ kind: 'equipTitle', titleId });
        if (online) return online;
        const result = equipTitle(get().player, titleId);
        if (!result.ok) return { ok: false, message: result.reason === 'title_locked' ? '称号尚未解锁' : '称号无效' };
        return commitFeedback(get().saveLocal({ player: result.nextState }), () => {
          return { ok: true, message: '称号已佩戴' };
        });
      },
      setNeishiPanel: (neishiPanel) => set({ neishiPanel }),
      openSkillLoadout: (skillId) =>
        set({
          activeTab: 'skills',
          neishiPanel: 'skills',
          gongfaFocusId: skillId ?? null,
          gongfaDestination: null,
          gearJourney: null,
        }),
      visitGongfaDestination: (gongfaDestination, fromSkill) => {
        const activeTab = typeof gongfaDestination === 'number' ? 'bag' : gongfaDestination === 'array' ? 'roots' : 'sect';
        set({ activeTab, gongfaDestination, gearJourney: null, rootJourney: null, gongfaFocusId: gongfaDestination==='array' ? fromSkill??null : null });
      },
      visitGearBag: (slot, candidateId) => set({
        activeTab: 'bag',
        gongfaDestination: null,
        gearJourney: { slot, candidateId, generation: syncClient.getSnapshot().generation,
          saveEpoch: get().inventorySaveEpoch, returning: false },
      }),
      returnToGear: () => {
        const journey = get().gearJourney;
        if (!journey || journey.generation !== syncClient.getSnapshot().generation ||
            journey.saveEpoch !== get().inventorySaveEpoch) {
          set({ activeTab: 'cultivate', gearJourney: null });
          return;
        }
        set({ activeTab: 'inventory', gearJourney: { ...journey, returning: true } });
      },
      clearGearJourney: () => set({ gearJourney: null }),
      visitRootMaterialSource: (facility, element) => set({
        activeTab: 'cave', rootJourney: { facility, element, returning: false,
          generation: syncClient.getSnapshot().generation, saveEpoch: get().inventorySaveEpoch },
      }),
      returnToRootArray: () => {
        const journey = get().rootJourney;
        if (!journey || journey.generation !== syncClient.getSnapshot().generation ||
            journey.saveEpoch !== get().inventorySaveEpoch) {
          set({activeTab:'cultivate',rootJourney:null});
          return;
        }
        set({activeTab:'roots',rootJourney:{...journey,returning:true}});
      },
      clearRootJourney: () => set({rootJourney:null}),
      returnToGongfaFromArray: () => set({activeTab:'skills',rootJourney:null,gongfaDestination:null}),
      skillAction: (command) => {
        const online = syncClient.queue(withQiActionQuote(get().player, { kind: 'skill', command }));
        if (online) return online;
        get().advanceClock(Date.now());
        const player = get().player;
        let result: GameActionResult<unknown>;
        switch (command.type) {
          case 'learn':
            result = learnSkillFromManual(player, command.instanceId);
            break;
          case 'gear':
            result = equipGear(player, command.instanceId);
            break;
          case 'upgrade':
            result = upgradeSkill(player, command.skillId);
            break;
          case 'evolve':
            result = evolveGongfa(player, command.skillId);
            break;
          case 'origin':
            result = equipOriginSkill(player, command.skillId);
            break;
          case 'order':
            result = setActiveSkillOrder(player, command.ids);
            break;
          case 'passive':
            result = togglePassiveSkill(player, command.skillId);
            break;
          case 'unequip':
            result = unequipGear(player, command.slot);
            break;
        }
        if (!result.ok)
          return {
            ok: false,
            message: ACTION_MESSAGES[result.reason] ?? '当前无法完成此操作',
          };
        return commitFeedback(get().saveLocal({
          player: result.nextState,
          pills: getInventoryPillCounts(result.nextState),
        }), () => {
          return {
            ok: true,
            message:
              command.type === 'evolve' ? '功法已进阶至紫阶' :
              command.type === 'upgrade'
                ? '功法精进，重数已提升'
                : command.type === 'learn'
                  ? '功法已悟，收入道藏'
                  : '配装已更新',
          };
        });
      },
      dailyRealmAction: (command) => {
        const online=syncClient.queue({kind:'dailyRealm',command});if(online)return online;
        get().advanceClock(Date.now());
        const r=executeDailyRealm(get().player,command,{keyLow:DEV_KEY_LOW,keyHigh:DEV_KEY_HIGH});
        if(!r.ok)return {ok:false,message:r.reason};
        return commitFeedback(get().saveLocal({player:r.nextState,pills:getInventoryPillCounts(r.nextState)}),()=>({ok:true,message:r.detail?(r.detail.won?'本层已通关，奖励已收入纳戒':'挑战未成，可重试本层'):'阵局已更新'}));
      },
      sumeruAction: (command) => {
        const online = syncClient.queue({kind:'sumeru',command});
        if (online) return online;
        const now = Date.now();
        get().advanceClock(now);
        const result = executeSumeru(get().player,command,{keyLow:DEV_KEY_LOW,keyHigh:DEV_KEY_HIGH},now);
        if (!result.ok) return {ok:false,message:result.reason};
        return commitFeedback(get().saveLocal({player:result.nextState,pills:getInventoryPillCounts(result.nextState)}),()=>({ok:true,message:command.type==='start'?'镇阵已启':'镇压结算完成'}));
      },
      systemAction: (command) => {
        const online = syncClient.queue({kind:'system',command});
        if (online) return online;
        get().advanceClock(Date.now());
        const result = executeSystem(get().player,command,{keyLow:DEV_KEY_LOW,keyHigh:DEV_KEY_HIGH});
        if (!result.ok) return {ok:false,message:systemReasonText(result.reason)};
        const message = result.detail.message;
        return commitFeedback(get().saveLocal({player:result.nextState,pills:getInventoryPillCounts(result.nextState)}),()=>({ok:true,message}));
      },
      commerceAction: (command) => {
        const online = syncClient.queue({ kind: 'commerce', command });
        if (online) return online;
        get().advanceClock(Date.now());
        const p = get().player;
        const battle = command.type === 'challenge'
          ? challengeCommerceGolem(p, command.golemId, { keyLow: DEV_KEY_LOW, keyHigh: DEV_KEY_HIGH })
          : undefined;
        const result = battle ?? (command.type === 'bribe' ? bribeGatekeeper(p)
          : command.type === 'buy' ? buyCommerceItem(p, command.locationId, command.itemId)
          : null);
        if (!result || !result.ok) return {
          ok: false,
          message: (result && ACTION_MESSAGES[result.reason]) ?? '此次商盟事务未能成行',
        };
        return commitFeedback(get().saveLocal({ player: result.nextState, pills: getInventoryPillCounts(result.nextState) }), () => {
          const detail = battle?.ok ? battle.detail : undefined;
          const message = detail ? (detail.won ? `破${getCommerceGolem(detail.golemId)?.name}，新楼层已开放` : '甲人尚未战胜，可整备后再试')
            : command.type === 'bribe' ? '门仪已收，筑基阁开放' : '交易完成，物品已收入纳戒';
          return { ok: true, message, detail };
        });
      },
      worldAction: (command) => {
        const online = syncClient.queue({ kind: 'world', command });
        if (online) return online;
        get().advanceClock(Date.now());
        const p = get().player,
          seed = { keyLow: DEV_KEY_LOW, keyHigh: DEV_KEY_HIGH };
        if (command.type === 'fair') {
          const r = buyTianchuanFairItem(p, command.itemId, command.inheritance);
          if (!r.ok)
            return {
              ok: false,
              message:
                ACTION_MESSAGES[r.reason] ?? '本期无法购入，请确认限购、灵石与纳戒容量',
            };
          return commitFeedback(get().saveLocal({
            player: r.nextState,
            pills: getInventoryPillCounts(r.nextState),
          }), () => {
            return {
              ok: true,
              message: `易宝入戒 · ${getItemConfig(command.itemId)?.name} ×${r.detail.quantity}`,
            };
          });
        }
        const r =
          command.type === 'xuanluChallenge'
            ? challengeXuanlu(p,command.floor,command.actionId,seed)
            : command.type === 'xuanluSweep'
              ? sweepXuanlu(p,command.floors,command.dayKey,command.actionId,seed)
            : command.type === 'forbidden'
            ? challengeSectForbidden(p, command.floor, seed, command.inheritance)
            : command.type === 'tower'
              ? challengeWendingTower(p, command.floor, seed)
              : command.type === 'arena'
                ? challengeSwordArena(p, command.sectId, seed)
                : command.type === 'towerSweep'
                  ? sweepWendingTower(p,command.floors)
                : command.type === 'towerSalary'
                  ? claimWendingDailyReward(p, p.stamina.lastResetDayKey)
                  : prepareDajinPortal(p);
        if (!r.ok)
          return {
            ok: false,
            message:
              ACTION_MESSAGES[r.reason] ?? '条件尚未齐备，请核对门槛、逐层进度与领取记录',
          };
        return commitFeedback(get().saveLocal({
          player: r.nextState,
          pills: getInventoryPillCounts(r.nextState),
        }), () => {
          return {
            ok: true,
            message:
              command.type === 'xuanluSweep'
                ? '玄炉扫荡完成，随机炼材已入纳戒'
                : command.type === 'portal'
                ? '界阵已备，大晋篇静候启程'
                : r.detail.report
                  ? r.detail.won
                    ? '试炼告捷，收获已入档'
                    : '此番未胜，调整配招后可重试'
                  : '问鼎俸禄已领取',
            detail: r.detail,
          };
        });
      },
      debugNextCycle: () => {
        if (syncClient.isOnline()) return;
        if (!import.meta.env.DEV) return;
        get().advanceClock(Date.now());
        const p = clonePlayerState(get().player),
          c = getWorldCycleStatus(p.age);
        const target =
          c.type === 'calm'
            ? c.cycleId * CYCLE_CONFIG.periodYears + CYCLE_CONFIG.calmYears
            : (c.cycleId + 1) * CYCLE_CONFIG.periodYears + CYCLE_CONFIG.calmYears;
        p.age = target;
        return get().saveLocal({ player: p });
      },
      debugTrialRealm: (realm) => {
        if (syncClient.isOnline()) return;
        if (!import.meta.env.DEV) return;
        get().advanceClock(Date.now());
        const p = debugGrowthPlayer(get().player);
        if (!realmMeets(p, realm)) {
          p.realm = {
            realmId: realm,
            periodIndex: 0,
            layer: 1,
            cultivationMicro: p.numericVersion === 3 ? p.realm.cultivationMicro : 0,
          };
          p.lifespan.base = getRealmConfig(realm).baseLifespan;
        }
        if (p.sect.currentSectId)
          p.sect.rank = Math.max(
            p.sect.rank ?? 0,
            realm === 'yuanying'
              ? CYCLE_CONFIG.debug.yuanyingRank
              : CYCLE_CONFIG.debug.jindanRank,
          );
        const coins =
          p.resources.spiritStone + unitsToMicros(CYCLE_CONFIG.debug.spiritStones);
        if (Number.isSafeInteger(coins)) p.resources.spiritStone = coins;
        return get().saveLocal({ player: p });
      },
      petAction: (intent) => {
        if (!syncClient.isOnline()) get().advanceClock(Date.now());
        const player = get().player;
        const action = 'kind' in intent ? intent : null;
        const command = 'kind' in intent ? intent.command : intent;
        if (!action && !['starter', 'claimPending', 'active', 'lock', 'claimPotential',
          'claimSect', 'claimHunts', 'hunt', 'claimMilestone'].includes(command.type))
          return {ok: false, message: 'pet_confirmation_required'};
        const offer = queryPetOffer(player, command);
        if (action && (action.actionId !== offer.action.actionId ||
            action.priceVersion !== offer.action.priceVersion || action.petQuote !== offer.action.petQuote))
          return {ok: false, message: 'stale_pet_quote'};
        if (!offer.count) return {ok: false, message: offer.stopReason ?? 'invalid_pet_action'};
        const submitted = action ?? offer.action;
        const online = syncClient.queue(submitted);
        if (online) return online;
        const result = executePetAction(player, submitted, {}, {
          keyLow: DEV_KEY_LOW, keyHigh: (DEV_KEY_HIGH ^ submitted.actionId) >>> 0,
        });
        if (!result.ok) return {ok: false, message: result.reason};
        const nextPetState=migratePetsV3(result.nextState);
        return commitFeedback(get().saveLocal({player: nextPetState,
          pills: getInventoryPillCounts(nextPetState)}),
        () => ({ok: true, message: '灵兽事务已结算', receipt: result.detail}));
      },
      growthAction: (command) => {
        const online = syncClient.queue({ kind: 'growth', command });
        if (online) return online;
        get().advanceClock(Date.now());
        const p = get().player;
        let result: GameActionResult<unknown>,
          message = '养成已完成',
          patterned = false,
          failed = false;
        switch (command.type) {
          case 'buySupply': {
            result=buyProgressionSupply(p,command.itemId,command.quantity);message='物资已收入纳戒';break;
          }
          case 'forging': {
            const r=executeForging(p,command,{keyLow:DEV_KEY_LOW,keyHigh:DEV_KEY_HIGH});result=r;
            if(r.ok)message=r.detail.timed ? '已开炉，5秒后器成' : r.detail.itemId ? `炼器完成 · ${getItemConfig(r.detail.itemId)?.name} ×1` : '器堂事务已完成';
            break;
          }
          case 'alchemy': {
            const r=executeAlchemy(p,command,{keyLow:DEV_KEY_LOW,keyHigh:DEV_KEY_HIGH});result=r;
            if(r.ok)message=command.intent.type==='craft' ? `已开炉 · ${r.detail.batches}炉，每炉15分钟` : r.detail.itemId ? `开炉成丹 · ${getItemConfig(r.detail.itemId)?.name} ×${r.detail.quantity}` : '丹堂事务已完成';
            break;
          }
          case 'craft': return {ok:false,message:'请使用已掌握的丹方炼丹'};
          case 'enhance': {
            const r = enhanceEquipment(p, command.slot, {keyLow:DEV_KEY_LOW,keyHigh:DEV_KEY_HIGH});
            result = r;
            if (r.ok) {message = r.detail.message;failed=!r.detail.success;}
            break;
          }
          case 'artifact': {
            const r = feedNatalArtifact(p, command.instanceIds, command.iron);
            result = r;
            if (r.ok)
              message = `器灵经验 +${r.detail.experience} · 法宝 ${r.detail.level} 阶`;
            break;
          }
          case 'refine': {
            const r = refineMaterialTier(p, command.materialId, command.batches);
            result = r;
            if (r.ok)
              message = `提纯 ${getItemConfig(r.detail.itemId)?.name} +${r.detail.quantity}`;
            break;
          }
          case 'donate':
            return {ok: false, message: '灵材捐献已停用，请前往大殿交付悬赏'};
          case 'companions':
            result = setActiveCompanions(p, command.ids);
            message = '助战阵容已更新';
            break;
          case 'feedCompanion': {
            const r = feedPillToCompanion(p, command.companionId, command.pillInstanceId);
            result = r;
            if (r.ok)
              message = `灵兽经验 +${r.detail.experience} · 亲密 ${r.detail.friendship}`;
            break;
          }
          case 'usePill':
            result = useCraftedPill(p, command.instanceId);
            message = p.inventory.find((i) => i.instanceId === command.instanceId)?.itemId.startsWith('retreat_') ? '闭关令已使用，修为已入账' : '丹药已服，灵效入身';
            break;
        }
        if (!result.ok)
          return {
            ok: false,
            message: ACTION_MESSAGES[result.reason] ?? '当前无法进行此操作',
          };
        return commitFeedback(get().saveLocal({
          player: result.nextState,
          pills: getInventoryPillCounts(result.nextState),
        }), () => {
          return { ok: true, message, patterned, failed };
        });
      },
      debugGrowthStart: () => {
        if (syncClient.isOnline()) return;
        if (!import.meta.env.DEV) return;
        get().advanceClock(Date.now());
        const p = debugGrowthPlayer(get().player);
        return get().saveLocal({ player: p, pills: getInventoryPillCounts(p) });
      },
      mapAction: (command) => {
        const online = syncClient.queue({ kind: 'map', command });
        if (online) return online;
        get().advanceClock(Date.now());
        const player = get().player,
          seed = { keyLow: DEV_KEY_LOW, keyHigh: DEV_KEY_HIGH };
        let result: GameActionResult<unknown>,
          detail: ExploreDetail | undefined,
          message = '行止已记';
        switch (command.type) {
          case 'explore': {
            const r = exploreSecretRealm(player, command.realmId, seed, command.path);
            result = r;
            if (r.ok) detail = r.detail;
            break;
          }
          case 'retreat': {
            const r = retreatExpedition(player, command.realmId);
            result = r;
            if (r.ok) detail = r.detail;
            break;
          }
          case 'choice': {
            const r = resolveSecretEncounter(player, command.choiceIndex, seed);
            result = r;
            if (r.ok) detail = r.detail;
            break;
          }
          case 'chest': {
            const r = claimMilestoneChest(player, command.realmId, command.milestone);
            result = r;
            if (r.ok) detail = r.detail;
            break;
          }
          case 'autoRun': {
            const r=autoRunSecretRealm(player,command.realmId,seed);result=r;if(r.ok)detail=r.detail;break;
          }
          case 'sweep': {
            const r = sweepSecretRealm(player, command.realmId, command.times, seed, command.autoSellEquipment);
            result = r;
            if (r.ok) detail = r.detail;
            break;
          }
          case 'travel':
            result = travelToNode(player, command.nodeId);
            message = '已抵达所选地点';
            break;
          case 'move':
            result = moveMudRoom(player, command.roomId);
            message = '街巷已转，眼前又是一番风景';
            break;
          case 'cityBuy': {
            const r = buyCityItem(player, command.itemId, command.inheritance);
            result = r;
            if (r.ok) message = r.detail.text;
            break;
          }
          case 'wandererGift': {
            const r = claimWandererGift(player);
            result = r;
            if (r.ok) {
              message = r.detail.text;
              detail = {
                kind: 'choice',
                text: message,
                reward: r.detail.reward,
                staminaSpent: 0,
                battles: [],
                reputationGained: 0,
              };
            }
            break;
          }
          case 'wandererTrade': {
            const r = buyWandererTrade(player, command.inheritance);
            result = r;
            if (r.ok) message = r.detail.text;
            break;
          }
          case 'appease':
            result = appeaseCitySect(player, command.sectId, command.method);
            message = '商盟已为你解怨，宗门关系恢复中立';
            break;
        }
        if (!result.ok)
          return {
            ok: false,
            message: ACTION_MESSAGES[result.reason] ?? '当前无法完成此操作',
          };
        return commitFeedback(get().saveLocal({
          player: result.nextState,
          pills: getInventoryPillCounts(result.nextState),
        }), () => {
          if (detail) {
            const income = detail.reward.spiritStones
                ? ` · 灵石 +${formatGameNumber(detail.reward.spiritStones)}`
                : '',
              setback = detail.setback && detail.kind !== 'retreat'
                ? ` · 退回 ${detail.setback.toExploration} / ${MAP_CONFIG.explorationMax}`
                : '';
            message = detail.text + income + setback;
          }
          return { ok: true, message, detail };
        });
      },
      debugCrossDay: () => {
        if (syncClient.isOnline()) return;
        if (!import.meta.env.DEV) return;
        get().advanceClock(Date.now());
        const player = get().player;
        return get().saveLocal({
          player: applyDailyStaminaReset(player, player.stamina.lastResetDayKey + 1),
        });
      },
      sectAction: (command) => {
        const online = syncClient.queue({ kind: 'sect', command });
        if (online) return online;
        get().advanceClock(Date.now());
        const player = advanceSectDay(get().player, Math.floor(Date.now() / 1000));
        let result: GameActionResult<unknown>,
          message = '宗门事务已完成',
          usedDevNonce = false;
        switch (command.type) {
          case 'join': {
            const joined = joinSect(player, command.sectId);
            result = joined;
            if (joined.ok)
              message = joined.detail.giftGranted
                ? '拜师礼成，入门礼已收入纳戒'
                : '重归山门，初始心法已授回；此门入门礼已领取';
            break;
          }
          case 'promote': {
            const r = promoteSectRank(player);
            result = r;
            if (r.ok) message = `晋升${r.detail.name}`;
            break;
          }
          case 'salary': {
            const r = claimSectSalary(player);
            result = r;
            if (r.ok)
              message = `领取俸禄 · 灵石 +${formatGameNumber(r.detail.spiritStones)}`;
            break;
          }
          case 'bounty': {
            const r = completeSectBounty(player, command.bountyId, {
              keyLow: DEV_KEY_LOW,
              keyHigh: DEV_KEY_HIGH,
            });
            result = r;
            if (r.ok) {
              const rewards = [
                r.detail.spiritStones > 0 ? `灵石 +${formatGameNumber(r.detail.spiritStones)}` : '',
                r.detail.contribution > 0 ? `贡献 +${r.detail.contribution}` : '',
                r.detail.reputation > 0 ? `声望 +${r.detail.reputation}` : '',
                ...(r.detail.items ?? []).map((item) => `${getItemConfig(item.itemId)?.name} ×${item.quantity}`),
              ].filter(Boolean);
              message = `悬赏完成 · ${rewards.join(' · ')}`;
            }
            break;
          }
          case 'retreat':
            result = doDailySectRetreat(player,command.tier);
            message = '闭关圆满，对应时长的修为已入账';
            break;
          case 'buyWorkshopTool':
            result = buyWorkshopTool(player, command.profession, command.itemId);
            message = '炉鼎已收入纳戒，炼制费用减免已生效';
            break;
          case 'preach': {
            const r = doDailyPreach(player);
            result = r;
            if (r.ok)
              message = `讲道有悟 · 修为 +${formatGameNumber(r.detail.cultivationGainedMicro / CULTIVATION_MICROS_PER_POINT)}`;
            break;
          }
          case 'buy':
            result = buySectShopItem(player, command.sectId, command.itemId);
            message = '交易完成，物品已收入纳戒';
            break;
          case 'study':
            result = redeemSectManual(player, command.itemId);
            message = '藏卷已研习，可前往功法配招';
            break;
          case 'dutyStart':
            result = startSectDuty(player, command.dutyId);
            message = '差事已开始';
            break;
          case 'dutyChange':
            result = scheduleDutyChange(player, command.change, command.when);
            message = command.when === 'roundEnd' ? '指令已排队，本轮结束后执行' : '差事已调整';
            break;
          case 'dutyCancel':
            result = cancelDutyChange(player);
            message = '已取消排队指令';
            break;
          case 'betray':
            result = betraySect(player);
            message = '师承已断，原门派已将你视为仇敌';
            break;
          case 'appease':
            result = appeaseSectHostility(player, command.sectId, command.method);
            message = '恩怨已了，宗门关系恢复中立';
            break;
          case 'tournament': {
            // 单机：每次报名消耗一个演示序号，避免每天抽到同一份签。
            const devNonce = get().devNonce;
            if (!isValidRngKeyPart(devNonce) || devNonce >= RNG_KEY_PART_MAX)
              return { ok: false, message: '随机操作序号已用尽，请重置演示存档' };
            const r = enterSectTournament(player, command.scope, command.track, {
              keyLow: Math.floor(keyedUniform(DEV_KEY_LOW, DEV_KEY_HIGH, devNonce) * 2 ** 32),
              keyHigh: DEV_KEY_HIGH,
            });
            result = r;
            usedDevNonce = true;
            if (r.ok) message = `大比落幕 · 第 ${r.detail.playerRank} 名`;
            break;
          }
        }
        if (!result.ok)
          return {
            ok: false,
            message: ACTION_MESSAGES[result.reason] ?? '当前无法完成此操作',
          };
        return commitFeedback(get().saveLocal({
          player: result.nextState,
          pills: getInventoryPillCounts(result.nextState),
          ...(usedDevNonce ? { devNonce: get().devNonce + 1 } : {}),
        }), () => {
          return { ok: true, message };
        });
      },
      lockItem: (id) => {
        const online = syncClient.queue({ kind: 'lockItem', instanceId: id });
        if (online) return online;
        const result = toggleItemLock(get().player, id);
        if (!result.ok)
          return {
            ok: false,
            message: ACTION_MESSAGES[result.reason] ?? '锁定失败',
          };
        return commitFeedback(get().saveLocal({
          player: result.nextState,
          pills: getInventoryPillCounts(result.nextState),
        }), () => {
          return {
            ok: true,
            message: result.detail.locked ? '物品已锁定，出售与消耗均会跳过' : '物品已解锁',
          };
        });
      },
      sellInventory: (quality) => {
        const online = syncClient.queue({ kind: 'sell', quality });
        if (online) return online;
        get().advanceClock(Date.now());
        const result = batchSellByQuality(get().player, quality);
        if (!result.ok)
          return {
            ok: false,
            message: ACTION_MESSAGES[result.reason] ?? '出售失败',
          };
        return commitFeedback(get().saveLocal({
          player: result.nextState,
          pills: getInventoryPillCounts(result.nextState),
        }), () => {
          return {
            ok: true,
            message: `售出 ${result.detail.soldCount} 件 · 灵石 +${formatGameNumber(result.detail.spiritStones)}`,
          };
        });
      },
      sellManual: (instanceId, quantity) => {
        const online = syncClient.queue({ kind: 'sellGongfaBook', instanceId, quantity });
        if (online) return online;
        get().advanceClock(Date.now());
        const result = sellGongfaBook(get().player, instanceId, quantity);
        if (!result.ok) return { ok: false, message: ACTION_MESSAGES[result.reason] ?? '秘籍无法出售' };
        return commitFeedback(get().saveLocal({ player: result.nextState }), () => {
          return { ok: true, message: '秘籍已售出' };
        });
      },
      sellEquipment: (instanceIds) => {
        if (!syncClient.isOnline()) get().advanceClock(Date.now());
        const result = sellEquipmentInstances(get().player, instanceIds);
        if (!result.ok)
          return { ok: false, message: ACTION_MESSAGES[result.reason] ?? '藏物有变，请重新复核' };
        const online = syncClient.queue({ kind: 'sellEquipmentInstances', instanceIds });
        if (online) return online;
        return commitFeedback(get().saveLocal({ player: result.nextState, pills: getInventoryPillCounts(result.nextState) }), () => {
          return {
            ok: true,
            message: `售出 ${result.detail.soldCount} 件 · 灵石 +${formatGameNumber(resourceUnits(result.detail.spiritStoneMicro))}`,
          };
        });
      },
      debugSectStart: () => {
        if (syncClient.isOnline()) return;
        if (!import.meta.env.DEV) return;
        get().advanceClock(Date.now());
        const player = debugSectPlayer(get().player);
        return get().saveLocal({ player, pills: getInventoryPillCounts(player) });
      },
      clockAtMs: 0,
      pendingMs: 0,
      booted: false,
      localSaveRevision: 0,
      localSaveProblem: null,
      inventorySaveEpoch: 0,
      storageMessage: null,
      pills: {},
      initialize: () => {
        if (get().booted || syncClient.isOnline()) return;
        if (localRead) return localRead;
        const session = localSession;
        const now = Date.now();
        const apply = (loaded: LoadedLocalSave) => {
          if (session.signal.aborted || syncClient.isOnline()) return;
          if (loaded.save) {
            const previous = get();
            if (previous.clockAtMs > 0 && loaded.save.resetId && loaded.save.resetId !== previous.localSaveResetId)
              clearSectDeskSelections();
            set({
              player: enableManualTribulation(loaded.save.player),
              localSaveResetId: loaded.save.resetId,
              localSaveRevision: loaded.save.revision ?? 0,
              localSaveSource: loaded.save.sourceValue,
              localSaveProblem: null,
              inventorySaveEpoch: get().inventorySaveEpoch + 1,
              pills: loaded.save.pills,
              devNonce: loaded.save.devNonce,
              pendingMs: loaded.save.pendingMs,
              clockAtMs: loaded.save.savedAtMs,
              lastSummary: null,
              offlineSummary: null,
              storageMessage: null,
              booted: true,
            });
            get().advanceClock(now);
          } else
            set({
              player: applyDailyStaminaReset(
                createLocalPlayer(now),
                getMapDayKey(Math.floor(now / 1000)),
              ),
              ...initialPlayerView,
              localSaveResetId: undefined,
              localSaveRevision: loaded.revision ?? 0,
              localSaveSource: loaded.error ? undefined : null,
              localSaveProblem: loaded.error ? { error: loaded.error, damaged: loaded.damaged, revision: loaded.revision } : null,
              inventorySaveEpoch: get().inventorySaveEpoch + 1,
              devNonce: 1,
              debugTimeScale: 1,
              pendingMs: 0,
              pills: {},
              storageMessage: null,
              clockAtMs: now,
              booted: true,
            });
          if (loaded.error) set({ storageMessage: loaded.error });
          if (!loaded.error && canWriteLocalSave()) get().saveLocal();
        };
        const loaded = loadLocal(now);
        if (!(loaded instanceof Promise)) return apply(loaded);
        const reading = loaded.then(apply).finally(() => { if (localRead === reading) localRead = undefined; });
        localRead = reading;
        return reading;
      },
      leaveLocalSession: () => {
        localSession.abort();
        localSession = new AbortController();
        localRead = undefined;
        pendingLocalWrite = undefined;
        set({ booted: false, storageMessage: null, localSaveProblem: null });
      },
      advanceClock: (nowMs) => {
        if (syncClient.isOnline()) {
          if (!syncClient.getSnapshot().authenticated) return;
          nowMs = syncClient.now();
        } else if ((usesIndexedLocalSave() && !get().booted) || pendingLocalWrite) return;
        const current = get();
        if (!Number.isSafeInteger(nowMs) || nowMs < current.clockAtMs) return;
        const deltaMs = (nowMs - current.clockAtMs) * (import.meta.env.DEV && !syncClient.isOnline() ? current.debugTimeScale : 1);
        const elapsed = accumulateWholeSeconds(current.pendingMs, deltaMs);
        const qiV2Due = !syncClient.isOnline() && !current.player.qiV2 && Number.isSafeInteger(localQiV2At) && nowMs >= localQiV2At;
        const migrateLocal = !syncClient.isOnline() && current.player.numericVersion !== 3 && (localCutoverReady(nowMs) || qiV2Due);
        const numericAt = current.player.cultivationV3?.migration.effectiveAt ?? (localCutoverReady(nowMs) ? localCutoverMs : localQiV2At);
        const rulesCutover = !syncClient.isOnline() && current.player.cultivationRulesVersion !== 2 &&
          (localRulesReady(nowMs,numericAt) || qiV2Due) ? {
            prefixMs:Math.min(deltaMs,Math.max(0,(localRulesReady(nowMs,numericAt) ? localRulesAt : localQiV2At)-current.clockAtMs)),
            effectiveAt:localRulesReady(nowMs,numericAt) ? localRulesAt : localQiV2At,
          } : undefined;
        const rulesAt = current.player.cultivationV3?.rulesMigration?.effectiveAt ?? localRulesAt;
        const qiCutover = !syncClient.isOnline() && !current.player.qiEconomyRulesVersion &&
          (current.player.cultivationRulesVersion === 2 || rulesCutover) && localQiReady(nowMs, rulesAt) ? {
            effectiveAt: localQiAt, prefixMs: Math.min(deltaMs, Math.max(0, localQiAt - current.clockAtMs)),
          } : undefined;
        const result = qiV2Due
          ? settleQiV2Cutover(current.player,deltaMs,{
              effectiveAt:localQiV2At,prefixMs:Math.min(deltaMs,Math.max(0,localQiV2At-current.clockAtMs)),
            },{pendingMs:current.pendingMs,rules:rulesCutover,qi:qiCutover,
              numeric:migrateLocal ? {effectiveAt:numericAt,prefixMs:Math.min(deltaMs,Math.max(0,numericAt-current.clockAtMs))} : undefined})
          : qiCutover
          ? settleQiEconomyCutover(current.player, deltaMs, qiCutover, {
              pendingMs: current.pendingMs, rules: rulesCutover,
              numeric: migrateLocal ? { effectiveAt: localCutoverMs,
                prefixMs: Math.min(deltaMs, Math.max(0, localCutoverMs - current.clockAtMs)) } : undefined,
            })
          : current.player.numericVersion === 3
          ? rulesCutover
            ? settleCultivationRulesCutover(current.player, deltaMs, rulesCutover.prefixMs, rulesCutover.effectiveAt)
            : applyCultivationTime(current.player, deltaMs)
          : migrateLocal
            ? settleCultivationCutover(current.player, deltaMs,
                Math.min(deltaMs, Math.max(0, localCutoverMs - current.clockAtMs)),
                current.pendingMs, localCutoverMs, rulesCutover)
            : applyTimeTick(current.player, elapsed.wholeSeconds);
        result.nextState = applyDailyStaminaReset(
          syncClient.isOnline() ? result.nextState : enableManualTribulation(result.nextState),
          getMapDayKey(Math.floor(nowMs / 1000)),
        );
        set({
          player:
            current.player.sect.currentSectId || current.player.sect.dayIndex > 0
              ? advanceSectDay(result.nextState, Math.floor(nowMs / 1000))
              : result.nextState,
          lastSummary: deltaMs || migrateLocal || rulesCutover || qiCutover ? result.summary : current.lastSummary,
          clockAtMs: nowMs,
          pendingMs: result.nextState.numericVersion === 3 ? 0 : elapsed.pendingMilliseconds,
          ...(elapsed.wholeSeconds >= 7200 ? { offlineSummary: result.summary } : {}),
        });
      },
      saveLocal: (change = {}) => {
        if (syncClient.isOnline() || (usesIndexedLocalSave() && !get().booted)) return localWriterMessage();
        if (pendingLocalWrite) return '正在保存本地存档，请稍后重试。';
        const current = get();
        if (current.localSaveProblem) return current.localSaveProblem.error;
        const state = { ...current, ...change };
        const manual = Object.keys(change).length > 0;
        const session = localSession;
        const save = {
          player: state.player,
          pills: state.pills,
          devNonce: state.devNonce,
          savedAtMs: state.clockAtMs || Date.now(),
          pendingMs: state.pendingMs,
          resetId: state.localSaveResetId,
          revision: state.localSaveRevision,
          sourceValue: state.localSaveSource,
        };
        const finish = (error: string | null) => {
          if (session.signal.aborted || syncClient.isOnline())
            return error ? '已切换游戏模式，本次操作未提交。' : '操作已保存至本地，返回单机后查看。';
          if (error) {
            const conflict = error === LOCAL_SAVE_REPLACED || error === LOCAL_SAVE_STALE;
            const unreadable = error === LOCAL_SAVE_UNREADABLE;
            if (unreadable) set({ storageMessage: error, localSaveProblem: { error } });
            else if ((!conflict || manual) && get().storageMessage !== error) set({ storageMessage: error });
            if (conflict || unreadable) {
              const refresh = get().refreshLocalSave(true);
              if (refresh instanceof Promise) return refresh.then(() => error);
            }
            return error;
          }
          set({ ...change, localSaveRevision: state.localSaveRevision + 1, localSaveSource: undefined, storageMessage: null });
          return null;
        };
        if (!usesIndexedLocalSave()) return finish(writeLocalSave(save));
        const saving = withIndexedLocalSave('readwrite', session.signal, (slots) => {
          if (!slots.getItem(LOCAL_SAVE_KEY) && typeof save.sourceValue === 'string') {
            // Read and stage the unmodified historical backup inside the same
            // transaction that checks the revision and publishes the new slot.
            const source = readLocalSave(false, slots, true);
            if (source.error) return source.error;
          }
          return writeLocalSave(save, slots);
        }, (error) => error === null).catch(() => LOCAL_SAVE_FAILED).then(finish)
          .finally(() => { if (pendingLocalWrite === saving) pendingLocalWrite = undefined; });
        pendingLocalWrite = saving;
        return saving;
      },
      refreshLocalSave: (force = false) => {
        if (syncClient.isOnline() || !get().booted) return false;
        const session = localSession;
        const started = get();
        const apply = ({ save, error, damaged, revision: unreadableRevision }: LoadedLocalSave) => {
          const state = get();
          if (session.signal.aborted || syncClient.isOnline() || state.localSaveRevision !== started.localSaveRevision ||
              state.localSaveResetId !== started.localSaveResetId || state.localSaveProblem !== started.localSaveProblem) return false;
          if (error) {
            const previous = state.localSaveProblem;
            const problem = previous?.error === error && previous.revision === unreadableRevision &&
              sameSaveIdentity(previous.damaged, damaged) ? previous : { error, damaged, revision: unreadableRevision };
            set({ storageMessage: error, localSaveProblem: problem,
              ...(unreadableRevision === undefined ? {} : { localSaveRevision: unreadableRevision }) });
            return false;
          }
          if (!save) {
            if (state.localSaveProblem) {
              set({ booted: false });
              const initializing = get().initialize();
              if (initializing instanceof Promise) return initializing.then(() => false);
            }
            return false;
          }
          const reset = save.resetId !== state.localSaveResetId;
          const revision = save.revision ?? 0;
          if (!reset && !state.localSaveProblem && (revision < state.localSaveRevision ||
              (!force || revision > 0) && revision === state.localSaveRevision)) return false;
          if (reset) clearSectDeskSelections();
          set({
            ...(reset ? initialPlayerView : {}),
            player: enableManualTribulation(save.player), pills: save.pills, devNonce: save.devNonce,
            clockAtMs: save.savedAtMs, pendingMs: save.pendingMs,
            localSaveResetId: save.resetId, localSaveRevision: revision,
            localSaveSource: save.sourceValue,
            localSaveProblem: null,
            storageMessage: null,
            inventorySaveEpoch: state.inventorySaveEpoch + 1,
            lastSummary: null, offlineSummary: null,
          });
          return true;
        };
        const loaded = loadLocal(Date.now());
        return loaded instanceof Promise ? loaded.then(apply) : apply(loaded);
      },
      retryReadLocalSave: async () => {
        const session = localSession;
        const { localSaveProblem, localSaveResetId } = get();
        const damaged = localSaveProblem?.damaged;
        const expectedResetId = damaged ? getLocalSaveResetId(damaged.raw) : localSaveResetId;
        const resumed = await get().refreshLocalSave(true);
        if (session.signal.aborted || syncClient.isOnline() || get().localSaveProblem) return null;
        get().advanceClock(Date.now());
        if (usesIndexedLocalSave() || canWriteLocalSave()) await get().saveLocal();
        const active = get();
        if (!resumed || session.signal.aborted || syncClient.isOnline() || active.localSaveProblem) return null;
        return expectedResetId && active.localSaveResetId === expectedResetId ? 'same-character' : 'current-character';
      },
      simulateOffline: (seconds) => {
        if (syncClient.isOnline()) return;
        if (!import.meta.env.DEV || ![7200, 21600, 86400, 259200].includes(seconds))
          return;
        get().advanceClock(Date.now());
        const result = applyTimeTick(get().player, seconds);
        return get().saveLocal({
          player: result.nextState,
          lastSummary: result.summary,
          offlineSummary: result.summary,
        });
      },
      dismissOffline: () => set({ offlineSummary: null }),
      dispatchServants: (baseline, target, { reactivate, syncNow = true } = {}) => {
        if (!syncClient.isOnline()) get().advanceClock(Date.now());
        const { player } = get();
        if (!sameAssignments(baseline, player.caveServants))
          return { ok: false, message: '灵仆分工已更新，请还原后重新调配。' };
        const plan = planCaveAssignments(player, target, reactivate);
        if (!plan?.actions.length) return { ok: false, message: '未发现可应用的调配。' };
        const online = syncClient.queueBatch(plan.actions);
        if (online) {
          if (!online.ok || !syncNow) return online;
          return { ...online, message: '灵仆调配已提交', sync: syncClient.syncNow() };
        }
        return commitFeedback(get().saveLocal({ player: plan.nextState }), () => {
          return { ok: true, message: '灵仆分工已更新。' };
        });
      },
      assign: (id, delta) => {
        const online = syncClient.queue({
          kind: 'assign',
          facility: id,
          amount: get().player.caveServants[id] + delta,
        });
        if (online) return online.message;
        get().advanceClock(Date.now());
        const state = get(),
          result = assignServants(
            state.player,
            id,
            state.player.caveServants[id] + delta,
          );
        if (!result.ok) return '分配未变：请检查设施上限与闲置灵仆';
        const save = get().saveLocal({ player: result.nextState });
        return save instanceof Promise ? save.then((error) => error ?? '灵仆分配已更新') : save ?? '灵仆分配已更新';
      },
      balance: () => {
        const online = syncClient.queue({ kind: 'balance' });
        if (online) return online.message;
        get().advanceClock(Date.now());
        const save = get().saveLocal({ player: autoBalanceFood(get().player).nextState });
        return save instanceof Promise ? save.then((error) => error ?? '已配平灵粮，设施恢复运转') : save ?? '已配平灵粮，设施恢复运转';
      },
      preset: (id) => {
        const online = syncClient.queue({ kind: 'preset', id });
        if (online) return online.message;
        get().advanceClock(Date.now());
        const result = applyCavePreset(get().player, id);
        if (!result.ok) return '未找到经营方案';
        const save = get().saveLocal({ player: result.nextState });
        return save instanceof Promise ? save.then((error) => error ?? '经营方案已应用') : save ?? '经营方案已应用';
      },
      upgradeFacility: (id) => {
        const online = syncClient.queue(withQiActionQuote(get().player, { kind: 'upgradeFacility', facility: id }));
        if (online) return online.message;
        get().advanceClock(Date.now());
        const result = upgradeCaveFacility(get().player, id);
        if (!result.ok)
          return result.reason === 'max_level' ? '设施已满级' : result.reason === 'insufficient_capacity' ? '材料仓容量不足' : '升级材料不足';
        const save = get().saveLocal({ player: result.nextState });
        return save instanceof Promise ? save.then((error) => error ?? '设施升级完成') : save ?? '设施升级完成';
      },
      economyV2Action: action => {
        const online = syncClient.queue(withQiActionQuote(get().player,action));
        if (online) return online;
        get().advanceClock(Date.now());
        const player = get().player;
        const result = replayAction(player,withQiActionQuote(player,action),{keyLow:0,keyHigh:0});
        if (!result.ok) return {ok:false,message:ACTION_MESSAGES[result.reason ?? ''] ?? '条件已变化，请核对后重试。'};
        return commitFeedback(get().saveLocal({player:result.nextState,pills:getInventoryPillCounts(result.nextState)}),
          () => ({ok:true,message:action.kind==='recruitServant'?'招募成功，新灵仆正在待命。':'兑换成功，丹药已入纳戒。'}));
      },
      withdrawQi: (from, resource, amount) => {
        const online = syncClient.queue(withQiActionQuote(get().player, {kind:'withdrawQi', from, resource, amount}));
        if (online) return online;
        get().advanceClock(Date.now());
        const result = withdrawQiEconomy(get().player, from, resource, amount);
        if (!result.ok) return { ok: false, message: '可提取数量已变化，请重新确认。' };
        return commitFeedback(get().saveLocal({ player: result.nextState }), () => ({ ok: true, message: '已完成提取。' }));
      },
      refineAll: () => {
        const online = syncClient.queue({
          kind: 'refineOre',
          amount: Math.floor(resourceUnits(get().player.resources.rawOre)),
        });
        if (online) return online;
        get().advanceClock(Date.now());
        const state = get(),
          amount = Math.floor(resourceUnits(state.player.resources.rawOre));
        if (state.devNonce + amount > RNG_KEY_PART_MAX)
          return { ok: false, message: '随机操作序号已用尽，请重置演示存档' };
        const result = refineRawOre(
          state.player,
          amount,
          DEV_KEY_LOW,
          DEV_KEY_HIGH,
          state.devNonce,
        );
        if (!result.ok || !result.detail)
          return { ok: false, message: '至少需要一颗完整原石，或随机操作序号已用尽' };
        return commitFeedback(get().saveLocal({ player: result.nextState, devNonce: state.devNonce + amount }), () => {
          return { ok: true, message: '原石精炼完成', detail: result.detail };
        });
      },
      chooseEncounter: (id, choice) => {
        const command = choice === null
          ? { kind: 'dismissEncounter', instanceId: id }
          : { kind: 'encounter', instanceId: id, choiceIndex: choice };
        const online = syncClient.queue(command);
        if (online) return online;
        get().advanceClock(Date.now());
        const player = get().player;
        const result = choice === null
          ? dismissEncounter(player, id)
          : resolveEncounterChoice(player, id, choice, DEV_KEY_LOW);
        if (!result.ok || !result.detail) {
          return {
            ok: false,
            message: ACTION_MESSAGES[result.reason ?? ''] ?? '机缘已处理或选择无效，请重新查看',
          };
        }
        return commitFeedback(get().saveLocal({ player: result.nextState }), () => {
          return { ok: true, message: formatEncounterReceipt(result.detail) };
        });
      },
      grantPills: () => {
        if (syncClient.isOnline()) return;
        if (!import.meta.env.DEV) return;
        let player = get().player;
        for (const pill of LONGEVITY_PILLS) {
          const added = addItem(player, pill.id, 3);
          if (!added.ok) return;
          player = added.nextState;
        }
        for (const pill of POJING.pills) {
          const added = addItem(player, pill.id, POJING.maxPerRealmGate);
          if (!added.ok) return;
          player = added.nextState;
        }
        return get().saveLocal({ player, pills: getInventoryPillCounts(player) });
      },
      takeLongevity: () => {
        if (syncClient.isOnline()) {
          const p = get().player,
            pill = LONGEVITY_PILLS.find((x) => x.realmId === p.realm.realmId),
            item = p.inventory.find((i) => i.itemId === pill?.id && !i.locked);
          if (!item) return '同境界延寿丹不足';
          return syncClient.queue({
            kind: 'growth',
            command: { type: 'usePill', instanceId: item.instanceId },
          })!.message;
        }
        get().advanceClock(Date.now());
        const state = get(),
          pill = LONGEVITY_PILLS.find((p) => p.realmId === state.player.realm.realmId)!;
        if (!(countUnlockedItem(state.player, pill.id) > 0)) return '同境界延寿丹不足';
        const result = useLongevityPill(state.player, pill.id);
        if (!result.ok) return '本境界延寿丹服用已达上限';
        const finalPlayer = consumePill(result.nextState, pill.id);
        const save = get().saveLocal({
          player: finalPlayer,
          pills: getInventoryPillCounts(finalPlayer),
        });
        return save instanceof Promise ? save.then((error) => error ?? `服用${pill.name}，寿元增加 ${pill.effectYears} 年`) : save ?? `服用${pill.name}，寿元增加 ${pill.effectYears} 年`;
      },
      isDark: false,
      devNonce: 1,
      debugTimeScale: 1,
      setDebugTimeScale: (scale) => {
        if (!import.meta.env.DEV || syncClient.isOnline() || ![1, 10, 20].includes(scale)) return;
        get().advanceClock(Date.now());
        set({ debugTimeScale: scale });
      },

      tick: () => {
        const { player } = get();
        const { nextState, summary } = applyTimeTick(player, import.meta.env.DEV && !syncClient.isOnline() ? get().debugTimeScale : 1);
        set({ player: nextState, lastSummary: summary });
      },

      setActiveTab: (activeTab) => set({ activeTab, gearJourney: null, rootJourney: null, gongfaFocusId: null, gongfaDestination: null }),
      setCultivateView: (cultivateView) => set({ cultivateView }),
      toggleTheme: () => set((s) => ({ isDark: !s.isDark })),

      testRoots: () => {
        const online = syncClient.submitSpiritAction({ kind: 'testRoots' });
        if (online) return online;
        get().advanceClock(Date.now());
        const { player } = get();
        const result = testSpiritRoots(player, DEV_KEY_LOW, DEV_KEY_HIGH);
        if (!result.ok || !result.detail) {
          const reasonText: Record<string, string> = {
            not_mortal: '唯有凡人可测灵根',
            already_tested: '灵根已测，天命已明',
            invalid_rng_params: '随机参数非法',
          };
          return {
            ok: false,
            message: reasonText[result.reason ?? ''] ?? '不可测灵根',
          };
        }
        const detail = result.detail;
        return commitFeedback(get().saveLocal({ player: result.nextState }), () => {
          const affinityNames = detail.affinity
            .map((el) => ELEMENT_NAMES[el])
            .join('、');
          return {
            ok: true,
            detail,
            message: `测得先天亲和：${affinityNames} —— ${detail.fateRemark}`,
          };
        });
      },

      upgradeRoot: (element) => {
        const online = syncClient.queue(withQiActionQuote(get().player, { kind: 'upgradeRoot', element }));
        if (online) return online;
        get().advanceClock(Date.now());
        const { player } = get();
        const result = upgradeSpiritRoot(player, element);
        if (!result.ok) {
          const reasonText: Record<string, string> = {
            unknown_element: '未知灵根',
            max_stage: '已达川国灵根上限',
            realm_cap: '当前境界不可继续培养',
            untested: '请先测灵根',
            root_allowance: '本阵培养额度已用完，请先升阵',
            insufficient_capacity: '基础灵气池容量不足',
            insufficient_qi: '灵气不足',
          };
          return {
            ok: false,
            message: reasonText[result.reason ?? ''] ?? '不可升级',
          };
        }
        return commitFeedback(get().saveLocal({ player: result.nextState }), () => {
          const elementName = ELEMENT_NAMES[element];
          const resonance = result.detail?.resonanceAfter;
          return {
            ok: true,
            detail: result.detail,
            message: resonance
              ? `${elementName}升至第 ${result.detail?.stageAfter} 阶，${resonance.name}已激活！`
              : `${elementName}升至第 ${result.detail?.stageAfter} 阶`,
          };
        });
      },

      upgradeArray: () => {
        const online = syncClient.queue(withQiActionQuote(get().player, { kind: 'upgradeArray' }));
        if (online) return online;
        get().advanceClock(Date.now());
        const { player } = get();
        const result = upgradeSpiritArray(player);
        if (!result.ok) {
          const reasonText: Record<string, string> = {
            max_level: '聚灵阵已至当前境界极致',
            world_cap: '聚灵阵已达川国上限',
            realm_cap: '聚灵阵已达当前境界上限',
            insufficient_capacity: '材料仓容量不足',
            insufficient_materials: '洞府材料不足（需灵木/玄铁/灵草）',
          };
          return {
            ok: false,
            message: reasonText[result.reason ?? ''] ?? '不可升级',
          };
        }
        return commitFeedback(get().saveLocal({ player: result.nextState }), () => {
          return {
            ok: true,
            detail: result.detail,
            message: `聚灵阵升至第 ${result.detail?.toLevel} 重（每 5 秒产灵气 ${result.detail ? result.detail.qiPerSecondAfter * 5 : 0}）`,
          };
        });
      },

      midBreakthrough: () => {
        const online = syncClient.queue({ kind: 'midBreakthrough' });
        if (online) return online;
        get().advanceClock(Date.now());
        const { player } = get();
        const result = attemptMidStageBreakthrough(player);
        if (!result.ok) {
          return { ok: false, message: '修为未满，不可破境' };
        }
        return commitFeedback(get().saveLocal({ player: result.nextState }), () => {
          announceBreakthrough(player, result.nextState, result.detail?.consumedCultivationMicro);
          return { ok: true, message: '气机圆满，破境成功' };
        });
      },

      realmBreakthrough: (options) => {
        const online = syncClient.queue({
          kind: 'realmBreakthrough',
          ...options,
        });
        if (online) return online;
        get().advanceClock(Date.now());
        const { player, devNonce } = get();
        // 演示壳本地派生 roll（Phase 4 由服务端权威生成并持久化）
        if (!isValidRngKeyPart(devNonce) || devNonce >= RNG_KEY_PART_MAX)
          return { ok: false, message: '随机操作序号已用尽' };
        const authoritativeRoll = keyedUniform(DEV_KEY_LOW, DEV_KEY_HIGH, devNonce);
        const result = attemptRealmBreakthrough(player, {
          authoritativeRoll, battleSeed:{keyLow:DEV_KEY_LOW,keyHigh:(DEV_KEY_HIGH^devNonce)>>>0},
          ...options,
        });
        if (!result.ok) {
          const reasonText: Record<string, string> = {
            missing_rng_params: '随机参数缺失',
            invalid_rng_params: '随机参数非法',
            invalid_pill_for_realm: '此番渡劫不可服用这么多破境丹',
            pill_missing: '破境丹不足',
            terminal_realm: '已是川国极致',
            cultivation_not_full: '修为未满，不可渡劫',
            tribulation_weakness: '虚弱尚未消退，暂不可再次渡劫',
            spirit_roots_untested: '须先测灵根，方可引气入体',
          };
          return {
            ok: false,
            message: reasonText[result.reason ?? ''] ?? '不可渡劫',
          };
        }
        const finalPlayer = result.nextState;
        return commitFeedback(get().saveLocal({
          player: finalPlayer,
          pills: getInventoryPillCounts(finalPlayer),
          devNonce: devNonce + 1,
        }), () => {
          const detail = result.detail;
          if (
            detail &&
            (detail.kind === 'realm-instant' ||
              (detail.kind === 'realm-tribulation' && detail.success))
          )
            announceBreakthrough(player, finalPlayer, detail.consumedCultivationMicro);
          if (detail?.kind === 'realm-tribulation' && !detail.success)
            announceTribulationFailure(finalPlayer, detail.consumedCultivationMicro);
          if (detail?.kind === 'realm-instant') {
            return {
              ok: true,
              message: getCultivationTutorial(player)?.label ?? '引气入体，正式踏入修行之路',
            };
          }
          if (detail?.kind === 'realm-tribulation' && detail.success) {
            return {
              ok: true,
              feedback: { success: true, message: '天雷散尽，道基已成！' },
              message: '渡劫成功，境界精进',
            };
          }
          return {
            ok: true,
            feedback: {
              success: false,
              message: '天雷加身，渡劫失败——修为受创，需静养恢复',
            },
            message: '渡劫失败',
          };
        });
      },

      readRecovery: async (source) => {
        const stale = { ok: false as const, error: LOCAL_SAVE_STALE };
        if (syncClient.isOnline() || !sameSaveIdentity(get().localSaveProblem?.damaged, source)) return stale;
        const session = localSession;
        const result = usesIndexedLocalSave()
          ? await withIndexedLocalSave('readonly', session.signal, (slots) => readSaveRecovery(source, slots))
            .catch(() => ({ ok: false as const, error: LOCAL_SAVE_READ_FAILED }))
          : readSaveRecovery(source);
        if (session.signal.aborted || syncClient.isOnline() ||
            !sameSaveIdentity(get().localSaveProblem?.damaged, source)) return stale;
        if (!result.ok && result.error === LOCAL_SAVE_STALE) await get().refreshLocalSave(true);
        return result;
      },
      resetPlayer: (confirmed) => {
        if (syncClient.isOnline() || (confirmed && !sameSaveIdentity(get().localSaveProblem?.damaged, confirmed.source)))
          return { ok: false, invalidated: true, message: LOCAL_SAVE_STALE };
        if (!confirmed && !import.meta.env.DEV)
          return { ok: false, message: '请从本地存档提示确认重新开始。' };
        if (pendingLocalWrite || (usesIndexedLocalSave() && !get().booted))
          return { ok: false, message: localWriterMessage() };
        const now = Date.now();
        const session = localSession;
        const save = {
          player: createLocalPlayer(now),
          savedAtMs: now,
          pendingMs: 0,
          devNonce: 1,
          pills: {},
          resetId: crypto.getRandomValues(new Uint32Array(4)).join('-'),
          revision: get().localSaveRevision,
        };
        const finish = (result: ReturnType<typeof replaceLocalSave>): RecoveryFeedback => {
          if (session.signal.aborted || syncClient.isOnline()) return { ok: result.ok, message: result.ok
            ? '本地角色已重置，返回单机后查看。' : '已切换游戏模式，重置未提交。' };
          if (!result.ok) {
            const invalidated = result.error === LOCAL_SAVE_STALE;
            if (invalidated) void get().refreshLocalSave(true);
            return { ok: false, invalidated, message: `重置失败。${result.error}` };
          }
          allowSaveReset();
          clearSectDeskSelections();
          set({
            ...initialPlayerView,
            player: enableManualTribulation(save.player),
            pills: save.pills,
            clockAtMs: save.savedAtMs,
            pendingMs: save.pendingMs,
            devNonce: save.devNonce,
            debugTimeScale: 1,
            localSaveResetId: save.resetId,
            localSaveRevision: result.revision,
            localSaveSource: undefined,
            localSaveProblem: null,
            inventorySaveEpoch: get().inventorySaveEpoch + 1,
            storageMessage: result.warning,
            booted: true,
          });
          return { ok: true, message: confirmed ? '原存档已备份，新角色已创建。' : result.warning ?? '本地存档已重置，已返回大厅。' };
        };
        const restart = (slots?: Parameters<typeof replaceLocalSave>[1]) =>
          confirmed ? restartLocalSave(save, confirmed.source, confirmed.raw, slots) : replaceLocalSave(save, slots);
        if (!usesIndexedLocalSave()) return finish(restart());
        const saving = withIndexedLocalSave('readwrite', session.signal, restart,
          (result) => result.ok).catch(() => ({ ok: false as const, error: LOCAL_SAVE_FAILED })).then(finish)
          .finally(() => { if (pendingLocalWrite === saving) pendingLocalWrite = undefined; });
        pendingLocalWrite = saving;
        return { ok: false, pending: true, message: '正在重置本地角色', completion: saving };
      },
    }),
    {
      name: 'xianxia-ui-prefs',
      storage: createJSONStorage(() => ({
        getItem: (key) => {
          try {
            return localStorage.getItem(key);
          } catch {
            return null;
          }
        },
        setItem: (key, value) => {
          try {
            localStorage.setItem(key, value);
          } catch {
            /* 玩家存档路径单独提示存储错误 */
          }
        },
        removeItem: (key) => {
          try {
            localStorage.removeItem(key);
          } catch {
            /* 保留原偏好 */
          }
        },
      })),
      // 此键仅保存界面偏好；玩家进度由 localSave 单独按版本与时间锚点保存。
      partialize: (state) => ({
        isDark: state.isDark,
        activeTab: state.activeTab,
      }),
    },
  ),
);
