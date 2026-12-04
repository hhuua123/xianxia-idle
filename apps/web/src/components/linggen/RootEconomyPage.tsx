import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type Ref } from 'react';
import {
  getItemConfig, getQiPoolExchangePlan, getRootAllowance, getSpiritArrayUpgradePlan,
  getSpiritResonance, getSpiritRootUpgradePlan, qiV2Array, QI_V2, resourceUnits,
  SPIRIT_ELEMENTS, type CaveFacilityId, type ElementId, type PlayerState, type PoolExchangeItem,
} from '@xianxia/shared';
import { GameBackButton, GameNumber, ScrollModal, SealButton } from '../game';
import { formatGameNumber } from '../../utils/formatNumber';
import { syncClient } from '../../services/syncClient';
import { settledLocalAction, useGameStore } from '../../stores/gameStore';
import { directEffects, elementName, equipmentMaterials } from './linggenModel';
import { ResonancePanel } from './LinggenPanels';
import { useEconomyRoundTiming } from './useEconomyRoundTiming';
import type { SpiritAction } from '../../services/spiritConfirmation';
import './root-economy.css';

const rootReason: Record<string,string> = {
  untested:'先免费测灵根',root_allowance:'本阵培养额度已用完，请先升阵',max_stage:'已达本卷最高阶',
  realm_cap:'当前境界暂不可升此阶',insufficient_capacity:'主阵容量不足',insufficient_qi:'主阵灵气尚未攒够',
};
const arrayReason: Record<string,string> = {
  world_cap:'法阵已至顶级',max_level:'法阵已至顶级',realm_cap:'当前境界暂不可升阵',
  insufficient_capacity:'材料仓容不足',insufficient_materials:'升阵材料尚未备齐',
};

