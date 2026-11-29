/**
 * 多端极简 UI 壳（Ticket 1.2）：
 * - 手机竖屏（< 1024px）：顶部紧凑状态栏 + 主内容区 + 底部 5 常驻 Tab；
 * - Mac 横屏（≥ 1024px）：左栏常驻打坐插画与核心状态，右栏承载当前 Tab；
 * - 每秒整数秒本地推演（符合引擎时间精度契约），昼夜主题一键切换。
 */

import { useEffect } from 'react';
import { cultivationPoints, expPerLayerMicro, getRealmConfig } from '@xianxia/shared';
import { useGameStore } from './stores/gameStore';
import { fmtInt, fmtPercent, lifespanRemainingRatio } from './lib/format';
import { NavTabs, realmDisplayName, StatusBar } from './components/shell';
import { ActionButton, Card, ProgressBar, StatChip } from './components/ui';
import { OfflineReport, DevDebugger } from './components/LocalLoop';
import { CavePage } from './pages/CavePage';
import { CultivatePage } from './pages/CultivatePage';
import { RootsPage } from './pages/RootsPage';
import { InventoryPage, MapPage, SectPage } from './pages/Placeholders';

/** 修炼 Tab：内部子视图「打坐修炼 / 灵根聚灵」共享于双布局 */
function CultivateTab() {
  const cultivateView = useGameStore((s) => s.cultivateView);
  const setCultivateView = useGameStore((s) => s.setCultivateView);

  return (
    <div>
      <div className="mb-4 flex gap-1 rounded-lg border border-[var(--border-subtle)] p-1">
        {(
          [
            { id: 'meditate', label: '打坐修炼' },
            { id: 'roots', label: '灵根聚灵' },
          ] as const
        ).map((view) => (
          <button
            key={view.id}
            type="button"
            onClick={() => setCultivateView(view.id)}
            className={`flex-1 rounded-md py-1.5 text-sm ${
              cultivateView === view.id
                ? 'bg-[var(--accent-jade)]/10 font-semibold text-[var(--accent-jade)]'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            {view.label}
          </button>
        ))}
      </div>
      {cultivateView === 'meditate' ? <CultivatePage /> : <RootsPage />}
    </div>
  );
}

function renderTab() {
  const activeTab = useGameStore((s) => s.activeTab);
  switch (activeTab) {
    case 'cultivate':
      return <CultivateTab />;
    case 'cave':
      return <CavePage />;
    case 'sect':
      return <SectPage />;
    case 'map':
      return <MapPage />;
    case 'inventory':
      return <InventoryPage />;
  }
}

/** 桌面左栏：常驻打坐插画与核心数值（GDD §9 Mac 横屏布局） */
function DesktopSidePanel() {
  const player = useGameStore((s) => s.player);
  const realm = getRealmConfig(player.realm.realmId);
  const cultivationRatio = player.realm.cultivationMicro / expPerLayerMicro(realm);
  const lifespanCap = player.lifespan.base + player.lifespan.bonusYears;
  const remaining = lifespanRemainingRatio(player.age, lifespanCap);

  return (
    <div className="space-y-4">
      <div className="animate-realm-breathe overflow-hidden rounded-2xl border border-[var(--border-subtle)]">
        <img
          src={`/assets/realm/realm_${player.realm.realmId}.webp`}
          alt={`${realm.name}打坐图`}
          className="aspect-square w-full object-cover dark:brightness-90"
        />
      </div>
      <Card>
        <h2 className="font-title mb-2 text-center text-base font-semibold">
          {realmDisplayName(player)}
        </h2>
        <ProgressBar
          label="修为"
          valueText={`${cultivationPoints(player.realm.cultivationMicro).toFixed(1)} / ${realm.expPerLayer}`}
          ratio={cultivationRatio}
        />
        <div className="mt-3 flex justify-around">
          <StatChip label="年龄" value={`${fmtInt(player.age)} 岁`} />
          <StatChip label="寿元余量" value={fmtPercent(remaining)} warn={remaining < 0.15} />
          <StatChip label="灵气" value={fmtInt(player.spiritQi)} />
        </div>
      </Card>
      <p className="text-center text-[10px] text-[var(--text-secondary)]">
        本地推演演示壳 · Phase 4 接入服务端权威同步
      </p>
    </div>
  );
}

export default function App() {
  const isDark = useGameStore((s) => s.isDark);

  // 昼夜主题：.dark 作用域切换（ART_SPEC 双主题）
  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
  }, [isDark]);

  // 仅本地演示：整数毫秒累计；后台节流、刷新与 bfcache 共用一个时间锚点。
  useEffect(() => {
    const store = useGameStore.getState();
    store.initialize();
    let ticks = 0;
    const timer = setInterval(() => {
      useGameStore.getState().advanceClock(Date.now());
      ticks += 1;
      if (ticks % 5 === 0) useGameStore.getState().saveLocal();
    }, 1000);
    const resume = () => {
      useGameStore.getState().advanceClock(Date.now());
      useGameStore.getState().saveLocal();
    };
    const visibility = () => {
      if (document.visibilityState === 'visible') resume();
      else useGameStore.getState().saveLocal();
    };
    const save = () => {
      useGameStore.getState().advanceClock(Date.now());
      useGameStore.getState().saveLocal();
    };
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pageshow', resume);
    window.addEventListener('pagehide', save);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pageshow', resume);
      window.removeEventListener('pagehide', save);
    };
  }, []);

  return (
    <div className="flex min-h-dvh flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <StatusBar />
      <StorageNotice />
      <OfflineReport />
      {import.meta.env.DEV && <DevDebugger />}

      {/* 手机竖屏（< 1024px）：单栏 + 底部导航 */}
      <main className="mx-auto w-full max-w-lg flex-1 px-4 pb-24 pt-4 lg:hidden">
        {renderTab()}
      </main>
      <div className="lg:hidden">
        <NavTabs layout="bottom" />
      </div>

      {/* Mac 横屏（≥ 1024px）：左右双栏 */}
      <div className="hidden flex-1 lg:mx-auto lg:w-full lg:max-w-6xl lg:grid lg:grid-cols-[380px_minmax(0,1fr)] lg:gap-8 lg:px-6 lg:py-6">
        <aside className="lg:sticky lg:top-16 lg:self-start">
          <DesktopSidePanel />
        </aside>
        <section>
          <div className="mb-4">
            <NavTabs layout="header" />
          </div>
          {renderTab()}
        </section>
      </div>
    </div>
  );
}

function StorageNotice() {
  const message = useGameStore((s) => s.storageMessage);
  return message ? (
    <p role="alert" className="mx-4 mt-3 text-sm text-[var(--accent-cinnabar)]">
      {message}
    </p>
  ) : null;
}
