import {InfoPopover} from '../game/InfoPopover';
import { GameButton } from '../game/GameButton';
import { useEffect, useRef, useState, type Ref } from 'react';
import {
  QI_V2, CAVE_FACILITIES, getCavePayroll, getCaveV2Forecast, getCaveV2Upgrade, getServantRecruitPlan,
  resourceUnits, type CaveFacilityId, type PlayerState,
} from '@xianxia/shared';
import { GameNumber, JadeProgressBar, ScrollModal, SealButton } from '../game';
import { CAVE_RESOURCE_NAMES, ServantStepper } from './CaveDispatchModal';
import { useEconomyRoundTiming } from '../linggen/useEconomyRoundTiming';
import { settledLocalAction, useGameStore } from '../../stores/gameStore';
import './cave-economy.css';

const facilityName = (id: CaveFacilityId) => CAVE_FACILITIES.find(entry=>entry.id===id)!.name;

export function caveEtaText(eta: ReturnType<typeof getCaveV2Forecast>['eta']) {
  if (eta.status === 'waiting') {
    const time = BigInt(eta.milliseconds);
    const minutes = (time + 59999n) / 60000n;
    if (time < 60000n) return '不足1分后满仓';
    if (minutes < 60n) return `约${minutes}分后满仓`;
    return `约${(minutes / 60n).toLocaleString("zh-CN")}小时${minutes % 60n ? `${minutes % 60n}分` : ''}后满仓`;
  }
  return {full:'已满仓',unstaffed:'未派驻',payroll_over_capacity:'应付粮饷超过粮仓上限',
    no_growth:'当前粮账无法填满粮仓',no_food:'存粮不足且灵田无产出'}[eta.status];
}

export function CaveEconomyPayroll({player}: {player:PlayerState}) {
  const {gross,wages,canPay} = getCavePayroll(player);
  const round = useEconomyRoundTiming();
  return <div className="cave-economy-payroll" data-payable={canPay}>
    <div data-balance={gross>wages?'surplus':gross<wages?'deficit':'even'} title="每轮消耗｜每轮产出">
      <span>灵粮消耗：</span>
      <strong><GameNumber value={wages}/>｜<GameNumber value={gross}/></strong>
    </div>
    <JadeProgressBar className="cave-payroll-countdown"
      ratio={round.caveMs / QI_V2.cave.roundMs}
      valueTitle={canPay ? '洞府生产倒计时' : '灵粮不足，非灵田暂停生产'}
      trackText={`00:${String(Math.ceil(round.caveMs/1000)).padStart(2,'0')}`}/>
  </div>;
}

