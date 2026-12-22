import {
  queryPetOffer,
  type DailyRealmCommand,
  type SumeruCommand,
  type FishingCommand,
  type SystemCommand,
  type PetAction,
  type PetCommand,
} from '@xianxia/shared';
import { XUANLU_ACTION_MESSAGES } from '../utils/xuanluFeedback';
import type { PetReceipt } from '../services/petActions';
import {
  planCaveAssignments,
  sameAssignments,
  type CaveAssignments,
} from '../lib/caveDispatch';
import { syncClient } from '../services/syncClient';
import {
  type TournamentScope,
  type TournamentTrack,
  type TrialDetail,
  type ClientAction,
  type CommerceBattleDetail,
} from '@xianxia/shared';
import {
  getMapDayKey,
  applyDailyStaminaReset,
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
  type EquipmentSlot,
} from '@xianxia/shared';
import { SECT_RULE_LABELS } from '../lib/sectPresentation';
import { clearSectDeskSelections } from './sessionPrefs';
import {
  advanceSectDay,
  type SectDutyId,
  type SectDutyChange,
  sellEquipmentInstances,
  type SectId,
  type AppeasementMethod,
  type ItemQuality,
  applyTimeTick,
  accumulateWholeSeconds,
  applyCultivationTime,
  soulBoundary,
  type QiEscrowResource,
  withQiActionQuote,
  refineRawOre,
  LONGEVITY_PILLS,
  type CaveFacilityId,
  createInitialPlayerState,
  type ElementId,
  type TestSpiritRootsResult,
  type UpgradeSpiritRootResult,
  type UpgradeSpiritArrayResult,
  type PlayerState,
  type TickSummary,
} from '@xianxia/shared';

// 只记录跨页来源。回到已有页面时移除其后的路径，避免两个入口互相返回。
function trailTo(state: {activeTab: TabId; tabTrail: readonly TabId[]}, target: TabId) {
  if (state.activeTab === 'cultivate' || target === 'cultivate') return [];
  if (target === state.activeTab) return state.tabTrail;
  // 刷新只保留当前页，图鉴仍属于内视，不能将返回动作作为新的访问。
  if (state.activeTab === 'bestiary' && target === 'inventory' && !state.tabTrail.length) return [];
  const index = state.tabTrail.indexOf(target);
  return index < 0 ? [...state.tabTrail, state.activeTab] : state.tabTrail.slice(0, index);
}

const initialPlayerView = {
  activeTab: 'cultivate',
  tabTrail: [] as readonly TabId[],
  cultivateView: 'meditate',
  neishiPanel: 'gear',
  gongfaFocusId: null,
  gongfaDestination: null,
  gearJourney: null,
  rootJourney: null,
  lastSummary: null,
  offlineSummary: null,
} as const;

/** 未登录或会话失效时，所有操作都不在本机结算。 */
const SIGNED_OUT = { ok: false, message: '请先登录云籍' } as const;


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
  | { type: 'deepRetreat'; day: number; floor: number }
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
export interface ActionFeedback {
  requestId?: string;
  ok: boolean;
  pending?: boolean;
  message: string;
  completion?: Promise<this>;
}

export function settledLocalAction<T extends ActionFeedback>(feedback: T): T | Promise<T> {
  return feedback.completion ?? feedback;
}

