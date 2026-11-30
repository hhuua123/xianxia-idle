import { BreakthroughCelebrationOverlay } from './components/game/BreakthroughCelebrationOverlay';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { startOnlineSync } from './services/onlineBridge';
import { syncClient } from './services/syncClient';
import { useGameStore } from './stores/gameStore';
import { startLocalClock } from './stores/localClock';
import { FloatingTextLayer, ScrollCard, SealButton } from './components/game';
import { useMeditationFeedback } from './components/game/useMeditationFeedback';
import { OfflineReport, DevDebugger } from './components/LocalLoop';
import { SystemBar, Lobby, LOBBY_ENTRIES } from './components/Lobby';
import { CavePage } from './pages/CavePage';
import { RootsPage } from './pages/RootsPage';
import { MapPage } from './pages/MapPage';
import { SectPage } from './pages/SectPage';
import { NeishiPage } from './pages/NeishiPage';
import { GongfaPage } from './pages/GongfaPage';
import { InventoryPage } from './pages/InventoryPage';
import { MarketPage } from './pages/MarketPage';
import { CompanionPanel } from './components/growth/PreservationPanels';
function CurrentPage() {
  const tab = useGameStore((s) => s.activeTab);
  switch (tab) {
    case 'cave':
      return <CavePage />;
    case 'sect':
      return <SectPage />;
    case 'map':
      return <MapPage />;
    case 'roots':
      return <RootsPage />;
    case 'inventory':
      return <NeishiPage />;
    case 'bag':
      return <InventoryPage />;
    case 'market':
      return <MarketPage />;
    case 'beasts':
      return <CompanionPanel />;
    case 'friends':
      return (
        <ScrollCard variant="jade">
          <h2>仙途道友</h2>
          <p className="sect-intro">道阻且长，知己待逢。道友系统待开启。</p>
        </ScrollCard>
      );
    default:
      return null;
  }
}
export default function App() {
  const online = useSyncExternalStore(
    syncClient.subscribe,
    syncClient.getSnapshot,
  ).online;
  const dark = useGameStore((s) => s.isDark),
    message = useGameStore((s) => s.storageMessage),
    tab = useGameStore((s) => s.activeTab),
    setTab = useGameStore((s) => s.setActiveTab);
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
  }, [dark]);
  useEffect(() => startLocalClock(useGameStore.getState), []);
  useEffect(() => startOnlineSync(), []);
  useEffect(() => {
    if (tab !== 'cultivate') back.current?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('dialog[open]'))
        setTab('cultivate');
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [tab, setTab]);
  useMeditationFeedback();
  return (
    <div className="lobby-shell">
      <div className="lobby-background" aria-hidden="true" />
      {tab !== 'skills' && <SystemBar />}
      {message && (
        <p role="alert" className="lobby-storage-message">
          {message}
        </p>
      )}
      {tab === 'cultivate' ? (
        <Lobby />
      ) : (
        <section
          className={tab === 'skills' ? 'lobby-subview gongfa-shell' : 'lobby-subview'}
          aria-label={`${LOBBY_ENTRIES.find((e) => e.id === tab)?.name ?? '修行'}子页`}
        >
          {tab === 'skills' ? (
            <GongfaPage backRef={back} />
          ) : (
            <>
              <header className="lobby-subview-header">
                <SealButton ref={back} variant="ink" onClick={() => setTab('cultivate')}>
                  返回大厅
                </SealButton>
                <h2>{LOBBY_ENTRIES.find((e) => e.id === tab)?.name}</h2>
                <span>川国修仙录</span>
              </header>
              <div className="lobby-subview-content">
                <CurrentPage />
              </div>
            </>
          )}
        </section>
      )}
      <OfflineReport />
      {import.meta.env.DEV && !online && tab !== 'skills' && <DevDebugger />}
      <FloatingTextLayer allowMeditation={tab === 'cultivate'} />
      <BreakthroughCelebrationOverlay />
    </div>
  );
}
