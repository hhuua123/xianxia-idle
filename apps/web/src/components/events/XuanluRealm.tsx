import { Foundry } from '../foundry/Foundry';
import { foundry, vesselPlan } from '@xianxia/shared';
import { GameButton } from '../game/GameButton';
import { ActionStatus } from '../game/ActionStatus';
import { PhonePanel } from '../phone/PhonePanel';
import {useEffect,useRef,useState,useSyncExternalStore,type CSSProperties} from 'react';
import {XUANLU,getXuanluState,getItemConfig,countUnlockedItem,realmMeets,type XuanluDetail,type XuanluReceipt,type BattleResult,type SyncResponse} from '@xianxia/shared';
import {useGameStore,settledLocalAction} from '../../stores/gameStore';
import {syncClient} from '../../services/syncClient';
import {BattleReportModal,GameBackButton,ScrollModal,SealButton} from '../game';
import {ItemName} from '../game/RealmGrade';
import {useActionNotice} from '../game/ActionNotice';
import {XUANLU_ACTION_MESSAGES,matchesXuanluReceipt as matchingReceipt,type XuanluCommand} from '../../utils/xuanluFeedback';
import './xuanlu-realm.css';
import { claimReceipt, currentBattleScene, isBackgroundReceipt, useBattleScene } from '../../services/receiptClaims';