export function actionFailureMessage(reason?: string) {
  if (!reason) return '操作未执行，已恢复云端进度。';
  if (Object.hasOwn(ACTION_MESSAGES, reason)) return ACTION_MESSAGES[reason];
  return /[一-鿿]/.test(reason) ? reason : '操作条件不满足，已恢复云端进度。';
}
const ACTION_MESSAGES: Record<string, string> = {
  fishing_realm: '修炼至练气后，方可在灵溪垂钓。',
  fishing_active: '上一竿尚未收起，请稍候再抛。',
  fishing_stale: '垂钓进度已更新，请重新抛竿。',
  fishing_clock: '这一竿还没收完，请稍候。',
  fishing_inputs: '收线记录校验未通过，这一竿未能结算。',
  puppet_limit: '部件等级或傀儡数量未满足要求。',
  puppet_fusion: '九个部件均达到一级后，请选择未锁定且未出战的绿色灵兽。',
  puppet_inactive: '请先为傀儡融灵。',
  puppet_occupied: '该任务已有傀儡驻守。',
  estate_changed: '洞府进度有变化，请按最新状态操作。',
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
  deep_retreat_changed: '今日心障进度已变，请重新确认',
  deep_retreat_unavailable: '金丹期起可在宗门挑战心障',
  retreat_already_claimed: '今日已闭关，明日零时重置',
  retreat_rules_required: '请使用新版修炼规则进行闭关',
  retreat_realm_required: '筑基起可选择对应境界的闭关',
  retreat_token_limit: '各类闭关令合计已超出今日剩余额度',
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
  library_members_only: '仅向本门弟子开放', qixian_limit:'已达到限购数量', qixian_locked:'该档系统尚未开放', qixian_fate:'仙缘不足',
  shop_rank_required: '当前职务尚未解锁此商品',
  alchemy_exam_failed:'辨药与火候尚欠，请重新参悟后呈交答卷',
  alchemy_exam_required:'尚未达到考核要求',
  alchemy_affinity_required:'导师认可尚未达到五千',
  alchemy_foundation_required:'筑基期后方可赠礼拜师',
  use_alchemy_workshop:'请前往丹堂使用正式丹方',
  attribute_pill_limit:'此境此类丹药已服满20颗',
  pill_realm_required:'境界尚不足以承受此丹',
  invalid_crafting_state: '养成数据异常，操作未执行',
  unknown_recipe: '丹方不存在',
  recipe_realm_required: '境界尚未达到此丹方门槛',
  sect_workshop_required: '宗门地火需筑基且真传及以上',
  enhancement_inherit_conflict: '两件装备均已强化，无法合并；请选择 +0 新装备继承',
  equipment_missing_or_max: '该槽位未穿戴装备或已强化至上限',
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
  mifa_locked:'秘法获取或修炼条件尚未满足',
  blueprint_known:'已学会这张图纸',
  forging_realm_required:'尚未达到图纸所需境界',
  forging_not_ready:'器物尚未炼成',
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
  | Extract<Extract<ClientAction,{kind:'growth'}>['command'],{type:'alchemy'|'forging'|'buySupply'|'estate'}>
  | { type: 'craft'; recipeId: string; useSectFire: boolean }
  | { type: 'enhance'; slot: EquipmentSlot; quote?:{instanceId:number;level:number;serial:number} }
  | { type: 'refine'; materialId: string; batches: number }
  | { type: 'donate'; materialId: string; amount: number }
  | { type: 'learnBlueprint'; instanceId:number }
  | { type: 'useRingBag'; instanceId:number; quantity?:number }
  | { type: 'discardConsumable'; instanceId:number; itemId:string; quantity:number }
  | { type: 'usePill'; instanceId: number; quantity?:number }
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
  artifactAction: (serial:number,intent:import('@xianxia/shared').ArtifactIntent)=>ActionFeedback;
  dailyRealmAction: (command: DailyRealmCommand) => ActionFeedback;
  sumeruAction: (command: SumeruCommand) => ActionFeedback;
  fishingAction: (command: FishingCommand) => ActionFeedback;
  systemAction: (command: SystemCommand) => ActionFeedback;
  commerceAction: (command: CommerceCommand) => CommerceFeedback;
  equipPlayerTitle: (titleId: string) => ActionFeedback;
  /** 剧情播完，写入完成记录（服务端结算，不发奖励）。 */
  completeStory: (storyId: string, endingId: string) => ActionFeedback;
  worldAction: (command: WorldCommand) => WorldFeedback;

  petAction: (intent: PetCommand | PetAction) => {ok: boolean; message: string; pending?: boolean; receipt?: PetReceipt};
  growthAction: (command: GrowthCommand) => GrowthFeedback;
  mapAction: (command: MapCommand) => MapFeedback;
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
  artifactSource?: import('@xianxia/shared').DailyRealmId;
  /** 从大厅直达灵溪，进入地图页后即清除。 */
  fishingEntry?: boolean;
  inventorySaveEpoch: number;
  offlineSummary: TickSummary | null;
  clockAtMs: number;
  pendingMs: number;
  /** 展示兼容投影，消耗/出售只读取 player.inventory。 */
  pills: Record<string, number>;
  /** 用服务端时间锚点推演两次同步之间的展示状态。 */
  advanceClock: () => void;
  dismissOffline: () => void;
  dispatchServants: (
    baseline: CaveAssignments,
    target: CaveAssignments,
    options?: { reactivate?: boolean; syncNow?: boolean },
  ) => ActionFeedback & { sync?: Promise<void> };
  assign: (id: CaveFacilityId, delta: number) => string;
  balance: () => string;
  preset: (id: string) => string;
  upgradeFacility: (id: CaveFacilityId) => string;
  economyV2Action: (action: Extract<ClientAction,{kind:'recruitServant'|'exchangeQiPool'}>) => ActionFeedback;
  withdrawQi: (from: 'pool' | 'escrow', resource: QiEscrowResource, amount: number) => ActionFeedback;
  refineOre: (amount: number) => ActionFeedback & {
    detail?: NonNullable<ReturnType<typeof refineRawOre>['detail']>;
  };
  chooseEncounter: (id: number, choice: number | null) => ActionFeedback;
  takeLongevity: () => string;
  lastSummary: TickSummary | null;
  activeTab: TabId;
  tabTrail: readonly TabId[];
  cultivateView: CultivateView;
  isDark: boolean;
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
}

