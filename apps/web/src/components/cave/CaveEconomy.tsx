import { useState, type Ref } from 'react';
import {
  CAVE_FACILITIES, getCavePayroll, getCaveV2Forecast, getFacilityUpgradePlan, getServantRecruitPlan,
  resourceUnits, type CaveFacilityId, type PlayerState,
} from '@xianxia/shared';
import { GameNumber, ScrollModal, SealButton } from '../game';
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
  const last = player.qiV2?.lastPayroll;
  const summary = useGameStore(s=>s.lastSummary);
  return <div className="cave-economy-payroll">
    <div data-balance={gross>wages?'surplus':gross<wages?'deficit':'even'}>
      <span>灵粮（耗｜产，每10秒）</span>
      <strong><GameNumber value={wages}/>｜<GameNumber value={gross}/></strong>
      <b>{gross>wages?'有余':gross<wages?'入不敷出':'持平'}</b>
    </div>
    <div><span>生产倒计时</span><strong>{Math.ceil(round.caveMs/1000)} 秒</strong></div>
    <small>{!canPay ? '本轮粮饷不足，非灵田停产，下一轮自动重试' : last && !last.paid ? '粮饷已备齐，下轮恢复生产' : '本轮可生产'}
      {summary?.caveRounds ? ` · 上次结算付薪 ${summary.cavePaidRounds}/${summary.caveRounds} 轮` : ''}</small>
  </div>;
}

export function CaveEconomyFacility({player,id,pending,onJump,onNotice}:{
  player:PlayerState;id:CaveFacilityId;pending:boolean;onJump:(id:CaveFacilityId)=>void;onNotice:(text:string)=>void;
}) {
  const warehouse = getCaveV2Forecast(player,id);
  const plan = getFacilityUpgradePlan(player,id);
  const people = getServantRecruitPlan(player);
  const [target,setTarget] = useState(warehouse.workers);
  const [busy,setBusy] = useState(false);
  const held = Math.floor(resourceUnits(warehouse.held));
  const capacity = resourceUnits(warehouse.capacity);
  const apply = async ()=>{
    if (busy) return;
    setBusy(true);
    try {
      const store = useGameStore.getState();
      const before=player.caveServants;
      const result=await settledLocalAction(store.dispatchServants(before,{...before,[id]:target}));
      onNotice(result.message);
      if(result.sync) await result.sync;
    } finally {setBusy(false);}
  };
  const historical = player.qiV2?.warehouseEscrow[warehouse.key] ?? 0;
  const canRestore = Math.min(historical,warehouse.capacity-warehouse.held);
  return <section className="cave-panel cave-economy-facility" aria-label={facilityName(id)}>
    <div><h2>{facilityName(id)} <small>{plan.level} 级</small></h2><p>{caveEtaText(warehouse.eta)}</p></div>
    <dl className="cave-economy-facts">
      <div><dt>{CAVE_RESOURCE_NAMES[warehouse.key]}仓</dt><dd><GameNumber value={held}/> / <GameNumber value={capacity}/></dd></div>
      <div><dt>每轮毛产</dt><dd><GameNumber value={warehouse.output}/></dd></div>
      <div><dt>每轮应付粮饷</dt><dd><GameNumber value={warehouse.wages}/></dd></div>
    </dl>
    <div className="cave-economy-control">
      <ServantStepper name={facilityName(id)} value={target} max={people.owned}
        limit={people.idle+warehouse.workers} onChange={setTarget}/>
      <SealButton variant="jade" disabled={pending||busy||target===warehouse.workers} onClick={()=>void apply()}>确认派遣</SealButton>
    </div>
    <div className="cave-economy-upgrade">
      {plan.upgrade ? <>
        <div><strong>扩建至 {plan.upgrade.level} 级</strong><p>灵木 <GameNumber value={Math.floor(resourceUnits(player.resources.wood))}/> / <GameNumber value={plan.upgrade.cost.wood ?? 0}/></p></div>
        <SealButton disabled={!plan.affordable||pending} onClick={async()=>onNotice(await useGameStore.getState().upgradeFacility(id))}>扩建仓储</SealButton>
        {(!plan.affordable) && <p>{plan.capacityBlocked ? `林场仓容不足 · ${plan.materials[0]?.minimumLevel || '更高'}级可容下` : '灵木不足'}
          {id!=='forest' && <button type="button" className="cave-jump" onClick={()=>onJump('forest')}>前往林场</button>}</p>}
      </> : <p>已达本卷建筑上限</p>}
    </div>
    {historical>0 && <div className="cave-economy-escrow">
      <p>历史暂存 <GameNumber value={Math.floor(resourceUnits(historical))}/> <small title={`${historical} 微单位`}>含旧账余数</small></p>
      <SealButton variant="ink" disabled={!canRestore||pending} onClick={async()=>{
        const result=await settledLocalAction(useGameStore.getState().withdrawQi('escrow',warehouse.key,canRestore));
        onNotice(result.message);
      }}>按空余仓位取回</SealButton>
    </div>}
  </section>;
}

export function CaveRecruit({player,buttonRef,pending,onNotice}:{
  player:PlayerState;buttonRef?:Ref<HTMLButtonElement>;pending:boolean;onNotice:(text:string)=>void;
}) {
  const [open,setOpen] = useState(false);
  const [busy,setBusy] = useState(false);
  const plan = getServantRecruitPlan(player);
  const recruit = async ()=>{
    if(plan.reason||busy||pending) return;
    setBusy(true);
    try {
      const result=await settledLocalAction(useGameStore.getState().economyV2Action({kind:'recruitServant'}));
      onNotice(result.message);
      if(result.ok) setOpen(false);
    } finally {setBusy(false);}
  };
  return <>
    <SealButton ref={buttonRef} variant="ink" onClick={()=>setOpen(true)}>招募灵仆</SealButton>
    {open && <ScrollModal open title="招募灵仆" onClose={()=>setOpen(false)}>
      <div className="cave-economy-recruit">
        <p>当前 {plan.owned} 人 · {plan.assigned} 人驻守 · {plan.idle} 人待命</p>
        <p>下一名消耗 <GameNumber value={plan.cost}/> 灵粮</p>
        <p>灵粮 <GameNumber value={plan.available}/> / <GameNumber value={plan.capacity}/></p>
        {plan.reason && <p>{plan.reason==='insufficient_capacity'?'粮仓上限不足，请扩建灵田'
          :plan.reason==='insufficient_food'?'灵粮不足':'暂不可继续招募'}</p>}
        <SealButton variant="jade" disabled={!!plan.reason||busy||pending} onClick={()=>void recruit()}>确认招募 1 人</SealButton>
      </div>
    </ScrollModal>}
  </>;
}
