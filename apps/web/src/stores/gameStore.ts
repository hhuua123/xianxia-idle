/**
 * 本地推演状态仓库（Ticket 1.2 演示壳）：
 * - 每秒整数秒调用 applyTimeTick 驱动视觉（符合引擎整数秒时间契约）；
 * - 渡劫/测灵根使用本地占位密钥经 keyedUniform 派生 roll——
 *   仅用于当前演示壳；Phase 4 同步服务接管后，roll 一律由服务端生成
 *   并持久化于 action_logs，客户端不得自产随机值（防作弊红线）。
 */

import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { readLocalSave, writeLocalSave, allowSaveReset } from './localSave';
import {
  applyTimeTick,
  accumulateWholeSeconds,
  assignServants,
  autoBalanceFood,
  applyCavePreset,
  refineRawOre,
  resourceUnits,
  resolveEncounterChoice,
  upgradeCaveFacility,
  useLongevityPill,
  BREAKTHROUGH_PILLS,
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
  type PlayerState,
  type TickSummary,
} from '@xianxia/shared';

/** 本地占位密钥（Phase 4 由服务端私有密钥替代） */
const DEV_KEY_LOW = 0x1a2b3c4d;
const DEV_KEY_HIGH = 0x5e6f7081;

const RESOURCE_LABELS: Record<string, string> = {
  food: '灵粮',
  wood: '灵木',
  iron: '玄铁',
  herb: '灵草',
  rawOre: '原石',
  spiritStone: '灵石',
};

/** 灵根元素 ID → 中文名（展示文案用，不裸拼 ID） */
const ELEMENT_NAMES: Record<ElementId, string> = SPIRIT_ELEMENTS.reduce(
  (map, element) => ({ ...map, [element.id]: element.name }),
  {} as Record<ElementId, string>,
);

export type TabId = 'cultivate' | 'cave' | 'sect' | 'map' | 'inventory';
/** 修炼 Tab 内部子视图（GDD 五大主 Tab 未单列灵根，由修炼页承载） */
export type CultivateView = 'meditate' | 'roots';

export interface TribulationFeedback {
  success: boolean;
  message: string;
}

interface GameStore {
  player: PlayerState;
  offlineSummary: TickSummary | null;
  clockAtMs: number;
  pendingMs: number;
  booted: boolean;
  storageMessage: string | null;
  pills: Record<string, number>;
  initialize: () => void;
  advanceClock: (nowMs: number) => void;
  saveLocal: () => void;
  simulateOffline: (seconds: number) => void;
  dismissOffline: () => void;
  assign: (id: CaveFacilityId, delta: number) => string;
  balance: () => string;
  preset: (id: string) => string;
  upgradeFacility: (id: CaveFacilityId) => string;
  refineAll: () => string;
  chooseEncounter: (id: number, choice: number) => string;
  grantPills: () => void;
  takeLongevity: () => string;
  lastSummary: TickSummary | null;
  activeTab: TabId;
  cultivateView: CultivateView;
  isDark: boolean;
  devNonce: number;
  /** 每秒一次：整数秒入账（本地推演） */
  tick: () => void;
  setActiveTab: (tab: TabId) => void;
  setCultivateView: (view: CultivateView) => void;
  toggleTheme: () => void;
  /** 凡人期测灵根 */
  testRoots: () => {
    ok: boolean;
    message: string;
  };
  upgradeRoot: (element: ElementId) => { ok: boolean; message: string };
  upgradeArray: () => {
    ok: boolean;
    message: string;
  };
  midBreakthrough: () => {
    ok: boolean;
    message: string;
  };
  realmBreakthrough: (options?: { pillId?: string; pillQuality?: 'normal' | 'patterned' }) => {
    ok: boolean;
    feedback?: TribulationFeedback;
    message: string;
  };
  resetPlayer: () => void;
}

