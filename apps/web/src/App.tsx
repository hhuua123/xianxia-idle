import { BreakthroughCelebrationOverlay } from './components/game/BreakthroughCelebrationOverlay';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { startOnlineSync } from './services/onlineBridge';
import { syncClient } from './services/syncClient';
import { useGameStore } from './stores/gameStore';
import { startLocalClock } from './stores/localClock';
import { FloatingTextLayer, GameBackButton, ScrollCard } from './components/game';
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
  const neishiView = useGameStore((s) => s.neishiView);
  const inventoryOpen = tab === 'bag' || (tab === 'inventory' && neishiView === 'inventory');
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
  }, [dark]);
  useEffect(() => startLocalClock(useGameStore.getState), []);
  useEffect(() => startOnlineSync(), []);
  useEffect(() => {
    if (tab !== 'cultivate') back.current?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !e.repeat && !e.isComposing &&
          !document.querySelector('dialog[open]'))
        setTab('cultivate');
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [tab, setTab]);
  useMeditationFeedback();
  return (
    <div className="lobby-shell">
      <div className="lobby-background" aria-hidden="true" />
      <SystemBar hidden={tab === 'skills' || tab === 'cave' || tab === 'map' || tab === 'sect'} />
      {message && (
        <p role="alert" className="lobby-storage-message">
          {message}
        </p>
      )}
      {tab === 'cultivate' ? (
        <Lobby />
      ) : (
        <section
          className={`lobby-subview${tab === 'skills' ? ' gongfa-shell' : tab === 'cave' ? ' cave-shell' : tab === 'map' ? ' atlas-shell' : tab === 'sect' ? ' sect-shell' : ''}`}
          aria-label={`${LOBBY_ENTRIES.find((e) => e.id === tab)?.name ?? '修行'}子页`}
          data-inventory-shell={inventoryOpen || undefined}
        >
          {tab === 'skills' ? (
            <GongfaPage backRef={back} />
          ) : tab === 'cave' ? (
            <CavePage backRef={back} />
          ) : tab === 'map' ? (
            <MapPage backRef={back} />
          ) : tab === 'sect' ? (
            <SectPage backRef={back} />
          ) : (
            <>
              <header className="lobby-subview-header">
                <GameBackButton ref={back} onClick={() => setTab('cultivate')} />
                <h2>{inventoryOpen ? '纳戒' : LOBBY_ENTRIES.find((e) => e.id === tab)?.name}</h2>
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
      {import.meta.env.DEV && !online && tab !== 'skills' && !inventoryOpen && <DevDebugger />}
      <FloatingTextLayer allowMeditation={tab === 'cultivate'} />
      <BreakthroughCelebrationOverlay />
    </div>
  );
}