export function CaveEconomyFacility({player,id,pending,onJump,onNotice}:{
  player:PlayerState;id:CaveFacilityId;pending:boolean;onJump:(id:CaveFacilityId)=>void;onNotice:(text:string)=>void;
}) {
  const warehouse = getCaveV2Forecast(player,id);
  const plan = getCaveV2Upgrade(player,id);
  const people = getServantRecruitPlan(player);
  const [busy,setBusy] = useState(false);
  const held = Math.floor(resourceUnits(warehouse.held));
  const capacity = resourceUnits(warehouse.capacity);
  const apply = async (target:number)=>{
    if (busy || pending || target===warehouse.workers) return;
    setBusy(true);
    try {
      const store = useGameStore.getState();
      const before=player.caveServants;
      const result=await settledLocalAction(store.dispatchServants(before,{...before,[id]:target}));
      if(!result.ok) onNotice(result.message);
    } finally {setBusy(false);}
  };
  const historical = player.qiV2?.warehouseEscrow[warehouse.key] ?? 0;
  const canRestore = Math.max(0,Math.min(historical,warehouse.capacity-warehouse.held));
  return <section className="cave-panel cave-economy-facility" aria-label={facilityName(id)}>
    <div><h2>{facilityName(id)} <small>{plan.level} 级</small></h2><p>{caveEtaText(warehouse.eta)}</p></div>
    <dl className="cave-economy-facts">
      <div><dt>{CAVE_RESOURCE_NAMES[warehouse.key]}仓</dt><dd><GameNumber value={held}/> / <GameNumber value={capacity}/></dd></div>
      <div><dt>每轮毛产<InfoPopover label={facilityName(id)+'每轮毛产详情'}>
          <strong>{facilityName(id)} · 每轮 {QI_V2.cave.roundMs/1000} 秒</strong>
          <p>基础产量 {warehouse.perWorker} × {warehouse.workers} 人 = {+warehouse.base.toFixed(4)}</p>
          <p>系统加成 +{warehouse.systemPct}% · 法宝加成 +{warehouse.artifactPct}%{!!warehouse.collectionPct&&<> · 仙鉴 +{warehouse.collectionPct}%</>}</p>
          <p>毛产 {warehouse.output} · 预计入仓 {+warehouse.received.toFixed(4)} {CAVE_RESOURCE_NAMES[warehouse.key]}</p>
          <p>本处应付 {warehouse.wages} 灵粮 · 全府应付 {getCavePayroll(player).wages}</p>
          {warehouse.overflow>0&&<p>满仓溢出 {+warehouse.overflow.toFixed(4)}</p>}
          <p>{!warehouse.paid?'粮饷不足，本轮只收灵田，不发粮饷':id==='farm'?'扣全府粮饷后净变化 '+ +warehouse.net.toFixed(4):'粮饷从灵粮仓扣除，满仓溢出不计入库'}</p>
        </InfoPopover></dt><dd>{id==='vein'?+warehouse.output.toFixed(4):<GameNumber value={warehouse.output}/>}</dd></div>
      <div><dt>每轮应付粮饷</dt><dd><GameNumber value={warehouse.wages}/></dd></div>
    </dl>
    <div className="cave-economy-control">
      <span>驻守灵仆</span>
      <ServantStepper name={facilityName(id)} value={warehouse.workers} max={warehouse.staffCap}
        limit={Math.min(warehouse.staffCap,people.idle+warehouse.workers)}
        onChange={(next)=>void apply(next)}/>
      <small className="cave-staff-availability">待命 {people.idle} 人 · 其他设施 {people.assigned-warehouse.workers} 人</small>
    </div>
    <div className="cave-economy-upgrade">
      {plan.upgrade ? <>
        <div className="cave-warehouse-growth"><strong>扩建至 {plan.upgrade.level} 级</strong><p>灵木 <GameNumber value={Math.floor(resourceUnits(player.resources.wood))}/> / <GameNumber value={plan.upgrade.cost.wood ?? 0}/> · 驻守上限 +{plan.nextStaffCap-plan.staffCap}</p>
        <p>仓容 <GameNumber value={plan.capacity}/> → <GameNumber value={plan.nextCapacity!}/>{plan.doublesCapacity && <strong> · 仓容翻倍</strong>}</p>
        {plan.nextStage && !plan.doublesCapacity && <p>{plan.nextStage.level} 级仓容翻倍至 <GameNumber value={plan.nextStage.capacity}/></p>}
        </div>
        <SealButton disabled={!plan.affordable||pending} onClick={async()=>onNotice(await useGameStore.getState().upgradeFacility(id))}>扩建仓储</SealButton>
        {(!plan.affordable) && <p>{plan.capacityBlocked ? `林场仓容不足 · ${plan.materials[0]?.minimumLevel || '更高'}级可容下` : '灵木不足'}
          {id!=='forest' && <GameButton skin="link" fit type="button" className="cave-jump" onClick={()=>onJump('forest')}>前往林场</GameButton>}</p>}
      </> : <p>已达本卷建筑上限</p>}
    </div>
    {historical>0 && <div className="cave-economy-escrow">
      <p>仓库暂存 <GameNumber value={Math.floor(resourceUnits(historical))}/> <small title={`${historical} 微单位`}>含满仓余量</small></p>
      <SealButton variant="ink" disabled={!canRestore||pending} onClick={async()=>{
        const result=await settledLocalAction(useGameStore.getState().withdrawQi('escrow',warehouse.key,canRestore));
        if (!result.pending) onNotice(result.message);
      }}>按空余仓位取回</SealButton>
    </div>}
  </section>;
}