export const useGameStore = create<GameStore>()(
  persist(
    (set, get) => ({
      player: createInitialPlayerState(),
      offlineSummary: null,
      clockAtMs: 0,
      pendingMs: 0,
      booted: false,
      storageMessage: null,
      pills: {},
      initialize: () => {
        if (get().booted) return;
        const loaded = readLocalSave();
        const now = Date.now(); // Phase 1 本地演示时间；Phase 4 替换成服务端时间锚点。
        if (loaded.save) {
          set({
            player: loaded.save.player,
            pills: loaded.save.pills,
            devNonce: loaded.save.devNonce,
            pendingMs: loaded.save.pendingMs,
            clockAtMs: loaded.save.savedAtMs,
            booted: true,
          });
          get().advanceClock(now);
        } else set({ clockAtMs: now, booted: true });
        if (loaded.error) set({ storageMessage: loaded.error });
        get().saveLocal();
      },
      advanceClock: (nowMs) => {
        const current = get();
        if (!Number.isSafeInteger(nowMs) || nowMs < current.clockAtMs) return;
        const elapsed = accumulateWholeSeconds(current.pendingMs, nowMs - current.clockAtMs);
        const result = applyTimeTick(current.player, elapsed.wholeSeconds);
        set({
          player: result.nextState,
          lastSummary: result.summary,
          clockAtMs: nowMs,
          pendingMs: elapsed.pendingMilliseconds,
          ...(elapsed.wholeSeconds >= 7200 ? { offlineSummary: result.summary } : {}),
        });
      },
      saveLocal: () => {
        const state = get();
        const error = writeLocalSave({
          player: state.player,
          pills: state.pills,
          devNonce: state.devNonce,
          savedAtMs: state.clockAtMs || Date.now(),
          pendingMs: state.pendingMs,
        });
        if (error && state.storageMessage !== error) set({ storageMessage: error });
      },
      simulateOffline: (seconds) => {
        if (!import.meta.env.DEV || ![7200, 21600, 86400, 259200].includes(seconds)) return;
        get().advanceClock(Date.now());
        const result = applyTimeTick(get().player, seconds);
        set({
          player: result.nextState,
          lastSummary: result.summary,
          offlineSummary: result.summary,
        });
        get().saveLocal();
      },
      dismissOffline: () => set({ offlineSummary: null }),
      assign: (id, delta) => {
        get().advanceClock(Date.now());
        const state = get(),
          result = assignServants(state.player, id, state.player.caveServants[id] + delta);
        if (!result.ok) return '分配未变：请检查设施上限与闲置灵仆';
        set({ player: result.nextState });
        get().saveLocal();
        return '灵仆分配已更新';
      },
      balance: () => {
        get().advanceClock(Date.now());
        set({ player: autoBalanceFood(get().player).nextState });
        get().saveLocal();
        return '已配平灵粮，设施恢复运转';
      },
      preset: (id) => {
        get().advanceClock(Date.now());
        const result = applyCavePreset(get().player, id);
        if (!result.ok) return '未找到经营方案';
        set({ player: result.nextState });
        get().saveLocal();
        return '经营方案已应用';
      },
      upgradeFacility: (id) => {
        get().advanceClock(Date.now());
        const result = upgradeCaveFacility(get().player, id);
        if (!result.ok) return result.reason === 'max_level' ? '设施已满级' : '升级材料不足';
        set({ player: result.nextState });
        get().saveLocal();
        return '设施升级完成，产速已提升';
      },
      refineAll: () => {
        get().advanceClock(Date.now());
        const state = get(),
          amount = Math.floor(resourceUnits(state.player.resources.rawOre));
        if (state.devNonce + amount > RNG_KEY_PART_MAX) return '随机操作序号已用尽，请重置演示存档';
        const result = refineRawOre(
          state.player,
          amount,
          DEV_KEY_LOW,
          DEV_KEY_HIGH,
          state.devNonce,
        );
        if (!result.ok || !result.detail) return '至少需要一颗完整原石，或随机操作序号已用尽';
        set({ player: result.nextState, devNonce: state.devNonce + amount });
        get().saveLocal();
        return result.detail.marrowCount > 0
          ? `切出极品灵髓 ×${result.detail.marrowCount}！共获灵石 ${result.detail.spiritStonesGained}（含灵髓折算 ${result.detail.spiritStonesFromMarrow}）`
          : `精炼原石 ${amount} 颗，获得灵石 ${result.detail.spiritStonesGained}`;
      },
      chooseEncounter: (id, choice) => {
        get().advanceClock(Date.now());
        const result = resolveEncounterChoice(get().player, id, choice, DEV_KEY_LOW);
        if (!result.ok || !result.detail) return '机缘已处理或选择无效，请重新查看';
        set({ player: result.nextState });
        get().saveLocal();
        const detail = result.detail;
        const gains = Object.entries(detail.resourcesGainedMicro).map(
          ([key, value]) => `${RESOURCE_LABELS[key]} +${resourceUnits(value)}`,
        );
        if (detail.cultivationGainedMicro)
          gains.push(`修为 +${detail.cultivationGainedMicro / CULTIVATION_MICROS_PER_POINT}`);
        if (detail.buff)
          gains.push(
            `修炼效率 ×${detail.buff.efficiencyRate}，持续 ${detail.buff.durationSeconds / 60} 分钟（覆盖刷新）`,
          );
        return `${detail.resultText} ${gains.length ? gains.join('；') : '当前修为已满，收益封存。'}`;
      },
      grantPills: () => {
        if (!import.meta.env.DEV) return;
        const pills = { ...get().pills };
        for (const pill of [...BREAKTHROUGH_PILLS, ...LONGEVITY_PILLS])
          pills[pill.id] = (pills[pill.id] ?? 0) + 3;
        for (const pill of BREAKTHROUGH_PILLS)
          pills[`${pill.id}:patterned`] = (pills[`${pill.id}:patterned`] ?? 0) + 3;
        set({ pills });
        get().saveLocal();
      },
      takeLongevity: () => {
        get().advanceClock(Date.now());
        const state = get(),
          pill = LONGEVITY_PILLS.find((p) => p.realmId === state.player.realm.realmId)!;
        if (!(state.pills[pill.id] > 0)) return '同境界延寿丹不足';
        const result = useLongevityPill(state.player, pill.id);
        if (!result.ok) return '本境界延寿丹服用已达上限';
        set({
          player: result.nextState,
          pills: { ...state.pills, [pill.id]: state.pills[pill.id] - 1 },
        });
        get().saveLocal();
        return `服用${pill.name}，寿元增加 ${pill.effectYears} 年`;
      },
      lastSummary: null,
      activeTab: 'cultivate',
      cultivateView: 'meditate',
      isDark: false,
      devNonce: 1,

      tick: () => {
        const { player } = get();
        const { nextState, summary } = applyTimeTick(player, 1);
        set({ player: nextState, lastSummary: summary });
      },

      setActiveTab: (activeTab) => set({ activeTab }),
      setCultivateView: (cultivateView) => set({ cultivateView }),
      toggleTheme: () => set((s) => ({ isDark: !s.isDark })),

      testRoots: () => {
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
        set({ player: result.nextState });
        get().saveLocal();
        const affinityNames = result.detail.affinity.map((el) => ELEMENT_NAMES[el]).join('、');
        return {
          ok: true,
          message: `测得先天亲和：${affinityNames} —— ${result.detail.fateRemark}`,
        };
      },

      upgradeRoot: (element) => {
        get().advanceClock(Date.now());
        const { player } = get();
        const result = upgradeSpiritRoot(player, element);
        if (!result.ok) {
          const reasonText: Record<string, string> = {
            unknown_element: '未知灵根',
            max_stage: '已达中品圆满，静待后续境界',
            insufficient_qi: '灵气不足',
          };
          return {
            ok: false,
            message: reasonText[result.reason ?? ''] ?? '不可升级',
          };
        }
        set({ player: result.nextState });
        get().saveLocal();
        const elementName = ELEMENT_NAMES[element];
        const resonance = result.detail?.resonanceAfter;
        return {
          ok: true,
          message: resonance
            ? `${elementName}升至第 ${result.detail?.stageAfter} 阶，${resonance.name}已激活！`
            : `${elementName}升至第 ${result.detail?.stageAfter} 阶`,
        };
      },

      upgradeArray: () => {
        get().advanceClock(Date.now());
        const { player } = get();
        const result = upgradeSpiritArray(player);
        if (!result.ok) {
          const reasonText: Record<string, string> = {
            max_level: '聚灵阵已至当前境界极致',
            insufficient_materials: '洞府材料不足（需灵木/玄铁/灵草）',
          };
          return {
            ok: false,
            message: reasonText[result.reason ?? ''] ?? '不可升级',
          };
        }
        set({ player: result.nextState });
        get().saveLocal();
        return {
          ok: true,
          message: `聚灵阵升至第 ${result.detail?.toLevel} 重（每 5 秒产灵气 ${result.detail ? result.detail.qiPerSecondAfter * 5 : 0}）`,
        };
      },

      midBreakthrough: () => {
        get().advanceClock(Date.now());
        const { player } = get();
        const result = attemptMidStageBreakthrough(player);
        if (!result.ok) {
          return { ok: false, message: '修为未满，不可破境' };
        }
        set({ player: result.nextState });
        get().saveLocal();
        return { ok: true, message: '气机圆满，破境成功' };
      },

      realmBreakthrough: (options) => {
        get().advanceClock(Date.now());
        const { player, devNonce } = get();
        // 演示壳本地派生 roll（Phase 4 由服务端权威生成并持久化）
        if (!isValidRngKeyPart(devNonce) || devNonce >= RNG_KEY_PART_MAX)
          return { ok: false, message: '随机操作序号已用尽' };
        const authoritativeRoll = keyedUniform(DEV_KEY_LOW, DEV_KEY_HIGH, devNonce);
        const pillKey = options?.pillId
          ? `${options.pillId}${options.pillQuality === 'patterned' ? ':patterned' : ''}`
          : undefined;
        if (pillKey && !(get().pills[pillKey] > 0)) return { ok: false, message: '破境丹不足' };
        const result = attemptRealmBreakthrough(player, {
          authoritativeRoll,
          ...options,
        });
        if (result.ok) set({ devNonce: devNonce + 1 });
        if (!result.ok) {
          const reasonText: Record<string, string> = {
            missing_rng_params: '随机参数缺失',
            invalid_rng_params: '随机参数非法',
            invalid_pill_for_realm: '此丹药与此番渡劫不合',
            terminal_realm: '已是川国极致',
            cultivation_not_full: '修为未满，不可渡劫',
            spirit_roots_untested: '须先测灵根，方可引气入体',
          };
          return {
            ok: false,
            message: reasonText[result.reason ?? ''] ?? '不可渡劫',
          };
        }
        set({
          player: result.nextState,
          ...(pillKey && result.detail?.kind === 'realm-tribulation' && result.detail.pillUsedId
            ? { pills: { ...get().pills, [pillKey]: get().pills[pillKey] - 1 } }
            : {}),
        });
        get().saveLocal();
        const detail = result.detail;
        if (detail?.kind === 'realm-instant') {
          return {
            ok: true,
            message: '引气入体，正式踏入修行之路',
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
      },

      resetPlayer: () => {
        allowSaveReset();
        set({
          player: createInitialPlayerState(),
          lastSummary: null,
          offlineSummary: null,
          clockAtMs: Date.now(),
          pendingMs: 0,
          devNonce: 1,
          pills: {},
          storageMessage: null,
        });
        get().saveLocal();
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