export const useGameStore = create<GameStore>()(
  persist(
    (set, get) => ({
      player: createInitialPlayerState(),
      ...initialPlayerView,
      equipPlayerTitle: (titleId) => {
        return syncClient.queue({ kind: 'equipTitle', titleId }) ?? SIGNED_OUT;
      },
      completeStory: (storyId, endingId) =>
        syncClient.queue({ kind: 'story', command: { type: 'complete', storyId, endingId } }) ?? SIGNED_OUT,
      setNeishiPanel: (neishiPanel) => set({ neishiPanel }),
      openSkillLoadout: (skillId) =>
        set({
          activeTab: 'skills', tabTrail: trailTo(get(), 'skills'),
          neishiPanel: 'skills',
          gongfaFocusId: skillId ?? null,
          gongfaDestination: null,
          gearJourney: null,
        }),
      visitGongfaDestination: (gongfaDestination, fromSkill) => {
        const activeTab = typeof gongfaDestination === 'number' ? 'bag' : gongfaDestination === 'array' ? 'roots' : 'sect';
        set({ activeTab, tabTrail: trailTo(get(), activeTab), gongfaDestination, gearJourney: null, rootJourney: null, gongfaFocusId: gongfaDestination==='array' ? fromSkill??null : null });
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
      returnToGongfaFromArray: () => set({activeTab:'skills',tabTrail:trailTo(get(),'skills'),rootJourney:null,gongfaDestination:null}),
      skillAction: (command) => {
        return syncClient.queue(withQiActionQuote(get().player, { kind: 'skill', command })) ?? SIGNED_OUT;
      },
      artifactAction: (serial,intent)=>syncClient.queue({kind:'artifact',serial,intent})??SIGNED_OUT,
      dailyRealmAction: (command) => {
        return syncClient.queue({kind:'dailyRealm',command}) ?? SIGNED_OUT;
      },
      sumeruAction: (command) => {
        return syncClient.queue({kind:'sumeru',command}) ?? SIGNED_OUT;
      },
      fishingAction: (command) => syncClient.queue({ kind: 'fishing', command }) ?? SIGNED_OUT,
      systemAction: (command) => {
        return syncClient.queue({kind:'system',command}) ?? SIGNED_OUT;
      },
      commerceAction: (command) => {
        return syncClient.queue({ kind: 'commerce', command }) ?? SIGNED_OUT;
      },
      worldAction: (command) => {
        return syncClient.queue({ kind: 'world', command }) ?? SIGNED_OUT;
      },
      petAction: (intent) => {
        const player = get().player;
        const action = 'kind' in intent ? intent : null;
        const command = 'kind' in intent ? intent.command : intent;
        if (!action && !['starter', 'claimPending', 'active', 'lock', 'claimPotential',
          'claimSect', 'claimMilestone'].includes(command.type))
          return {ok: false, message: 'pet_confirmation_required'};
        const offer = queryPetOffer(player, command);
        if (action && (action.actionId !== offer.action.actionId ||
            action.priceVersion !== offer.action.priceVersion || action.petQuote !== offer.action.petQuote))
          return {ok: false, message: 'stale_pet_quote'};
        if (!offer.count) return {ok: false, message: offer.stopReason ?? 'invalid_pet_action'};
        const submitted = action ?? offer.action;
        return syncClient.queue(submitted) ?? SIGNED_OUT;
      },
      growthAction: (command) => {
        return syncClient.queue({ kind: 'growth', command }) ?? SIGNED_OUT;
      },
      mapAction: (command) => {
        return syncClient.queue({ kind: 'map', command }) ?? SIGNED_OUT;
      },
      sectAction: (command) => {
        return syncClient.queue({ kind: 'sect', command }) ?? SIGNED_OUT;
      },
      lockItem: (id) => {
        return syncClient.queue({ kind: 'lockItem', instanceId: id }) ?? SIGNED_OUT;
      },
      sellInventory: (quality) => {
        return syncClient.queue({ kind: 'sell', quality }) ?? SIGNED_OUT;
      },
      sellManual: (instanceId, quantity) => {
        return syncClient.queue({ kind: 'sellGongfaBook', instanceId, quantity }) ?? SIGNED_OUT;
      },
      sellEquipment: (instanceIds) => {
        const result = sellEquipmentInstances(get().player, instanceIds);
        if (!result.ok)
          return { ok: false, message: ACTION_MESSAGES[result.reason] ?? '藏物有变，请重新复核' };
        return syncClient.queue({ kind: 'sellEquipmentInstances', instanceIds }) ?? SIGNED_OUT;
      },
      clockAtMs: 0,
      pendingMs: 0,
      inventorySaveEpoch: 0,
      pills: {},
      advanceClock: () => {
        // 纯云端：只在已取得权威存档后，用服务端时间锚点推演两次同步之间的展示状态。
        if (!syncClient.isOnline() || !syncClient.getSnapshot().authenticated) return;
        const nowMs = syncClient.now();
        const current = get();
        if (!Number.isSafeInteger(nowMs) || nowMs < current.clockAtMs) return;
        const deltaMs = nowMs - current.clockAtMs;
        // 寻访与归来使用云端私有种子。跨过访次时先取回执，避免短暂显示错误的礼物或加成。
        if (deltaMs >= soulBoundary(current.player)) {
          if (!syncClient.getSnapshot().busy) void syncClient.autoSync('restore');
          return;
        }
        const elapsed = accumulateWholeSeconds(current.pendingMs, deltaMs);
        const result = current.player.numericVersion === 3
          ? applyCultivationTime(current.player, deltaMs)
          : applyTimeTick(current.player, elapsed.wholeSeconds);
        result.nextState = applyDailyStaminaReset(result.nextState, getMapDayKey(Math.floor(nowMs / 1000)));
        set({
          player:
            current.player.sect.currentSectId || current.player.sect.dayIndex > 0
              ? advanceSectDay(result.nextState, Math.floor(nowMs / 1000))
              : result.nextState,
          lastSummary: deltaMs ? result.summary : current.lastSummary,
          clockAtMs: nowMs,
          pendingMs: result.nextState.numericVersion === 3 ? 0 : elapsed.pendingMilliseconds,
          ...(elapsed.wholeSeconds >= 7200 ? { offlineSummary: result.summary } : {}),
        });
      },
      dismissOffline: () => set({ offlineSummary: null }),
      dispatchServants: (baseline, target, { reactivate, syncNow = true } = {}) => {
        const { player } = get();
        if (!sameAssignments(baseline, player.caveServants))
          return { ok: false, message: '灵仆分工已更新，请还原后重新调配。' };
        const plan = planCaveAssignments(player, target, reactivate);
        if (!plan?.actions.length) return { ok: false, message: '未发现可应用的调配。' };
        const online = syncClient.queueBatch(plan.actions) ?? SIGNED_OUT;
        if (!online.ok || !syncNow) return online;
        return { ...online, message: '灵仆调配已提交', sync: syncClient.syncNow() };
      },
      assign: (id, delta) => {
        return (syncClient.queue({
          kind: 'assign',
          facility: id,
          amount: get().player.caveServants[id] + delta,
        }) ?? SIGNED_OUT).message;
      },
      balance: () => {
        return (syncClient.queue({ kind: 'balance' }) ?? SIGNED_OUT).message;
      },
      preset: (id) => {
        return (syncClient.queue({ kind: 'preset', id }) ?? SIGNED_OUT).message;
      },
      upgradeFacility: (id) => {
        const result = syncClient.queue(withQiActionQuote(get().player, { kind: 'upgradeFacility', facility: id })) ?? SIGNED_OUT;
        return 'pending' in result && result.pending ? '' : result.message;
      },
      economyV2Action: action => {
        return syncClient.queue(withQiActionQuote(get().player,action)) ?? SIGNED_OUT;
      },
      withdrawQi: (from, resource, amount) => {
        return syncClient.queue(withQiActionQuote(get().player, {kind:'withdrawQi', from, resource, amount})) ?? SIGNED_OUT;
      },
      // Only charge the batch the player reviewed, even if more ore arrived while reading.
      refineOre: (amount) => syncClient.queue({ kind: 'refineOre', amount }) ?? SIGNED_OUT,
      chooseEncounter: (id, choice) => {
        const command = choice === null
          ? { kind: 'dismissEncounter', instanceId: id }
          : { kind: 'encounter', instanceId: id, choiceIndex: choice };
        return syncClient.queue(command) ?? SIGNED_OUT;
      },
      takeLongevity: () => {
        const p = get().player,
          pill = LONGEVITY_PILLS.find((x) => x.realmId === p.realm.realmId),
          item = p.inventory.find((i) => i.itemId === pill?.id && !i.locked);
        if (!item) return '同境界延寿丹不足';
        return (syncClient.queue({
          kind: 'growth',
          command: { type: 'usePill', instanceId: item.instanceId },
        }) ?? SIGNED_OUT).message;
      },
      isDark: false,
      setActiveTab: (activeTab) => activeTab==='market' && get().player.spiritEyes?.remainingMs ? undefined : set({ activeTab, artifactSource: undefined, fishingEntry: undefined, tabTrail: trailTo(get(), activeTab), gearJourney: null, rootJourney: null, gongfaFocusId: null, gongfaDestination: null }),
      setCultivateView: (cultivateView) => set({ cultivateView }),
      toggleTheme: () => set((s) => ({ isDark: !s.isDark })),

      testRoots: () => {
        return syncClient.submitSpiritAction({ kind: 'testRoots' }) ?? SIGNED_OUT;
      },

      upgradeRoot: (element) => {
        return syncClient.queue(withQiActionQuote(get().player, { kind: 'upgradeRoot', element })) ?? SIGNED_OUT;
      },

      upgradeArray: () => {
        return syncClient.queue(withQiActionQuote(get().player, { kind: 'upgradeArray' })) ?? SIGNED_OUT;
      },

      midBreakthrough: () => {
        return syncClient.queue({ kind: 'midBreakthrough' }) ?? SIGNED_OUT;
      },

      realmBreakthrough: (options) => {
        return syncClient.queue({
          kind: 'realmBreakthrough',
          ...options,
        }) ?? SIGNED_OUT;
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
      // 此键仅保存界面偏好；玩家进度只存在云端。
      partialize: (state) => ({
        isDark: state.isDark,
        activeTab: state.activeTab,
      }),
    },
  ),
);

/** 退出登录或切换账号：清空内存中的角色与会话级界面状态，界面偏好保留。 */
export function resetGameSession() {
  clearSectDeskSelections();
  const { inventorySaveEpoch } = useGameStore.getState();
  useGameStore.setState({
    ...initialPlayerView,
    player: createInitialPlayerState(),
    pills: {},
    clockAtMs: 0,
    pendingMs: 0,
    artifactSource:undefined, fishingEntry:undefined, inventorySaveEpoch: inventorySaveEpoch + 1,
  });
}