export function RootEconomyPage({player,selected,onSelect,focusArray,sourceFocus,backRef,onBack,onSource,onAction,blocked,feedback}:{
  player:PlayerState; selected:ElementId; onSelect:(id:ElementId)=>void; focusArray:boolean;
  sourceFocus?:CaveFacilityId; backRef:Ref<HTMLButtonElement>; onBack:()=>void; onSource:(id:CaveFacilityId)=>void;
  onAction:(action:SpiritAction)=>void; blocked:boolean; feedback:string;
}) {
  const [details,setDetails]=useState<'array'|'resonance'|'pool'|null>(sourceFocus ? 'array' : null);
  const [returnedFacility] = useState(sourceFocus);
  const [resonanceTarget,setResonanceTarget]=useState<string>();
  const [notice,setNotice]=useState('');
  const [localBusy,setLocalBusy]=useState(false);
  const [exchange,setExchange]=useState<PoolExchangeItem>();
  const sync = useSyncExternalStore(syncClient.subscribe,syncClient.getSnapshot);
  const arrayButton = useRef<HTMLButtonElement>(null);
  const sourceButtons = useRef<Partial<Record<CaveFacilityId,HTMLButtonElement|null>>>({});
  const returnFocus=useRef<HTMLElement|null>(null);
  const restoreFocus=useRef(false);
  useLayoutEffect(()=>{
    if (focusArray) queueMicrotask(()=>arrayButton.current?.focus({preventScroll:true}));
  },[focusArray]);
  useLayoutEffect(()=>{
    if(returnedFacility) {
      setDetails('array');
      restoreFocus.current=true;
    }
  },[returnedFacility]);
  useEffect(()=>{
    if (details==='array' && returnedFacility && restoreFocus.current) {
      sourceButtons.current[returnedFacility]?.focus();
      restoreFocus.current=false;
    }
  },[details,returnedFacility]);
  const toggleDetails=(next:typeof details,event?:React.MouseEvent<HTMLButtonElement>)=>{
    if (next && event) returnFocus.current=event.currentTarget;
    setDetails(next);
    if (!next) restoreFocus.current = false;
  };
  useEffect(()=>{ if (!details) returnFocus.current?.focus(); },[details]);
  const timing = useEconomyRoundTiming();
  const qi = player.qiV2!;
  const income = useGameStore(s=>s.lastSummary?.qiIncome);
  const root = getSpiritRootUpgradePlan(player,selected);
  const array = getSpiritArrayUpgradePlan(player);
  const row = qiV2Array(array.level);
  const allowance = getRootAllowance(player);
  const resonance = getSpiritResonance(player);
  const fill = Math.min(100,player.spiritQi / row.capacity * 100);
  const effects = directEffects(selected,root.stage,root.nextStage ?? root.stage,player);
  const plan = exchange ? getQiPoolExchangePlan(player,exchange,1) : null;
  const buy = async () => {
    if (!plan || plan.reason || blocked || localBusy) return;
    setLocalBusy(true);
    try {
      const result = await settledLocalAction(useGameStore.getState().economyV2Action({kind:'exchangeQiPool',itemId:plan.itemId,quantity:1}));
      setNotice(result.message);
      if(result.ok) setExchange(undefined);
    } finally {setLocalBusy(false);}
  };
  return <div className="root-economy">
    <header className="root-economy-header">
      <GameBackButton ref={backRef} onClick={onBack} label={focusArray && !sourceFocus ? '返回功法' : '返回大厅'}/>
      <h1>灵根与聚灵阵</h1>
      <button className="root-economy-link" onClick={event=>toggleDetails('resonance',event)}>{resonance?.name ?? '五行共鸣'}</button>
    </header>
    <div className="root-economy-grid">
      <section className="root-economy-roots" aria-label="五行灵根">
        <header><h2>五行灵根</h2><p>可培养 <strong>{allowance.available}</strong> 次</p></header>
        <div className="root-economy-elements" role="group" aria-label="选择灵根">
          {SPIRIT_ELEMENTS.map(({id,name})=>{
            const rootPlan=getSpiritRootUpgradePlan(player,id);
            return <button type="button" key={id} aria-pressed={selected===id} onClick={()=>onSelect(id)}>
              <img src={`/assets/icons/root_${id}.png`} width="32" height="32" alt=""/>
              <strong>{name}</strong>
              <small>{rootPlan.displayGradeName} {rootPlan.stage}阶</small>
            </button>;
          })}
        </div>
        <div className="root-economy-cultivate">
          <h3>{elementName(selected)}{player.spiritRoots.affinity.includes(selected) && <small>先天亲和</small>}</h3>
          <div className="root-economy-effects">
            {effects.map(effect=><span key={effect.id}>{effect.name}{' '}
              <b>{effect.percent ? `${(effect.before*100).toFixed(2)} 个百分点` : effect.before.toLocaleString('zh-CN',{maximumFractionDigits:2})}</b>
              {root.nextStage!==null && <em> → {effect.percent ? `${(effect.after*100).toFixed(2)} 个百分点` : effect.after.toLocaleString('zh-CN',{maximumFractionDigits:2})}</em>}
            </span>)}
          </div>
          <div className="root-economy-actions">
            {!qi.rootTested ? <SealButton variant="jade" disabled={blocked} onClick={()=>onAction({kind:'testRoots'})}>免费测灵根</SealButton>
              : <SealButton variant="jade" disabled={blocked||!root.upgradeable} onClick={()=>onAction({kind:'upgradeRoot',element:selected})}>
                {root.atMaxStage ? '已满阶' : `培养 · ${formatGameNumber(root.qiCost)} 灵气`}
              </SealButton>}
            <small>{root.insufficientReason ? rootReason[root.insufficientReason] : root.discountApplied ? '已采用当前最高折扣' : `升至 ${root.nextStage} 阶`}</small>
          </div>
        </div>
      </section>
      <section className="root-economy-array" aria-label="聚灵阵">
        <header><h2>聚灵阵 <span>{array.level} 级</span></h2><span className="root-economy-cycle">下轮 {Math.ceil(timing.qiMs/1000)} 秒</span></header>
        <div className="root-economy-qi">
          <div><label>主阵灵气</label><strong><GameNumber value={player.spiritQi}/> <small>/ <GameNumber value={row.capacity}/></small></strong></div>
          <span>+<GameNumber value={row.perRound}/> / 5 秒</span>
          <div className="root-economy-meter" role="meter" aria-label="主阵灵气" aria-valuenow={player.spiritQi} aria-valuemax={row.capacity}><i style={{width:`${fill}%`}}/></div>
        </div>
        <p className="root-economy-pool-note">{row.level < QI_V2.array.poolUnlock ? '阵满后灵气散去 · 88级开启灵池' : <>溢出进入灵池 <button onClick={event=>toggleDetails('pool',event)}>{BigInt(qi.pool).toLocaleString('zh-CN')} · 兑换</button></>}</p>
        {!!income?.produced && <p className="root-economy-pool-note">
          本次入主阵 {formatGameNumber(income.base)}
          {!!income.reserve && ` · 入灵池 ${formatGameNumber(income.reserve)}`}
          {!!income.lost && ` · 散失 ${formatGameNumber(income.lost)}`}
        </p>}
        <div className="root-economy-actions">
          <SealButton ref={arrayButton} variant="jade" onClick={event=>toggleDetails('array',event)}>{array.next?'查看升阵':'法阵详情'}</SealButton>
          <small>{array.reason ? arrayReason[array.reason] : `升至 ${array.next?.level} 级 · 培养额度 +${allowance.nextIncrease}`}</small>
        </div>
      </section>
    </div>
    {(feedback || notice || sync.qiActionNotice) && <div className="root-economy-feedback" role="status">
      {sync.qiActionPending ? sync.message : feedback || sync.qiActionNotice || notice}
      {(sync.qiActionPending || sync.spiritPending) && !sync.busy && <button onClick={()=>void syncClient.syncNow()}>核对同步</button>}
    </div>}
    {details==='array' && <ScrollModal open title="聚灵阵升阶" onClose={()=>toggleDetails(null)}>
      <div className="root-economy-modal">
        {qi.frozen !== '0' && <p>历史兑换凭据 <strong>{BigInt(qi.frozen).toLocaleString('zh-CN')}</strong> · 阵至 88 级转入灵池。</p>}
        <p>{array.level} 级{array.next ? ` → ${array.next.level} 级` : ' · 已满级'}</p>
        {array.next && <p>主阵 <GameNumber value={row.capacity}/> → <GameNumber value={array.next.poolCapacity}/> · 每 5 秒 {row.perRound} → {qiV2Array(array.next.level).perRound} · 培养 +{allowance.nextIncrease} 次</p>}
        {array.materials.map(material=>{
          const info=equipmentMaterials.find(entry=>entry.id===material.material)!;
          return <div key={info.id} className="root-economy-material">
            <div><strong>{info.label}</strong> <GameNumber value={resourceUnits(material.held)}/> / <GameNumber value={resourceUnits(material.required)}/>
              <small>{material.capacityShortage ? `仓容不足 · ${material.minimumLevel}级可容下` : material.shortage ? '库存不足' : '已备齐'}</small>
            </div><button ref={node=>{sourceButtons.current[info.facility]=node;}} onClick={()=>onSource(info.facility)}>前往{{forest:"林场",mine:"矿场",garden:"药园"}[info.facility]}</button>
          </div>;
        })}
        <SealButton variant="jade" disabled={blocked||!array.affordable} onClick={()=>{toggleDetails(null);onAction({kind:'upgradeArray'});}}>确认升阵</SealButton>
        {array.reason && <p>{arrayReason[array.reason]}</p>}
      </div>
    </ScrollModal>}
    {details==='resonance' && <ScrollModal open title="五行共鸣" onClose={()=>toggleDetails(null)}>
      <ResonancePanel player={player} requested={resonanceTarget} onTarget={setResonanceTarget}
        onCultivate={id=>{onSelect(id);toggleDetails(null);}}/>
    </ScrollModal>}
    {details==='pool' && <ScrollModal open title="灵池兑换" onClose={()=>{setExchange(undefined);toggleDetails(null);}}>
      <div className="root-economy-modal">
        <p>灵池余额 <strong>{BigInt(qi.pool).toLocaleString('zh-CN')}</strong>，只用于兑换。</p>
        {qi.migration.transferredHistorical !== '0' &&
          <p>由历史兑换凭据转入 {BigInt(qi.migration.transferredHistorical).toLocaleString('zh-CN')}</p>}
        {(Object.keys(QI_V2.exchange) as PoolExchangeItem[]).map(itemId=>{
          const item=getQiPoolExchangePlan(player,itemId,1);
          return <div key={itemId} className="root-economy-material">
            <div><strong>{getItemConfig(itemId)?.name}</strong><small>{formatGameNumber(item.price)} 灵气 · 今日剩 {item.remaining} 枚</small></div>
            <SealButton variant="ink" disabled={!!item.reason||blocked||localBusy} onClick={()=>setExchange(itemId)}>选择</SealButton>
          </div>;
        })}
        {plan && <SealButton variant="jade" disabled={!!plan.reason||blocked||localBusy} onClick={()=>void buy()}>消耗 {formatGameNumber(plan.cost)} 兑换 1 枚</SealButton>}
        <p role="status">{sync.qiActionPending ? sync.message : sync.qiActionNotice || notice}</p>
        {sync.qiActionPending && !sync.busy && <SealButton variant="ink" onClick={()=>void syncClient.syncNow()}>核对兑换</SealButton>}
      </div>
    </ScrollModal>}
  </div>;
}
