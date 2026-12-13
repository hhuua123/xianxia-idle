import { GameButton } from '../components/game/GameButton';
import { ActionStatus } from '../components/game/ActionStatus';
import { ActionNotice } from '../components/game/ActionNotice';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type Ref } from 'react';
import { SPIRIT_ELEMENTS, type ElementId } from '@xianxia/shared';
import { GameBackButton } from '../components/game';
import { ArrayStage, MilestoneStage, Orbit, OverviewSummaries, resultTitle } from '../components/linggen/LinggenStage';
import { ArrayPanel, GrowthPanel, MilestonePanel, ResonancePanel } from '../components/linggen/LinggenPanels';
import { arrayPlan, elementName, getResonancePlan, number, pct } from '../components/linggen/linggenModel';
import { describeSpiritAction, matchSpiritReceipt, type SpiritAction, type SpiritOutcome } from '../services/spiritConfirmation';
import { QiWithdrawals } from '../components/linggen/QiWithdrawals';
import { syncClient } from '../services/syncClient';
import { settledLocalAction, useGameStore } from '../stores/gameStore';
import '../components/linggen/linggen.css';
import { RootEconomyPage } from '../components/linggen/RootEconomyPage';

type View = 'overview' | 'milestone' | 'array' | 'resonance';
type RootResult = Extract<SpiritOutcome,{kind:'upgradeRoot'}>;
const isMilestone = (result: SpiritOutcome | null): result is RootResult =>
  result?.kind === 'upgradeRoot' && (result.receipt.stageBefore===0 ||
    [11,21,31].includes(result.receipt.stageAfter));

