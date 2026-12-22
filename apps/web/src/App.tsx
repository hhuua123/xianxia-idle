import { useMusicScene } from './music/backgroundMusic';
import { TabBackContext } from './components/game/GameBackButton';
import { moduleUnlocked } from '@xianxia/shared';
import { startHotUpdates } from './services/hotUpdate';
import {TrialSanctuary} from './components/events/TrialSanctuary';
import {useTrialJourney} from './stores/trialJourney';
import {ForgingWorkshop} from './components/growth/ForgingWorkshop';
import {useForgingJourney} from './stores/forgingJourney';
import { AlchemyWorkshop } from './components/growth/AlchemyWorkshop';
import {useAlchemyJourney} from './stores/alchemyJourney';
import { BreakthroughCelebrationOverlay } from './components/game/BreakthroughCelebrationOverlay';
import {
  useEffect,
  useRef,
  useSyncExternalStore,
} from 'react';
import { startOnlineSync } from './services/onlineBridge';
import { syncClient } from './services/syncClient';
import { useGameStore } from './stores/gameStore';
import { startGameClock } from './stores/gameClock';
import { startAccountMemorySync } from './services/accountSession';
import { AccountGate } from './components/account/AccountGate';
import { Friends } from './components/puppet/Friends';
import { StoryHost } from './components/story/StoryHost';
import { startLobbyJournal } from './stores/lobbyJournal';
import { configureFloatingScope, FloatingTextLayer, GameBackButton } from './components/game';
import { useMeditationFeedback } from './components/game/useMeditationFeedback';
import { PageTransition } from './components/game/PageTransition';
import { OfflineReport } from './components/GameEvents';
import { SystemBar, Lobby, LOBBY_ENTRIES } from './components/Lobby';
import { CavePage } from './pages/CavePage';
import { RootsPage } from './pages/RootsPage';
import { MapPage } from './pages/MapPage';
import { SectPage } from './pages/SectPage';
import { NeishiPage } from './pages/NeishiPage';
import { GongfaPage } from './pages/GongfaPage';
import { InventoryPage } from './pages/InventoryPage';
import { MarketPage } from './pages/MarketPage';
import { PetYardPage } from './pages/PetYardPage';
import { BestiaryPage } from './pages/BestiaryPage';
import { SystemPage } from './pages/SystemPage';
function CurrentPage() {
  const tab = useGameStore((s) => s.activeTab);
  switch (tab) {
    case 'bag':
      return <InventoryPage />;
    case 'friends':
      return <Friends/>;
    default:
      return null;
  }
}
configureFloatingScope(() => `${syncClient.getSnapshot().generation}:${useGameStore.getState().inventorySaveEpoch}`);