export function CaveRecruit({player,buttonRef,pending,onNotice}:{
  player:PlayerState;buttonRef?:Ref<HTMLButtonElement>;pending:boolean;onNotice:(text:string)=>void;
}) {
  const [open,setOpen] = useState(false);
  const [busy,setBusy] = useState(false);
  const [quantity,setQuantity] = useState(1);
  const maximum = getServantRecruitPlan(player).maxQuantity;
  const selectedQuantity = Math.max(1,Math.min(quantity,maximum));
  const plan = getServantRecruitPlan(player,selectedQuantity);
  const recruit = async ()=>{
    if(plan.reason||busy||pending) return;
    setBusy(true);
    try {
      const result=await settledLocalAction(useGameStore.getState().economyV2Action({kind:'recruitServant',quantity:selectedQuantity}));
      if (!result.pending) onNotice(result.message);
      if(result.ok) setOpen(false);
    } finally {setBusy(false);}
  };
  return <>
    <SealButton ref={buttonRef} variant="ink" onClick={()=>setOpen(true)}>招募灵仆</SealButton>
    {open && <ScrollModal open title="招募灵仆" onClose={()=>setOpen(false)}>
      <div className="cave-economy-recruit">
        <p>当前 {plan.owned} 人 · {plan.assigned} 人驻守 · {plan.idle} 人待命</p>
        <div className="cave-recruit-selector" role="group" aria-label="招募人数">
          <SealButton variant="ink" disabled={busy||pending} onClick={()=>setQuantity(1)}>重置</SealButton>
          <div className="cave-recruit-count">
            <GameButton skin="custom" type="button" aria-label="减少招募人数" disabled={busy||pending||selectedQuantity<=1} onClick={()=>setQuantity(selectedQuantity-1)}>−</GameButton>
            <output aria-label="已选人数与最大可招募人数">{maximum ? selectedQuantity : 0}<span> / {maximum}</span></output>
            <GameButton skin="custom" type="button" aria-label="增加招募人数" disabled={busy||pending||selectedQuantity>=maximum} onClick={()=>setQuantity(selectedQuantity+1)}>+</GameButton>
          </div>
          <SealButton variant="jade" disabled={busy||pending||maximum===0} onClick={()=>setQuantity(maximum)}>最大</SealButton>
        </div>
        <p>依次递增计价，合计 <GameNumber value={plan.cost}/> 灵粮</p>
        <p>灵粮 <GameNumber value={plan.available}/> / <GameNumber value={plan.capacity}/></p>
        {plan.reason && <p>{plan.reason==='insufficient_capacity'?'粮仓上限不足，请扩建灵田'
          :plan.reason==='insufficient_food'?'灵粮不足':'暂不可继续招募'}</p>}
        <SealButton variant="jade" disabled={!!plan.reason||busy||pending} onClick={()=>void recruit()}>确认招募 {maximum ? selectedQuantity : 0} 人</SealButton>
      </div>
    </ScrollModal>}
  </>;
}

/** Only actual tick receipts trigger production feedback, never purchases or transfers. */
export function CaveIncomeFloat({id}:{id:CaveFacilityId}) {
  const summary = useGameStore(s=>s.lastSummary);
  const previousSummary = useRef(summary);
  const [arrival,setArrival] = useState<{key:number;amount:number}|null>(null);
  useEffect(()=>{
    if (summary === previousSummary.current) return;
    previousSummary.current = summary;
    const resource = QI_V2.cave.facilities[id].resource;
    const gain = summary?.resourcesGainedMicro[resource as keyof PlayerState['resources']] ?? 0;
    if (gain <= 0) return;
    setArrival(previous=>({key:(previous?.key??0)+1,amount:Math.floor(resourceUnits(gain))}));
  },[summary,id]);
  return arrival && arrival.amount>0 ? <span key={arrival.key} className="cave-income-float" aria-hidden="true">+<GameNumber value={arrival.amount}/></span> : null;
}
