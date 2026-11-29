/**
 * 本地推演状态仓库（Ticket 1.2 演示壳）：
 * - 每秒整数秒调用 applyTimeTick 驱动视觉（符合引擎整数秒时间契约）；
 * - 渡劫/测灵根使用本地占位密钥经 keyedUniform 派生 roll——
 *   仅用于当前演示壳；Phase 4 同步服务接管后，roll 一律由服务端生成
 *   并持久化于 action_logs，客户端不得自产随机值（防作弊红线）。
 */

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  applyTimeTick,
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
  testRoots: () => { ok: boolean; message: string };
  upgradeRoot: (element: ElementId) => { ok: boolean; message: string };
  upgradeArray: () => { ok: boolean; message: string };
  midBreakthrough: () => { ok: boolean; message: string };
  realmBreakthrough: (options?: {
    pillId?: string;
    pillQuality?: 'normal' | 'patterned';
  }) => { ok: boolean; feedback?: TribulationFeedback; message: string };
  resetPlayer: () => void;
}

export const useGameStore = create<GameStore>()(
  persist(
    (set, get) => ({
      player: createInitialPlayerState(),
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
        const { player } = get();
        const result = testSpiritRoots(player, DEV_KEY_LOW, DEV_KEY_HIGH);
        if (!result.ok || !result.detail) {
          const reasonText: Record<string, string> = {
            not_mortal: '唯有凡人可测灵根',
            already_tested: '灵根已测，天命已明',
            invalid_rng_params: '随机参数非法',
          };
          return { ok: false, message: reasonText[result.reason ?? ''] ?? '不可测灵根' };
        }
        set({ player: result.nextState });
        const affinityNames = result.detail.affinity
          .map((el) => ELEMENT_NAMES[el])
          .join('、');
        return {
          ok: true,
          message: `测得先天亲和：${affinityNames} —— ${result.detail.fateRemark}`,
        };
      },

      upgradeRoot: (element) => {
        const { player } = get();
        const result = upgradeSpiritRoot(player, element);
        if (!result.ok) {
          const reasonText: Record<string, string> = {
            unknown_element: '未知灵根',
            max_stage: '已达中品圆满，静待后续境界',
            insufficient_qi: '灵气不足',
          };
          return { ok: false, message: reasonText[result.reason ?? ''] ?? '不可升级' };
        }
        set({ player: result.nextState });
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
        const { player } = get();
        const result = upgradeSpiritArray(player);
        if (!result.ok) {
          const reasonText: Record<string, string> = {
            max_level: '聚灵阵已至当前境界极致',
            insufficient_materials: '洞府材料不足（需灵木/玄铁/灵草）',
          };
          return { ok: false, message: reasonText[result.reason ?? ''] ?? '不可升级' };
        }
        set({ player: result.nextState });
        return {
          ok: true,
          message: `聚灵阵升至第 ${result.detail?.toLevel} 重（每 5 秒产灵气 ${result.detail ? result.detail.qiPerSecondAfter * 5 : 0}）`,
        };
      },

      midBreakthrough: () => {
        const { player } = get();
        const result = attemptMidStageBreakthrough(player);
        if (!result.ok) {
          return { ok: false, message: '修为未满，不可破境' };
        }
        set({ player: result.nextState });
        return { ok: true, message: '气机圆满，破境成功' };
      },

      realmBreakthrough: (options) => {
        const { player, devNonce } = get();
        // 演示壳本地派生 roll（Phase 4 由服务端权威生成并持久化）
        const authoritativeRoll = keyedUniform(DEV_KEY_LOW, DEV_KEY_HIGH, devNonce);
        const result = attemptRealmBreakthrough(player, {
          authoritativeRoll,
          ...options,
        });
        set({ devNonce: devNonce + 1 });
        if (!result.ok) {
          const reasonText: Record<string, string> = {
            missing_rng_params: '随机参数缺失',
            invalid_rng_params: '随机参数非法',
            invalid_pill_for_realm: '此丹药与此番渡劫不合',
            terminal_realm: '已是川国极致',
            cultivation_not_full: '修为未满，不可渡劫',
            spirit_roots_untested: '须先测灵根，方可引气入体',
          };
          return { ok: false, message: reasonText[result.reason ?? ''] ?? '不可渡劫' };
        }
        set({ player: result.nextState });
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

      resetPlayer: () => set({ player: createInitialPlayerState(), lastSummary: null }),
    }),
    {
      name: 'xianxia-ui-prefs',
      // 仅持久化界面偏好；玩家存档为内存演示态（Phase 4 接服务端权威存档）
      partialize: (state) => ({ isDark: state.isDark, activeTab: state.activeTab }),
    },
  ),
);
