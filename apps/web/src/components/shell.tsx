/** 多端响应式外壳：顶部状态栏与底部 5 常驻导航 Tab（GDD §9） */

import { useGameStore } from '../stores/gameStore';
import { fmtInt, fmtUnits, lifespanRemainingRatio } from '../lib/format';
import {
  REALMS,
  RESOURCE_MICROS_PER_UNIT,
  cultivationPoints,
  expPerLayerMicro,
  getRealmConfig,
} from '@xianxia/shared';
import { StatChip } from './ui';

export function realmDisplayName(state: { realm: { realmId: 'mortal' | 'body' | 'qi' | 'foundation' | 'jindan' | 'yuanying'; periodIndex: number; layer: number } }): string {
  const realm = getRealmConfig(state.realm.realmId);
  const period = realm.periodNames[state.realm.periodIndex] ?? '';
  return state.realm.realmId === 'mortal'
    ? realm.name
    : `${realm.name}·${period} 第 ${state.realm.layer} 层`;
}

/** 顶部紧凑状态栏：境界 / 寿元 / 灵石 / 灵气 + 主题切换 */
export function StatusBar() {
  const player = useGameStore((s) => s.player);
  const isDark = useGameStore((s) => s.isDark);
  const toggleTheme = useGameStore((s) => s.toggleTheme);

  const lifespanCap = player.lifespan.base + player.lifespan.bonusYears;
  const remaining = lifespanRemainingRatio(player.age, lifespanCap);

  return (
    <header className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-card)] px-4 py-2">
      <div className="min-w-0">
        <p className="font-title truncate text-sm font-semibold">
          {realmDisplayName(player)}
        </p>
        <p className="text-[10px] text-[var(--text-secondary)]">
          {player.spiritRoots.fateRemark || '凡人之躯，未测灵根'}
        </p>
      </div>
      <div className="flex items-center gap-4">
        <StatChip
          label="寿元"
          value={`${fmtInt(player.age)} / ${fmtInt(lifespanCap)}`}
          warn={remaining < 0.15}
        />
        <StatChip
          label="灵石"
          value={fmtUnits(player.resources.spiritStone, RESOURCE_MICROS_PER_UNIT)}
        />
        <StatChip
          label="灵气"
          value={fmtInt(player.spiritQi)}
        />
        <button
          type="button"
          onClick={toggleTheme}
          className="rounded-lg border border-[var(--border-subtle)] px-2 py-1 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-canvas)]"
          aria-label="切换昼夜主题"
        >
          {isDark ? '晨' : '夜'}
        </button>
      </div>
    </header>
  );
}

export const TABS = [
  { id: 'cultivate', label: '修炼' },
  { id: 'cave', label: '洞府' },
  { id: 'sect', label: '宗门' },
  { id: 'map', label: '大地图' },
  { id: 'inventory', label: '内视' },
] as const;

/** 底部 5 常驻导航（手机竖屏）；桌面端作为右侧面板的 Tab 头 */
export function NavTabs({ layout }: { layout: 'bottom' | 'header' }) {
  const activeTab = useGameStore((s) => s.activeTab);
  const setActiveTab = useGameStore((s) => s.setActiveTab);

  if (layout === 'bottom') {
    return (
      <nav className="fixed inset-x-0 bottom-0 z-40 flex border-t border-[var(--border-subtle)] bg-[var(--bg-card)] pb-[env(safe-area-inset-bottom)]">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`min-h-11 flex-1 py-2 text-center text-xs ${
              activeTab === tab.id
                ? 'font-semibold text-[var(--accent-jade)]'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </nav>
    );
  }

  return (
    <div className="flex gap-1">
      {TABS.map((tab) => (
        <button
          key={tab.id}
          type="button"
          onClick={() => setActiveTab(tab.id)}
          className={`rounded-lg px-3 py-1.5 text-sm ${
            activeTab === tab.id
              ? 'bg-[var(--accent-jade)]/10 font-semibold text-[var(--accent-jade)]'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-canvas)]'
          }`}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}

/** 桌面左栏：境界名称与修为概览 */
export function RealmSummary() {
  const player = useGameStore((s) => s.player);
  const realm = getRealmConfig(player.realm.realmId);
  const cultivationRatio = player.realm.cultivationMicro / expPerLayerMicro(realm);

  return (
    <div className="mt-3 space-y-1 text-xs text-[var(--text-secondary)]">
      <p>
        修为：
        <span className="tabular-nums text-[var(--text-primary)]">
          {cultivationPoints(player.realm.cultivationMicro).toFixed(1)}
          {' / '}
          {realm.expPerLayer}
        </span>
        （第 {player.realm.layer} / {realm.layersPerPeriod} 层）
      </p>
      <p>
        {REALMS.length} 境连绵，现实 2 小时 = 游戏 1 年
      </p>
    </div>
  );
}