export function RootsPage({backRef}: {backRef:Ref<HTMLButtonElement>}) {
  const player = useGameStore((s)=>s.player);
  const setTab = useGameStore((s)=>s.setActiveTab);
  const journey = useGameStore((s)=>s.rootJourney);
  const arrayRequested = useGameStore((s)=>s.gongfaDestination === 'array');
  const saveEpoch = useGameStore((s)=>s.inventorySaveEpoch);
  const sync = useSyncExternalStore(syncClient.subscribe,syncClient.getSnapshot);
  const returned = journey?.returning && journey.generation===sync.generation && journey.saveEpoch===saveEpoch ? journey : null;
  const [view,setView] = useState<View>(returned || arrayRequested ? 'array' : 'overview');
  const [selected,setSelected] = useState<ElementId>(returned?.element ?? player.spiritRoots.affinity[0] ?? SPIRIT_ELEMENTS[0].id);
  const [target,setTarget] = useState<string>();
  const [feedback,setFeedback] = useState<{scope:string; message:string; outcome:SpiritOutcome | null}>();
  const scope = `${sync.generation}:${saveEpoch}`;
  const outcome = feedback?.scope===scope ? feedback.outcome : null;
  const notice = feedback?.scope===scope ? feedback.message : '';
  const visible = view==='milestone' && !isMilestone(outcome) ? 'overview' : view;
  const main = useRef<HTMLElement>(null);
  const nextFocus = useRef<string | null>(null);
  const localAttempt = useRef(false);
  const resonance = getResonancePlan(player,visible==='resonance'?target:undefined);
  const array = arrayPlan(player);
  const pending = sync.spiritPending;
  const blocked = !!pending || sync.qiActionPending || (sync.online && (!sync.authenticated || sync.busy));
  const changeView = (next:View, restore=false, element?:ElementId) => {
    nextFocus.current = element ? `.lg-node[data-element="${element}"]`
      : restore && (visible==='array'||visible==='resonance') ? `[data-lg-return="${visible}"]`
      : '[data-lg-focus]';
    setView(next);
    main.current?.scrollTo({top:0});
  };
  useLayoutEffect(()=>{
    if(!nextFocus.current) return;
    main.current?.querySelector<HTMLElement>(nextFocus.current)?.focus();
    nextFocus.current=null;
  },[visible]);
  const showResult = (result: SpiritOutcome) => {
    setFeedback({scope,message:'',outcome:result});
    if (!player.qiV2 && isMilestone(result) && view==='overview' && result.receipt.element===selected)
      changeView('milestone');
  };
  useEffect(()=>{
    if (returned) useGameStore.getState().clearRootJourney();
  },[returned]);
  useEffect(()=>{
    if (!sync.spiritOutcome) return;
    const result=syncClient.takeSpiritOutcome();
    if(result) showResult(result);
  },[sync.spiritOutcome,scope,view,selected]);
  useEffect(()=>{
    const close=(e:KeyboardEvent)=>{
      if(e.key!=='Escape' || e.defaultPrevented || e.repeat || e.isComposing ||
        player.qiV2 || visible==='overview' || document.querySelector('dialog[open]')) return;
      e.preventDefault();
      changeView('overview',true);
    };
    window.addEventListener('keydown',close,true);
    return ()=>window.removeEventListener('keydown',close,true);
  },[visible,player.qiV2]);

  const perform = async (action:SpiritAction) => {
    if(blocked || localAttempt.current || syncClient.getSnapshot().spiritPending) return;
    const store=useGameStore.getState();
    const shown=describeSpiritAction(player,action);
    const latest=describeSpiritAction(store.player,action);
    if (!shown || JSON.stringify(shown)!==JSON.stringify(latest)) {
      setFeedback({scope,message:'条件已变化，请核对当前预览。',outcome:null});
      return;
    }
    if(syncClient.isOnline()){
      const result=syncClient.submitSpiritAction(action);
      if(!result?.ok) setFeedback({scope,message:result?.message??'未能提交，请核对连接。',outcome:null});
      else setFeedback(undefined);
      return;
    }
    localAttempt.current=true;
    try {
      const result = await settledLocalAction(action.kind==='testRoots'?store.testRoots():action.kind==='upgradeRoot'?store.upgradeRoot(action.element):store.upgradeArray());
      if(result.ok && result.detail) showResult(matchSpiritReceipt(shown,result.detail,useGameStore.getState().player));
      else setFeedback({scope,message:result.message,outcome:null});
    } finally { localAttempt.current=false; }
  };
  const back = ()=>visible==='overview'?setTab('cultivate'):changeView('overview',true);
  const feedbackText = pending
    ? `待同步 · ${pending.kind==='testRoots'?'免费测灵根':pending.kind==='upgradeArray'?'聚灵阵升级':elementName(pending.element)+'培养'} · ${sync.message}`
    : notice || (outcome?.kind==='testRoots' ? `测灵根完成 · ${outcome.receipt.affinity.map(elementName).join('、')} · ${outcome.receipt.fateRemark}`
      : outcome?.kind==='upgradeArray' ? `聚灵阵已升至第 ${outcome.receipt.toLevel} 重${player.spiritArrayLevel > outcome.receipt.toLevel ? ` · 当前第 ${player.spiritArrayLevel} 重` : ''}`
      : outcome?.kind==='upgradeRoot' ? `${elementName(outcome.receipt.element)}已升至第 ${outcome.receipt.stageAfter} 阶 · 消耗 ${outcome.receipt.qiCost} 灵气${outcome.resonanceChanged && outcome.receipt.resonanceAfter ? ` · 新激活${outcome.receipt.resonanceAfter.name} +${pct(outcome.receipt.resonanceAfter.bonusRate)}` : ''}${player.spiritRoots.stages[outcome.receipt.element] > outcome.receipt.stageAfter ? ` · 当前第 ${player.spiritRoots.stages[outcome.receipt.element]} 阶` : ''}`
      : outcome?.kind==='reselect' ? `已读取权威存档，请重新核对。${outcome.message??''}`
      : outcome?.kind==='unconfirmed' ? '未能确认本次结果。权威存档已更新，请核对后再操作。'
      : sync.online && (!sync.authenticated || sync.busy) ? sync.message : '');
  if (player.qiV2) return <RootEconomyPage player={player} selected={selected} onSelect={setSelected}
    focusArray={arrayRequested} sourceFocus={returned?.facility} backRef={backRef}
    onBack={()=>arrayRequested ? useGameStore.getState().returnToGongfaFromArray() : setTab('cultivate')}
    onSource={id=>useGameStore.getState().visitRootMaterialSource(id,selected)}
    onAction={action=>void perform(action)} blocked={blocked} feedback={feedbackText}/>;
  return <>
    <header className="lg-header">
      <GameBackButton ref={backRef} onClick={back} label={visible==='overview'?'返回大厅':'返回五行'}/>
      <h1>灵 根</h1><p>观五行 · 养本源</p>
      <div className="lg-header-resource"><span>灵气</span> <strong>{number.format(player.spiritQi)}</strong> <span>/ {number.format(array.current.poolCapacity)}</span>
        {array.baseFull && <b className="lg-badge">{array.array ? '基础池已满' : '已满'}</b>}</div><span className="lg-brand">凡人修行路</span>
    </header>
    <ActionNotice message={pending ? '' : feedbackText} announceInitial={false}/><main className="lg-main" ref={main}>
      <div className="lg-layout" data-view={visible}>
        <section className="lg-scene">
          <header><h2 tabIndex={-1} data-lg-focus>{visible==='overview'?'五行灵根':visible==='array'?'聚灵法阵':visible==='resonance'?'五行共鸣':outcome?.kind==='upgradeRoot'?resultTitle(outcome):''}</h2>
            <p>{visible==='overview'?'一根得性，五行同修。':visible==='array'?`第 ${player.spiritArrayLevel} 重 · 立阵引灵，积气成海。`:visible==='resonance'?'五脉相应，本源同鸣。':'灵脉初通，道基渐稳。'}</p></header>
          {(visible==='overview'||visible==='resonance') && <Orbit player={player} selected={selected} onSelect={setSelected}
            mode={visible} threshold={resonance.target.minStage} count={resonance.count}/>}
          {visible==='overview' && <OverviewSummaries player={player} onArray={()=>{
            changeView('array');
          }} onResonance={()=>{
            setTarget(undefined);changeView('resonance');
          }}/>}
          {visible==='milestone' && isMilestone(outcome) && <MilestoneStage receipt={outcome.receipt} rules={player.qiEconomyRulesVersion}/>}
          {visible==='array' && <ArrayStage player={player}/>}
        </section>
        <section className="lg-panel" data-lg-anchor="panel" aria-label={visible==='overview'?'灵根培养':visible==='array'?'法阵升级':visible==='resonance'?'共鸣详情':'培养结果'}>
          {visible==='overview' && <GrowthPanel player={player} element={selected} busy={blocked} online={sync.online}
            onGrow={()=>perform({kind:'upgradeRoot',element:selected})} onTest={()=>perform({kind:'testRoots'})} onRecover={()=>void syncClient.syncNow()}/>}
          {visible==='array' && <ArrayPanel player={player} busy={blocked} onUpgrade={()=>perform({kind:'upgradeArray'})}
            onSource={(id)=>useGameStore.getState().visitRootMaterialSource(id,selected)}/>}
          {visible==='array' && <QiWithdrawals player={player}/>}
          {visible==='resonance' && <ResonancePanel player={player} requested={target} onTarget={setTarget}
            onCultivate={(id)=>{setSelected(id);changeView('overview',true,id);}}/>}
          {visible==='milestone' && isMilestone(outcome) && <MilestonePanel player={player} result={outcome}
            onBack={()=>changeView('overview',true,selected)} onInsight={()=>setTab('inventory')}/>}
          {(pending || (isMilestone(outcome) && visible==='overview')) && visible!=='milestone' && <ActionStatus waiting={!!pending && sync.busy}>{pending&&<p>{feedbackText}</p>}
            {pending && !sync.busy && !sync.needsReauth && <GameButton skin="link" fit type="button" className="lg-link" onClick={()=>void syncClient.syncNow()}>重试同步</GameButton>}
            {pending && sync.needsReauth && <GameButton skin="link" fit type="button" className="lg-link" onClick={()=>setTab('cultivate')}>返回大厅重新登录</GameButton>}
            {isMilestone(outcome) && visible==='overview' && <GameButton skin="link" fit type="button" className="lg-link" onClick={()=>changeView('milestone')}>查看培养结果 ›</GameButton>}
          </ActionStatus>}
        </section>
      </div>
    </main>
    <footer className="lg-footer">Esc {visible==='overview'?'返回大厅':'返回五行'}</footer>
  </>;
}
