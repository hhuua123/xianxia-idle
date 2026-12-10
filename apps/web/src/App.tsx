import {TrialSanctuary} from './components/events/TrialSanctuary';
import {useTrialJourney} from './stores/trialJourney';
import {ForgingWorkshop} from './components/growth/ForgingWorkshop';
import {useForgingJourney} from './stores/forgingJourney';
import { AlchemyWorkshop } from './components/growth/AlchemyWorkshop';
import {useAlchemyJourney} from './stores/alchemyJourney';
import { BreakthroughCelebrationOverlay } from './components/game/BreakthroughCelebrationOverlay';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { startOnlineSync } from './services/onlineBridge';
import { syncClient } from './services/syncClient';
import { useGameStore } from './stores/gameStore';
import { startLocalClock } from './stores/localClock';
import { startLobbyJournal } from './stores/lobbyJournal';
import { configureFloatingScope, FloatingTextLayer, GameBackButton, ScrollCard } from './components/game';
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
import { PetYardPage } from './pages/PetYardPage';
import { BestiaryPage } from './pages/BestiaryPage';
import { SystemPage } from './pages/SystemPage';
import { LocalSaveNotice } from './components/LocalSaveNotice';
function CurrentPage() {
  const tab = useGameStore((s) => s.activeTab);
  switch (tab) {
    case 'bag':
      return <InventoryPage />;
    case 'friends':
      return (
        <ScrollCard variant="jade">
          <h2>道友</h2>
          <p className="sect-intro">仙途同行，静候相逢。</p>
          <ul className="friends-destinations" aria-label="道友分类">
            <li><h3>傀儡机甲</h3><span>待开发</span></li>
            <li><h3>修真道徒</h3><span>道徒玩法 · 待开放</span></li>
            <li><h3>宇内道友</h3><span>待开发</span></li>
          </ul>
        </ScrollCard>
      );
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
  const online = sync.online;
  const localSaveProblem = useGameStore((s) => s.localSaveProblem);
  const problem = online ? null : localSaveProblem;
  const dark = useGameStore((s) => s.isDark),
    message = useGameStore((s) => s.storageMessage),
    tab = useGameStore((s) => s.activeTab),
    setTab = useGameStore((s) => s.setActiveTab);
  const back = useRef<HTMLButtonElement>(null);
  const characterTitle = useRef<HTMLHeadingElement>(null);
  const [localRecovery, setLocalRecovery] = useState('');
  useEffect(() => {
    if (problem) setLocalRecovery('');
    else if (localRecovery) (characterTitle.current ?? back.current)?.focus();
  }, [problem, localRecovery]);
  const inventoryOpen = tab === 'bag';
  const journey = useGameStore((s) => s.gearJourney);
  const saveEpoch = useGameStore((s) => s.inventorySaveEpoch);
  const rootJourney = useGameStore((s) => s.rootJourney);
  const clearRootJourney = useGameStore((s) => s.clearRootJourney);
  const returnToRootArray = useGameStore((s) => s.returnToRootArray);
  const canReturnToGongfa = useGameStore(s => s.activeTab === 'roots' && !!s.player.qiV2 && s.gongfaDestination === 'array');
  const returnToGongfa = useGameStore(s => s.returnToGongfaFromArray);
  const canReturnToArray = tab === 'cave' && rootJourney && !rootJourney.returning &&
    rootJourney.generation === sync.generation && rootJourney.saveEpoch === saveEpoch;
  useEffect(() => {
    if (rootJourney && (rootJourney.generation !== sync.generation || rootJourney.saveEpoch !== saveEpoch))
      clearRootJourney();
  }, [rootJourney, sync.generation, saveEpoch, clearRootJourney]);
  const forbiddenOpen=useTrialJourney(s=>s.forbiddenOpen);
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
  useEffect(() => startLocalClock(useGameStore.getState), []);
  useEffect(() => startLobbyJournal(useGameStore), []);
  useEffect(() => startOnlineSync(), []);
  useEffect(() => {
    if (tab !== 'cultivate') back.current?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !e.repeat && !e.isComposing &&
          !document.querySelector('dialog[open]'))
        forbiddenOpen && tab==='sect' ? useTrialJourney.setState({forbiddenOpen:false}) : forgingOpen && tab==='sect' ? useForgingJourney.setState({open:false}) : alchemyJourney.open && tab==='sect' ? useAlchemyJourney.setState({open:false}) : canReturnAlchemy ? returnAlchemy() : canReturn ? returnToGear() : canReturnToArray ? returnToRootArray() : canReturnToGongfa ? returnToGongfa() : setTab(tab === 'bestiary' ? 'inventory' : 'cultivate');
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [tab, setTab, canReturn, returnToGear, canReturnToArray, returnToRootArray, canReturnToGongfa, returnToGongfa, canReturnAlchemy, alchemyJourney.open, forgingOpen, forbiddenOpen]);
  useMeditationFeedback();
  return (
    <div className="lobby-shell" data-save-notice={!!(message || problem) || undefined}>
      <div className="lobby-background" aria-hidden="true" />
      {/* 大厅自带天时 HUD；只有纳戒、道友这类通用子页沿用系统栏。 */}
      <SystemBar hidden={tab !== 'bag' && tab !== 'friends'} lobbyActive={tab === 'cultivate'} />
      <p className="sr-only" role="status" aria-atomic="true" aria-label="本地角色恢复结果">{localRecovery}</p>
      {(message || problem) && <LocalSaveNotice message={message} problem={problem} onRecovery={setLocalRecovery} />}
      {tab === 'cultivate' ? (
        <Lobby key={`lobby-${saveEpoch}`} characterTitleRef={characterTitle} />
      ) : (
        <section
          className={`lobby-subview${tab === 'skills' ? ' gongfa-shell' : tab === 'cave' ? ' cave-shell' : tab === 'map' ? ' atlas-shell' : tab === 'sect' ? (forbiddenOpen ? ' trial-shell' : alchemyJourney.open || forgingOpen ? ' alchemy-shell' : ' sect-shell') : tab === 'market' ? ' commerce-shell' : tab === 'inventory' ? ' neishi-shell' : tab === 'roots' ? ' lg-shell' : tab === 'beasts' ? ' pet-shell' : tab === 'bestiary' ? ' bestiary-shell' : tab === 'system' ? ' sys-shell' : ''}`}
          aria-label={`${LOBBY_ENTRIES.find((e) => e.id === tab)?.name ?? (tab === 'bestiary' ? '图鉴' : tab === 'system' ? '天机系统' : '修行')}子页`}
          data-inventory-shell={inventoryOpen || undefined}
        >
          {tab === 'skills' ? (
            <GongfaPage backRef={back} />
          ) : tab === 'cave' ? (
            <CavePage backRef={back} />
          ) : tab === 'map' ? (
            <MapPage backRef={back} />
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
                <span>川国修仙录</span>
              </header>
              <div className="lobby-subview-content">
                <CurrentPage />
              </div>
            </>
          )}
        </section>
      )}
      {canReturnAlchemy&&<div className="alchemy-return"><GameBackButton label="返回丹堂 · 继续配药" onClick={returnAlchemy}/></div>}
      <OfflineReport />
      {import.meta.env.DEV && !online && tab !== 'skills' && tab !== 'inventory' && tab !== 'roots' && tab !== 'bestiary' && tab !== 'system' && !inventoryOpen && !alchemyJourney.open && !forgingOpen && !forbiddenOpen && <DevDebugger />}
      <FloatingTextLayer key={`floating-${sync.generation}-${saveEpoch}`} scope={`${sync.generation}:${saveEpoch}`} allowMeditation={tab === 'cultivate'} />
      <BreakthroughCelebrationOverlay key={`breakthrough-${saveEpoch}`} />
    </div>
  );
}
