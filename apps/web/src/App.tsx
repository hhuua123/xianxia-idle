import { startOnlineSync } from './services/onlineBridge';
import { AuthModal } from './components/AuthModal';
import { syncClient } from './services/syncClient';
import { useEffect, useSyncExternalStore } from 'react';
import { useGameStore } from './stores/gameStore';
import { startLocalClock } from './stores/localClock';
import { NavTabs, StatusBar } from './components/shell';
import { FloatingTextLayer } from './components/game';
import { useMeditationFeedback } from './components/game/useMeditationFeedback';
import { OfflineReport, DevDebugger } from './components/LocalLoop';
import { CavePage } from './pages/CavePage';
import { CultivatePage, CultivationScene } from './pages/CultivatePage';
import { RootsPage } from './pages/RootsPage';
import { MapPage } from './pages/MapPage';
import { SectPage } from './pages/SectPage';
import { NeishiPage } from './pages/NeishiPage';
function CultivateTab() {
  const view = useGameStore((s) => s.cultivateView),
    set = useGameStore((s) => s.setCultivateView);
  return (
    <>
      <div className="game-subnav">
        {(
          [
            { id: 'meditate', label: '打坐修炼' },
            { id: 'roots', label: '灵根聚灵' },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={view === item.id}
            onClick={() => set(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      {view === 'meditate' ? <CultivatePage /> : <RootsPage />}
    </>
  );
}
function CurrentPage() {
  const tab = useGameStore((s) => s.activeTab);
  switch (tab) {
    case 'cultivate':
      return <CultivateTab />;
    case 'cave':
      return <CavePage />;
    case 'sect':
      return <SectPage />;
    case 'map':
      return <MapPage />;
    case 'inventory':
      return <NeishiPage />;
  }
}
export default function App() {
  const online = useSyncExternalStore(
    syncClient.subscribe,
    syncClient.getSnapshot,
  ).online;
  const dark = useGameStore((s) => s.isDark),
    message = useGameStore((s) => s.storageMessage);
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
  }, [dark]);
  useEffect(() => startLocalClock(useGameStore.getState), []);
  useEffect(() => startOnlineSync(), []);
  useMeditationFeedback();
  return (
    <div className="game-shell">
      <StatusBar />
      <AuthModal />
      {message && (
        <p role="alert" className="mx-4 mt-3 text-sm text-[var(--accent-cinnabar)]">
          {message}
        </p>
      )}
      <div className="game-layout">
        <aside className="game-desktop-altar" aria-label="常驻打坐画布">
          <CultivationScene />
        </aside>
        <main className="game-page">
          <div className="desktop-navigation">
            <NavTabs layout="header" />
          </div>
          <CurrentPage />
        </main>
      </div>
      <div className="mobile-navigation">
        <NavTabs layout="bottom" />
      </div>
      <OfflineReport />
      {import.meta.env.DEV && !online && <DevDebugger />}
      <FloatingTextLayer />
    </div>
  );
}