export default function App() {
  const sync = useSyncExternalStore(
    syncClient.subscribe,
    syncClient.getSnapshot,
  );
  const dark = useGameStore((s) => s.isDark),
    selectedTab = useGameStore((s) => s.activeTab),
    tab = useGameStore(s => selectedTab === 'roots' || moduleUnlocked(s.player, selectedTab) ? selectedTab : 'cultivate'),
    setTab = useGameStore((s) => s.setActiveTab);
  useEffect(() => {
    if (sync.profile && selectedTab !== tab) setTab(tab);
  }, [selectedTab, tab, setTab, sync.profile]);
  const trailDepth = useGameStore(s => s.tabTrail.length);
  const previous = useGameStore(s => s.tabTrail.at(-1));
  const previousName = previous === 'bestiary' ? '异闻录' : previous === 'system' ? '天机系统'
    : LOBBY_ENTRIES.find(entry => entry.id === previous)?.name;
  const back = useRef<HTMLButtonElement>(null);
  const characterTitle = useRef<HTMLHeadingElement>(null);
  const inventoryOpen = tab === 'bag';
  const journey = useGameStore((s) => s.gearJourney);
  const saveEpoch = useGameStore((s) => s.inventorySaveEpoch);
  const rootJourney = useGameStore((s) => s.rootJourney);
  const clearRootJourney = useGameStore((s) => s.clearRootJourney);
  useEffect(() => {
    if (rootJourney && (rootJourney.generation !== sync.generation || rootJourney.saveEpoch !== saveEpoch))
      clearRootJourney();
  }, [rootJourney, sync.generation, saveEpoch, clearRootJourney]);
  const forbiddenOpen=useTrialJourney(s=>s.forbiddenOpen);
  const exploring = tab === 'market' || tab === 'map' || tab === 'friends' || tab === 'sect';
  useMusicScene(!!sync.profile && !sync.needsReauth && exploring &&
    (tab === 'sect' && forbiddenOpen ? 'battle' : 'travel'));
  const forgingOpen=useForgingJourney(s=>s.open);
  const alchemyJourney=useAlchemyJourney();
  const canReturnAlchemy=alchemyJourney.active && alchemyJourney.generation===sync.generation && alchemyJourney.epoch===saveEpoch && (tab==='map'||tab==='cave');
  useEffect(()=>{useAlchemyJourney.setState({open:false,active:false});useForgingJourney.setState({open:false});useTrialJourney.setState({forbiddenOpen:false});},[sync.generation,saveEpoch]);
  const returnAlchemy=()=>{useAlchemyJourney.setState({active:false,open:true});setTab('sect');};
  const returnToGear = useGameStore((s) => s.returnToGear);
  const clearGearJourney = useGameStore((s) => s.clearGearJourney);
  const canReturn = inventoryOpen && journey && journey.generation === sync.generation &&
    journey.saveEpoch === saveEpoch;
  useEffect(() => {
    if (journey && (journey.generation !== sync.generation || journey.saveEpoch !== saveEpoch))
      clearGearJourney();
  }, [journey, sync.generation, saveEpoch, clearGearJourney]);
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
  }, [dark]);
  useEffect(() => startGameClock(() => useGameStore.getState().advanceClock()), []);
  useEffect(() => startAccountMemorySync(), []);
  useEffect(() => startLobbyJournal(useGameStore), []);
  useEffect(() => startOnlineSync(), []);
  useEffect(startHotUpdates, []);
  useEffect(() => {
    if (tab !== 'cultivate') back.current?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !e.repeat && !e.isComposing &&
          !document.querySelector('dialog[open]')) {
        document.querySelector<HTMLButtonElement>('.lobby-subview :is(.game-back, .secret-back, .bestiary-back)')?.click();
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [tab]);
  useMeditationFeedback();
  const sectRoom = tab !== 'sect' ? '' : forbiddenOpen ? 'forbidden' : forgingOpen ? 'forging' : alchemyJourney.open ? 'alchemy' : '';
  return (
    <AccountGate>
    <div className="lobby-shell">
      <div className="lobby-background" aria-hidden="true" />
      {/* 大厅自带天时 HUD；只有纳戒、道友这类通用子页沿用系统栏。 */}
      <SystemBar hidden={tab !== 'bag' && tab !== 'friends'} lobbyActive={tab === 'cultivate'} />
      {tab === 'cultivate' ? (
        <Lobby key={`lobby-${saveEpoch}`} characterTitleRef={characterTitle} />
      ) : (
        <TabBackContext.Provider value={previous && previousName ? {label:`返回${previousName}`,back:()=>setTab(previous)} : null}>
        <section
          className={`lobby-subview${tab === 'skills' ? ' gongfa-shell' : tab === 'cave' ? ' cave-shell' : tab === 'map' ? ' atlas-shell' : tab === 'sect' ? (forbiddenOpen ? ' trial-shell' : alchemyJourney.open || forgingOpen ? ' alchemy-shell' : ' sect-shell') : tab === 'market' ? ' commerce-shell' : tab === 'inventory' ? ' neishi-shell' : tab === 'roots' ? ' lg-shell' : tab === 'beasts' ? ' pet-shell' : tab === 'bestiary' ? ' bestiary-shell' : tab === 'system' ? ' sys-shell' : ''}`}
          aria-label={`${LOBBY_ENTRIES.find((e) => e.id === tab)?.name ?? (tab === 'bestiary' ? '图鉴' : tab === 'system' ? '天机系统' : '修行')}子页`}
          data-inventory-shell={inventoryOpen || undefined}
        >
          {tab === 'skills' ? (
            <GongfaPage backRef={back} />
          ) : tab === 'cave' ? (
            <CavePage backRef={back} returnAlchemy={canReturnAlchemy ? returnAlchemy : undefined} />
          ) : tab === 'map' ? (
            <MapPage backRef={back} returnAlchemy={canReturnAlchemy ? returnAlchemy : undefined} />
          ) : tab === 'sect' ? (
            forbiddenOpen ? <TrialSanctuary kind="forbidden" onBack={()=>useTrialJourney.setState({forbiddenOpen:false})}/> : forgingOpen ? <ForgingWorkshop standalone/> : alchemyJourney.open ? <AlchemyWorkshop standalone /> : <SectPage backRef={back} />
          ) : tab === 'market' ? (
            <MarketPage backRef={back} />
          ) : tab === 'inventory' ? (
            <NeishiPage backRef={back} />
          ) : tab === 'roots' ? (
            <RootsPage backRef={back} />
          ) : tab === 'beasts' ? (
            <PetYardPage backRef={back} />
          ) : tab === 'bestiary' ? (
            <BestiaryPage backRef={back} />
          ) : tab === 'system' ? (
            <SystemPage backRef={back} />
          ) : (
            <>
              <header className="lobby-subview-header">
                <GameBackButton ref={back} label={canReturn ? '返回内视' : '返回大厅'} onClick={() => canReturn ? returnToGear() : setTab('cultivate')} />
                <h2>{LOBBY_ENTRIES.find((e) => e.id === tab)?.name}</h2>
                <span>凡人修行路</span>
              </header>
              <div className="lobby-subview-content">
                <CurrentPage />
              </div>
            </>
          )}
        </section>
        </TabBackContext.Provider>
      )}
      <PageTransition page={`${tab}:${sectRoom}`} depth={tab === 'cultivate' ? 0 : 1 + trailDepth + (sectRoom ? 1 : 0)} />
      <OfflineReport />
      <FloatingTextLayer key={`floating-${sync.generation}-${saveEpoch}`} scope={`${sync.generation}:${saveEpoch}`} allowMeditation={tab === 'cultivate'} />
      <BreakthroughCelebrationOverlay key={`breakthrough-${saveEpoch}`} />
      <StoryHost />
    </div>
    </AccountGate>
  );
}
