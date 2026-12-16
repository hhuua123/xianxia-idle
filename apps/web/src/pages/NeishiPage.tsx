import { AlchemyForgeLedger } from '../components/neishi/AlchemyForgeLedger';
import { GameButton } from '../components/game/GameButton';
import { PhonePages } from '../components/phone/PhonePages';
import { useActionNotice } from '../components/game/ActionNotice';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type Ref } from 'react';
import { realmMeets, type CombatStatId, type EquipmentSlot } from '@xianxia/shared';
import { useGameStore } from '../stores/gameStore';
import { syncClient, type SyncView } from '../services/syncClient';
import { GameBackButton } from '../components/game';
import { DaoCodexPanel } from '../components/growth/PreservationPanels';
import { GearEnhancement } from '../components/neishi/GearEnhancement';
import { CharacterOverview } from '../components/neishi/CharacterOverview';
import { EquipmentCompareDrawer } from '../components/neishi/EquipmentCompareDrawer';
import { AttributeSourcePopover } from '../components/neishi/AttributeSourcePopover';
import { ArtifactWorkshop } from '../components/neishi/ArtifactWorkshop';
import '../components/neishi/neishi.css';

type Section = 'person' | 'codex' | 'artifact';
type Overlay =
  | { kind: 'gear'; slot: EquipmentSlot; candidateId?: number | null }
  | { kind: 'attribute'; id: CombatStatId; anchor: HTMLButtonElement };

export function NeishiPage({backRef}: {backRef:Ref<HTMLButtonElement>}) {
  const sync = useSyncExternalStore(syncClient.subscribe,syncClient.getSnapshot);
  const saveEpoch = useGameStore((state)=>state.inventorySaveEpoch);
  return <NeishiWorkspace key={`${sync.generation}:${saveEpoch}`} backRef={backRef} sync={sync} saveEpoch={saveEpoch} />;
}

function NeishiWorkspace({backRef,sync,saveEpoch}: {backRef:Ref<HTMLButtonElement>;sync:SyncView;saveEpoch:number}) {
  const player = useGameStore((s)=>s.player);
  const artifactAvailable = realmMeets(player,'jindan');
  const navigate = useGameStore((s)=>s.setActiveTab);
  const openSkills = useGameStore((s)=>s.openSkillLoadout);
  const clearJourney = useGameStore((s)=>s.clearGearJourney);
  const [enhancing,setEnhancing]=useState<EquipmentSlot|null>(null);
  const [ledger,setLedger]=useState(false);
  const [section,setSection] = useState<Section>('person');
  const mainRef=useRef<HTMLElement>(null);
  useLayoutEffect(()=>{if(mainRef.current)mainRef.current.scrollTop=0;},[section]);
  const [notice,setNotice] = useActionNotice('');
  const [overlay,setOverlay] = useState<Overlay|null>(()=>{
    const context = useGameStore.getState().gearJourney;
    return context?.returning && context.generation===sync.generation && context.saveEpoch===saveEpoch
      ? {kind:'gear',slot:context.slot,candidateId:context.candidateId} : null;
  });
  useEffect(() => {
    if (useGameStore.getState().gearJourney) clearJourney();
  },[clearJourney]);
  const selectSection = (next:Section) => {setOverlay(null);setSection(next);};
  const selectSlot = (slot:EquipmentSlot) => setOverlay({kind:'gear',slot});
  return <>
    <header className="ns-header">
      <GameBackButton ref={backRef} onClick={()=>navigate('cultivate')} />
      <div className="ns-title"><h1>内视</h1><span>观己身 · 明所修</span></div>
      <nav className="ns-tabs" aria-label="内视分页">
        {([['person','人物'],['codex','道藏']] as const).map(([id,name])=>
          <GameButton skin="tab" fit key={id} type="button" aria-pressed={section===id} onClick={()=>selectSection(id)}>{name}</GameButton>)}
        {artifactAvailable && <GameButton skin="tab" fit type="button" aria-pressed={section==='artifact'} onClick={()=>selectSection('artifact')}>本命法宝</GameButton>}
        <GameButton skin="tab" fit type="button" onClick={()=>setLedger(true)}>丹器详情</GameButton>
        <GameButton skin="custom" type="button" onClick={()=>navigate('bestiary')}>图鉴</GameButton>
      </nav>
      <span className="ns-game-name">凡人修行路</span>
    </header>
    <main ref={mainRef} className="ns-main"><PhonePages label={{person:'内视',codex:'道藏',artifact:'本命法宝'}[section]}>
      {sync.online && !sync.authenticated ? <p className="ns-waiting" role="status">正在读取云端状态 · {sync.message}</p>
        : section==='person' ? <CharacterOverview player={player} onSlot={selectSlot} onEnhance={setEnhancing}
          onStat={(id,anchor)=>setOverlay({kind:'attribute',id,anchor})} onSkills={openSkills} onArtifact={()=>selectSection('artifact')}
          activeStat={overlay?.kind==='attribute' ? overlay.id : undefined}
          activeSlot={overlay?.kind==='gear' ? overlay.slot : undefined} />
          : section==='artifact' && artifactAvailable ? <ArtifactWorkshop /> : <div className="ns-codex"><DaoCodexPanel /></div>}
    </PhonePages></main>
    {enhancing && !(sync.online && !sync.authenticated) && <GearEnhancement player={player} initial={enhancing} close={()=>setEnhancing(null)} />}
    {ledger && <AlchemyForgeLedger player={player} onClose={()=>setLedger(false)} />}
    <footer className="ns-footer">{sync.online ? `云端 · ${sync.message}` : 'Esc 返回大厅'}</footer>
    {!(sync.online && !sync.authenticated) && overlay?.kind==='gear' &&
      <EquipmentCompareDrawer onEnhance={()=>{setOverlay(null);setEnhancing(overlay.slot)}} key={overlay.slot} player={player} slot={overlay.slot} initialId={overlay.candidateId}
        close={()=>{
          const slot=overlay.slot;
          setOverlay(null);
          requestAnimationFrame(()=>document.querySelector<HTMLButtonElement>(`.ns-slot[data-slot="${slot}"]`)?.focus({preventScroll:true}));
        }} onNotice={setNotice} />}
    {!(sync.online && !sync.authenticated) && overlay?.kind==='attribute' &&
      <AttributeSourcePopover key={overlay.id} player={player} id={overlay.id} anchor={overlay.anchor} close={()=>setOverlay(null)}
        onSlot={selectSlot} onSkills={openSkills} onRoots={()=>navigate('roots')}
        onCodex={()=>selectSection('codex')} />}
  </>;
}