const positions=[[61,91],[43,82],[60,74],[28,68],[46,62],[69,56],[38,50],[72,44],[50,38],[72,32],[55,26],[73,21]];
function NodeMark({cleared}:{cleared:boolean}) {
  return <svg viewBox="0 0 20 20" aria-hidden="true">{cleared?<path d="m4 10 4 4 8-9"/>:<><rect x="5" y="9" width="10" height="8" rx="1"/><path d="M7 9V6a3 3 0 0 1 6 0v3m-3 4v1"/></>}</svg>;
}
export function XuanluRealm({onBack}:{onBack:()=>void}) {
  const p=useGameStore(s=>s.player),epoch=useGameStore(s=>s.inventorySaveEpoch);
  const sync=useSyncExternalStore(syncClient.subscribe,syncClient.getSnapshot),x=getXuanluState(p);
  const [vault,setVault]=useState(false);
  const [inspect,setInspect]=useState(false);
  const [selected,setSelected]=useState(Math.min(x.maxFloor+1,12));
  useBattleScene(`${inspect}:${selected}`);
  const [busy,setBusy]=useState(false),[,setNotice]=useActionNotice('');
  const [report,setReport]=useState<BattleResult|null>(null),[result,setResult]=useState<XuanluReceipt|null>(null);
  const [sweep,setSweep]=useState<{floors:number;dayKey:number;actionId:number}|null>(null);
  const inFlight=useRef(false);
  const tokens=countUnlockedItem(p,XUANLU.sweepToken),locked=!realmMeets(p,'foundation');
  const disabled=busy||syncClient.hasBlockingWrite(),day=p.stamina.lastResetDayKey,swept=x.sweepDay===day;
  const enemy=XUANLU.floors[selected-1],insufficient=p.stamina.current+p.stamina.reserve<XUANLU.challengeStamina;
  const sweepStale=!!sweep&&(sweep.actionId!==x.actionId+1||sweep.dayKey!==day||sweep.floors>x.maxFloor);
  const sweepUnaffordable=!!sweep&&sweep.floors>tokens;
  useEffect(()=>{setReport(null);setResult(null);setSweep(null);setBusy(false);setSelected(Math.min(getXuanluState(useGameStore.getState().player).maxFloor+1,12));},[epoch,sync.generation]);
  async function run(command:XuanluCommand) {
    if(disabled||inFlight.current)return;
    inFlight.current=true;setBusy(true);setNotice('');
    const identity={epoch,generation:sync.generation,scene:currentBattleScene()};let receipt:XuanluDetail|undefined;
    const receive=(event:Event)=>{
      const response=(event as CustomEvent<SyncResponse>).detail;
      if (isBackgroundReceipt(response)) return;
      receipt=response.actionResults.find(v=>matchingReceipt(v,command)) as XuanluDetail|undefined;
      claimReceipt(receipt);
    };
    window.addEventListener('xianxia-sync-results',receive);
    try {
      const r=await settledLocalAction(useGameStore.getState().worldAction(command));
      if(r.pending)await syncClient.syncNow();
      if(identity.scene!==currentBattleScene()||identity.epoch!==useGameStore.getState().inventorySaveEpoch||identity.generation!==syncClient.getSnapshot().generation)return;
      const detail=matchingReceipt(r.detail,command)?r.detail:receipt;
      const saved=getXuanluState(useGameStore.getState().player).lastReceipt;
      const confirmed=detail??(matchingReceipt(saved,command)?saved:undefined);
      if(confirmed){
        setResult(confirmed);
        setSelected(Math.min(getXuanluState(useGameStore.getState().player).maxFloor+1,12));
        setSweep(null);
        if(detail?.report) setReport(detail.report);
        else if(confirmed.kind!=='sweep' && !confirmed.won) setNotice('本次挑战未胜，消耗1点精力，通关进度保留。');
      }
      else setNotice(r.pending?'请求已保留，请核对云籍回执。':XUANLU_ACTION_MESSAGES[r.message]??r.message);
    }catch{setNotice('结果尚未确认，正在自动同步，勿重复提交。');}
    finally{window.removeEventListener('xianxia-sync-results',receive);inFlight.current=false;setBusy(false);}
  }
  const challengeLabel=locked?'筑基初期开放':x.maxFloor===12?'十二层已通关':selected<=x.maxFloor?'本层已通关':selected!==x.maxFloor+1?'请逐层挑战':insufficient?'精力不足':busy?'正在结算…':`挑战第${selected}层`;
  return <main className="xuanlu-screen" aria-label="玄炉秘境">
    <header className="xuanlu-header"><GameBackButton label="返回山河舆图" onClick={onBack}/><h1>玄炉秘境</h1><span className="xuanlu-entry">筑基初期可入</span><div className="xuanlu-token"><img src={getItemConfig('tower_token')!.icon} alt=""/><span>秘境令 <b>{tokens}</b></span></div></header>
    <div className="xuanlu-body">
      <section className="xuanlu-map" aria-label="十二层玄炉山阶"><img className="xuanlu-landscape" src="/assets/xuanlu/scene.webp" alt="古炉遗址、矿洞和十二重石阶相连的山间秘境"/>
        <nav className="xuanlu-nodes" aria-label="选择玄炉层数">{XUANLU.floors.map((f,i)=>{
          const cleared=f.floor<=x.maxFloor,next=f.floor===x.maxFloor+1;
          return <GameButton skin="custom" key={f.floor} style={{'--node-x':`${positions[i][0]}%`,'--node-y':`${positions[i][1]}%`} as CSSProperties} data-cleared={cleared} data-selected={selected===f.floor} data-next={next} aria-pressed={selected===f.floor} aria-label={`第${f.floor}层${cleared?'已通关':next?'待挑战':'未解锁'}`} onClick={()=>{setSelected(f.floor);setInspect(true);}} disabled={busy}><strong>{String(f.floor).padStart(2,'0')}</strong>{!next&&<NodeMark cleared={cleared}/>}</GameButton>;
        })}</nav>
        <button className="fd-enter" disabled={busy} onClick={()=>setVault(true)}><img src={getItemConfig(vesselPlan('forging',0))!.icon} alt=""/>上古炉藏</button>
        {vault&&<Foundry vault close={()=>setVault(false)}/>}
        <p className="xuanlu-progress">已通关 <strong>{x.maxFloor} / 12</strong> 层</p>
      </section>
      <PhonePanel title="守关者与掉落" trigger={`第 ${selected} 层 · ${enemy.name} · 掉落`} open={inspect} onOpenChange={setInspect}>
      <section className="xuanlu-detail" aria-label="守关者与随机材料"><h2>第{selected}层 · {enemy.name}</h2><img className="xuanlu-guardian" src="/assets/xuanlu/guardian.webp" alt={enemy.name}/><div className="xuanlu-lore"><span>{enemy.realmId==='jindan'?'金丹':'筑基'}{['初期','中期','后期','巅峰','圆满'][enemy.periodIndex]}</span><p>{enemy.intro}</p></div>
        <div className="xuanlu-drop-heading"><h3>可能掉落</h3>{selected>=foundry.dropFloor&&<small>地火精魄 {foundry.chanceBp/100}%</small>}</div>
        <ul className="xuanlu-core-drops">{XUANLU.coreItemIds.map(id=><li key={id}><img src={getItemConfig(id)!.icon} alt=""/><ItemName itemId={id}/></li>)}</ul>
        <div className="xuanlu-basic-drops"><span>随机</span>{XUANLU.basicDrops.map(d=><div key={d.itemId}><img src={getItemConfig(d.itemId)!.icon} alt=""/><ItemName itemId={d.itemId}/></div>)}</div>
      </section></PhonePanel>
    </div>
    <footer className="xuanlu-footer">
      <div className="xuanlu-challenge"><SealButton disabled={disabled||locked||selected!==x.maxFloor+1||insufficient} onClick={()=>void run({type:'xuanluChallenge',floor:selected,actionId:x.actionId+1})}>{challengeLabel}</SealButton><small>挑战每层消耗 1 点精力 · 当前 {p.stamina.current+p.stamina.reserve} 点</small></div>
      <section className="xuanlu-sweep" aria-label="玄炉每日扫荡"><div><h2>每日扫荡</h2><p>仅扫荡已通关层数 · 每层消耗1枚秘境令</p><small>{swept?'今日已扫荡，子时补充机会':'每日可扫荡一轮 · 不消耗精力'}</small></div><div className="xuanlu-sweep-action"><SealButton variant="gold" disabled={disabled||locked||swept||x.maxFloor===0||day<0} onClick={()=>setSweep({floors:x.maxFloor,dayKey:day,actionId:x.actionId+1})}>{swept?'今日已扫荡':x.maxFloor===0?'通关后可扫荡':'扫荡已通关层'}</SealButton></div></section>
      {syncClient.hasBlockingWrite()&&<ActionStatus waiting={busy}>结果尚未确认，正在自动同步…</ActionStatus>}
    </footer>
    <ScrollModal open={!!sweep} title="确认玄炉扫荡" closeLabel="关闭扫荡确认" closePosition="top-right" className="xuanlu-confirm" onClose={()=>{if(!busy)setSweep(null);}}>
      <p>选择扫荡到第几层，最高可至第 {x.maxFloor} 层。</p>
      <div className="xuanlu-sweep-stepper" role="group" aria-label="扫荡层数选择">
        <GameButton skin="icon" fit type="button" aria-label="减少扫荡层数" disabled={disabled||sweepStale||!sweep||sweep.floors<=1} onClick={()=>setSweep(current=>current?{...current,floors:Math.max(1,current.floors-1)}:null)}>−</GameButton>
        <output aria-label="扫荡目标层数" aria-live="polite">第 {sweep?.floors} 层</output>
        <GameButton skin="icon" fit type="button" aria-label="增加扫荡层数" disabled={disabled||sweepStale||!sweep||sweep.floors>=x.maxFloor} onClick={()=>setSweep(current=>current?{...current,floors:Math.min(x.maxFloor,current.floors+1)}:null)}>＋</GameButton>
      </div>
      <p>扫荡第 1–{sweep?.floors} 层，消耗 <strong>{sweep?.floors}</strong> 枚秘境令，使用今日唯一一次扫荡机会。</p>
      <p className="xuanlu-confirm-balance">当前拥有 {tokens} 枚秘境令。</p>
      {sweepStale&&<p role="alert">进度或日期已变化，请取消后重新确认。</p>}
      {sweepUnaffordable&&<p role="alert">秘境令不足，可减少扫荡层数或前往宗门坊市购买。</p>}
      <div className="xuanlu-confirm-actions"><SealButton variant="ink" disabled={busy} onClick={()=>setSweep(null)}>取消</SealButton><SealButton disabled={disabled||sweepStale||sweepUnaffordable||swept} onClick={()=>{if(sweep)void run({type:'xuanluSweep',...sweep});}}>确认扫荡</SealButton></div>
    </ScrollModal>
    <ScrollModal open={result?.kind==='sweep'} title="玄炉扫荡收获" onClose={()=>setResult(null)}><p>已扫荡 {result?.floor} 层 · 消耗 {result?.tokensSpent} 枚秘境令</p>{result?.reward.items.length?<ul className="xuanlu-loot">{result.reward.items.map(i=><li key={i.itemId}><img src={getItemConfig(i.itemId)?.icon} alt=""/><ItemName itemId={i.itemId}/><b>×{i.quantity}</b></li>)}</ul>:<p>本轮未寻获炼材，随机结果已记录。</p>}</ScrollModal>
    <BattleReportModal report={report} title="玄炉守关战报" scene={{id:'xuanlu',kind:'trial',subtitle:`第 ${result?.floor??selected} 层`}} reward={result?.reward} settlementNote="战斗与掉落均已结算，回放不会重复领奖。" onClose={()=>setReport(null)}/>
  </main>;
}
