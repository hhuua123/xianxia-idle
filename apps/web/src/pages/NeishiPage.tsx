import { useActionNotice } from '../components/game/ActionNotice';
import { useEffect, useState, useSyncExternalStore, type Ref } from 'react';
import type { CombatStatId, EquipmentSlot } from '@xianxia/shared';
import { useGameStore } from '../stores/gameStore';
import { syncClient, type SyncView } from '../services/syncClient';
import { GameBackButton } from '../components/game';
import { DaoCodexPanel } from '../components/growth/PreservationPanels';
import { CharacterOverview } from '../components/neishi/CharacterOverview';
import { EquipmentCompareDrawer } from '../components/neishi/EquipmentCompareDrawer';
import { AttributeSourcePopover } from '../components/neishi/AttributeSourcePopover';
import { ArtifactNurturePanel } from '../components/neishi/ArtifactNurturePanel';
import '../components/neishi/neishi.css';

type Section = 'person' | 'artifact' | 'codex';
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
  const navigate = useGameStore((s)=>s.setActiveTab);
  const openSkills = useGameStore((s)=>s.openSkillLoadout);
  const clearJourney = useGameStore((s)=>s.clearGearJourney);
  const [section,setSection] = useState<Section>('person');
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
        {([['person','人物'],['artifact','本命法宝'],['codex','道藏']] as const).filter(([id])=>id!=='artifact'||player.natalArtifact.unlocked).map(([id,name])=>
          <button key={id} type="button" aria-pressed={section===id} onClick={()=>selectSection(id)}>{name}</button>)}
      </nav>
      <nav className="ns-shortcuts" aria-label="修行快捷入口">
        <button type="button" onClick={()=>navigate('beasts')}><img src="/assets/ui/sub_beast.png" alt="" />灵兽</button>
        <button type="button" onClick={()=>{
          useGameStore.getState().setNeishiPanel('training');navigate('skills');
        }}><img src="/assets/ui/nav_gongfa.png" alt="" />演武</button>
        <button type="button" onClick={()=>navigate('bag')}><img src="/assets/ui/sub_bag.png" alt="" />纳戒</button>
      </nav>
      <span className="ns-game-name">川国修仙录</span>
    </header>
    <main className="ns-main">
      {sync.online && !sync.authenticated ? <p className="ns-waiting" role="status">正在读取云端状态 · {sync.message}</p>
        : section==='person' ? <CharacterOverview player={player} onSlot={selectSlot}
          onStat={(id,anchor)=>setOverlay({kind:'attribute',id,anchor})} onArtifact={()=>selectSection('artifact')} onSkills={openSkills}
          activeStat={overlay?.kind==='attribute' ? overlay.id : undefined}
          activeSlot={overlay?.kind==='gear' ? overlay.slot : undefined} />
          : section==='artifact' ? <ArtifactNurturePanel /> : <div className="ns-codex"><DaoCodexPanel /></div>}
    </main>
    <footer className="ns-footer">{sync.online ? `云端 · ${sync.message}` : 'Esc 返回大厅'}</footer>
    {!(sync.online && !sync.authenticated) && overlay?.kind==='gear' &&
      <EquipmentCompareDrawer key={overlay.slot} player={player} slot={overlay.slot} initialId={overlay.candidateId}
        close={()=>{
          const slot=overlay.slot;
          setOverlay(null);
          requestAnimationFrame(()=>document.querySelector<HTMLButtonElement>(`.ns-slot[data-slot="${slot}"]`)?.focus({preventScroll:true}));
        }} onNotice={setNotice} />}
    {!(sync.online && !sync.authenticated) && overlay?.kind==='attribute' &&
      <AttributeSourcePopover key={overlay.id} player={player} id={overlay.id} anchor={overlay.anchor} close={()=>setOverlay(null)}
        onSlot={selectSlot} onSkills={openSkills} onRoots={()=>navigate('roots')} onArtifact={()=>selectSection('artifact')}
        onCodex={()=>selectSection('codex')} />}
  </>;
}
