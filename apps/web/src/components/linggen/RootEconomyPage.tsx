import {EstateEntry} from '../cave/Estate';
import { GameButton } from '../game/GameButton';
import { ActionStatus } from '../game/ActionStatus';
import { ScrollArea } from '../phone/PhonePages';
import { ActionNotice, useActionNotice } from '../game/ActionNotice';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type Ref } from 'react';
import {
  isItemForSale, getItemConfig, getQiPoolExchangePlan, getSpiritResonance, getSpiritRootUpgradePlan,
  getNaturalQiPerRound, getQiWithdrawalPlan, qiV2PoolCapacity, qiV2PoolUnlock, qiV2Array, QI_V2, SPIRIT_ELEMENTS, type CaveFacilityId, type ElementId, type PlayerState, type PoolExchangeItem,
} from '@xianxia/shared';
import { GameBackButton, ScrollModal } from '../game';
import { formatAttribute } from '../game/AttributeNumber';
import { formatGameNumber } from '../../utils/formatNumber';
import { syncClient } from '../../services/syncClient';
import { settledLocalAction, useGameStore } from '../../stores/gameStore';
import { arrayPlan, directEffects, elementName, materialCount, materialShortage, pct } from './linggenModel';
import { ElementIcon, StageText } from './LinggenStage';
import { ResonancePanel } from './LinggenPanels';
import { useEconomyRoundTiming } from './useEconomyRoundTiming';
import type { SpiritAction } from '../../services/spiritConfirmation';
import './root-economy.css';

const ROOT_STAT = {metal:'攻击',wood:'生命',water:'闪避',fire:'命中',earth:'双抗'} as const;
const FACILITY_NAME = {forest:'林场',mine:'矿场',garden:'药园'} as const;
const big = (value: string) => BigInt(value).toLocaleString('zh-CN');

function rootReason(reason: string | null, maxStage: number) {
  switch (reason) {
    case 'untested': return '先免费测灵根';
    case 'max_stage': return '已达本卷最高阶';
    case 'realm_cap': return `当前境界单根上限第 ${maxStage} 阶，破境后可继续`;
    case 'insufficient_capacity': return '请先升级聚灵阵';
    case 'insufficient_qi': return '主阵灵气尚未攒够';
    default: return '';
  }
}

/** 五秒一轮的真实倒计时：环只负责显示，到账由共享结算决定。 */
function RoundRing({ms,period}: {ms:number;period:number}) {
  const seconds = Math.max(1,Math.ceil(ms/1000));
  const progress = 1 - Math.min(period,Math.max(0,ms))/period;
  const circumference = 2*Math.PI*15;
  return <span className="re-ring" role="timer" aria-label={`下次产出还有 ${seconds} 秒`}>
    <svg viewBox="0 0 36 36" aria-hidden="true">
      <circle cx="18" cy="18" r="15" className="re-ring-track"/>
      <circle cx="18" cy="18" r="15" className="re-ring-arc" strokeDasharray={circumference}
        strokeDashoffset={circumference*(1-progress)}/>
    </svg>
    <b aria-hidden="true">{seconds}</b>
  </span>;
}

/** 主阵每次到账时浮出一次增量，便于看清“正在攒”。 */
function useArrival(value: number) {
  const last = useRef(value);
  const [arrival,setArrival] = useState<{id:number;amount:number}|null>(null);
  useEffect(()=>{
    if (value > last.current) setArrival(prev=>({id:(prev?.id ?? 0)+1,amount:value-last.current}));
    last.current = value;
  },[value]);
  return arrival;
}

/** 每次结算有产出时浮出一次到账明细，不占版面。 */
function useIncomeFloat<T extends {produced?:number}>(income: T | undefined) {
  const [float,setFloat] = useState<{id:number;income:T}|null>(null);
  useEffect(()=>{
    if (income?.produced) setFloat(prev=>({id:(prev?.id ?? 0)+1,income}));
  },[income]);
  return float;
}

export function RootEconomyPage({player,selected,onSelect,focusArray,sourceFocus,backRef,onBack,onSource,onAction,blocked,feedback}:{
  player:PlayerState; selected:ElementId; onSelect:(id:ElementId)=>void; focusArray:boolean;
  sourceFocus?:CaveFacilityId; backRef:Ref<HTMLButtonElement>; onBack:()=>void; onSource:(id:CaveFacilityId)=>void;
  onAction:(action:SpiritAction)=>void; blocked:boolean; feedback:string;
}) {
  const [details,setDetails]=useState<'resonance'|'pool'|null>(null);
  const [resonanceTarget,setResonanceTarget]=useState<string>();
  const [,setNotice]=useActionNotice('');
  const [localBusy,setLocalBusy]=useState(false);
  const [exchange,setExchange]=useState<PoolExchangeItem>();
  const sync = useSyncExternalStore(syncClient.subscribe,syncClient.getSnapshot);
  const upgradeButton = useRef<HTMLButtonElement>(null);
  const sourceButtons = useRef<Partial<Record<CaveFacilityId,HTMLButtonElement|null>>>({});
  const returnFocus = useRef<HTMLElement|null>(null);
  const [initialFocus] = useState<CaveFacilityId | 'array' | null>(()=>sourceFocus ?? (focusArray ? 'array' : null));
  useLayoutEffect(()=>{
    if (!initialFocus) return;
    const target = initialFocus==='array' ? upgradeButton.current : sourceButtons.current[initialFocus];
    queueMicrotask(()=>target?.focus({preventScroll:true}));
  },[initialFocus]);
  const openDetails = (next:'resonance'|'pool', event:React.MouseEvent<HTMLButtonElement>) => {
    returnFocus.current = event.currentTarget;
    setDetails(next);
  };
  const closeDetails = () => {
    setDetails(null);
    setExchange(undefined);
    queueMicrotask(()=>returnFocus.current?.focus());
  };

  const timing = useEconomyRoundTiming();
  const qi = player.qiV2!;
  const income = useGameStore(s=>s.lastSummary?.qiIncome);
  const root = getSpiritRootUpgradePlan(player,selected);
  const resonance = getSpiritResonance(player);
  const array = arrayPlan(player);
  const row = qiV2Array(array.level);
  const nextRow = array.next ? qiV2Array(array.next.level) : null;
  const arrival = useArrival(player.spiritQi);
  const incomeFloat = useIncomeFloat(income);
  const fill = Math.min(100,player.spiritQi/array.current.poolCapacity*100);
  const full = player.spiritQi >= array.current.poolCapacity;
  const poolUnlock=qiV2PoolUnlock(player);
  const poolOpen = row.level >= poolUnlock;
  const poolCapacity=qiV2PoolCapacity(player);
  const withdrawal=getQiWithdrawalPlan(player,'pool','qi');
  const escrowWithdrawal=getQiWithdrawalPlan(player,'escrow','qi');
  const withdraw=async(from:'pool'|'escrow')=>{
    const plan=getQiWithdrawalPlan(player,from,'qi');
    if(blocked || localBusy || !plan.maximum) return;
    setLocalBusy(true);
    try {const result=await settledLocalAction(useGameStore.getState().withdrawQi(from,'qi',plan.maximum));setNotice(result.message);}
    finally {setLocalBusy(false);}
  };
  const tested = qi.rootTested;
  const affinity = player.spiritRoots.affinity.includes(selected);
  const effects = directEffects(selected,root.stage,root.nextStage ?? root.stage,player);
  const missing = array.materials.filter(m=>m.missing>0);
  const arrayReason = array.reason==='realm_cap' ? `当前境界阵级上限 ${array.realmCap} 级，破境后可继续升阵`
    : array.reason==='world_cap' || array.reason==='max_level' ? '法阵已至此界顶级'
    : array.reason==='insufficient_capacity' ? '材料仓容装不下所需数量，请先扩仓'
    : array.reason ? `${[...missing.map(m=>m.label),...(array.spiritStoneShortage>0?['灵石']:[])].join('、') || '布阵材料'}尚未备齐`
    : '材料已备齐，可以升阵';
  const plan = exchange ? getQiPoolExchangePlan(player,exchange,1) : null;
  const buy = async () => {
    if (!plan || plan.reason || blocked || localBusy) return;
    setLocalBusy(true);
    try {
      const result = await settledLocalAction(useGameStore.getState().economyV2Action({kind:'exchangeQiPool',itemId:plan.itemId,quantity:1}));
      setNotice(result.message);
      if (result.ok) setExchange(undefined);
    } finally { setLocalBusy(false); }
  };

  return <>
    <header className="lg-header re-header">
      <GameBackButton ref={backRef} onClick={onBack} label={focusArray && !sourceFocus ? '返回功法' : '返回大厅'}/>
      <h1>灵根 · 聚灵阵</h1>
      <p>五行同修 · 立阵引灵</p>
      <GameButton skin="custom" type="button" className="re-resonance" onClick={event=>openDetails('resonance',event)}>
        <span>五行共鸣</span><b>{resonance ? `${resonance.name} · 减免 ${pct(resonance.bonusRate)}` : '尚未激活'}</b>
      </GameButton>
    </header>

    <main className="lg-main re-main"><ScrollArea label="灵根与聚灵阵">
      <div className="re-layout">
        <section className="re-roots" aria-label="五行灵根">
          <div className="re-scene">
            <header className="re-scene-head">
              <h2>五行灵根{tested && player.spiritRoots.fateRemark && <small className="re-fate">{player.spiritRoots.fateRemark}</small>}</h2>
            </header>
            <div className="re-orbit" role="group" aria-label="选择灵根">
              <div className="re-orbit-ring" aria-hidden="true">
                <img className="re-orbit-core" src="/assets/ui/spirit_root_core.webp" alt="" draggable={false}/>
              </div>
              <span className="re-origin" aria-hidden="true">本　源</span>
              {SPIRIT_ELEMENTS.map(({id,name})=>{
                const stage = player.spiritRoots.stages[id];
                const nodePlan = getSpiritRootUpgradePlan(player,id);
                return <GameButton skin="custom" type="button" key={id} className="re-node" data-element={id} aria-pressed={selected===id}
                  onClick={()=>onSelect(id)}>
                  <span className="lg-element-mark" data-element={id}><ElementIcon id={id}/>
                    {nodePlan.upgradeable && <span className="re-node-ready" aria-hidden="true"/>}</span>
                  <span className="re-node-copy">
                    <strong>{name}</strong>
                    <small><StageText stage={stage} rules={player.qiEconomyRulesVersion}/></small>
                    {player.spiritRoots.affinity.includes(id) && <small className="re-node-affinity">先天亲和 · 永久减耗12%</small>}
                  </span>
                </GameButton>;
              })}
            </div>
          </div>

          <article className="re-card re-growth" data-element={selected} aria-label={`${elementName(selected)}培养`}>
            <header className="re-growth-head">
              <span className="lg-element-mark" data-element={selected}><ElementIcon id={selected}/></span>
              <div>
                <h3>{elementName(selected)} {affinity && <b className="re-tag">先天亲和 · 永久减耗12%</b>}</h3>
                <p>主{ROOT_STAT[selected]} · {tested ? '已测灵' : '尚未测灵'}</p>
              </div>
            </header>
            {!tested ? <div className="re-untested">
              <p>首次测灵免费且仅此一次，测定先天亲和与命格，不提升阶数。五行初始均为废品一阶。</p>
            </div> : <>
              <div className="re-stage-line">
                <div><small>当前</small><strong><StageText stage={root.stage} rules={player.qiEconomyRulesVersion}/></strong></div>
                {root.nextStage!==null && <><span aria-hidden="true">→</span>
                  <div><small>培养后</small><strong><StageText stage={root.nextStage} rules={player.qiEconomyRulesVersion}/></strong></div></>}
              </div>
              <ul className="re-effects" aria-label="属性变化">
                {effects.map(effect=>{
                  const unit = '%';
                  return <li key={effect.id}><span>{effect.name}</span>
                    <span className="re-effect-values">+{(root.bonusBp ?? 0)/100}{unit}
                      {root.nextStage!==null && <> <i aria-hidden="true">→</i> <strong>+{(root.nextBonusBp ?? root.bonusBp ?? 0)/100}{unit}</strong></>}</span></li>;
                })}
              </ul>
              <p className="re-bonus">灵根增幅 +{(root.bonusBp ?? 0)/100}%{root.nextBonusBp!==undefined && root.nextStage!==null && <> → <b>+{root.nextBonusBp/100}%</b></>}</p>
            </>}
            <footer className="re-growth-foot">
              {tested && !root.atMaxStage && <p className="re-cost">
                <span>本次消耗</span><strong>{formatGameNumber(root.qiCost)}</strong><small>主阵灵气</small>
                {!!root.relicDiscount && <em>仙鉴再减 {root.relicDiscount}%</em>}
                {root.discountApplied && <em>已减 {pct(root.discountRate)} · 原 {formatGameNumber(root.baseCost)}</em>}
              </p>}
              {!tested
                ? <GameButton skin="primary" fit type="button" className="lg-primary" disabled={blocked} onClick={()=>onAction({kind:'testRoots'})}>免费测灵根</GameButton>
                : <GameButton skin="primary" fit type="button" className="lg-primary" disabled={blocked||!root.upgradeable}
                    onClick={()=>onAction({kind:'upgradeRoot',element:selected})}>
                    {root.atMaxStage ? '已满阶' : `培养 · ${formatGameNumber(root.qiCost)} 灵气`}</GameButton>}
              <p className="re-hint" data-blocked={!!root.insufficientReason && tested}>
                {!tested ? '测灵后即可用主阵灵气培养任意一根'
                  : root.insufficientReason ? rootReason(root.insufficientReason,root.maxStage)
                  : `各系独立计价 · ${elementName(selected)} ${root.stage} → ${root.nextStage} 阶`}
              </p>
            </footer>
          </article>
        </section>

        <section className="re-card re-array" aria-label="聚灵阵">
          <header className="re-array-head">
            <h2>聚灵阵 <span>{array.level} 级</span></h2>
            <EstateEntry start="指引" label="指引"/>
            <RoundRing ms={timing.qiMs} period={5000}/>
          </header>
          <div className="re-qi">
            <img src="/assets/ui/spirit_gathering_array.webp" alt="" draggable={false}/>
            <div className="re-qi-read">
              <small>主阵灵气</small>
              {incomeFloat && <small key={incomeFloat.id} className="re-income" aria-live="polite">灵气 +{formatGameNumber(incomeFloat.income.base)}
                {!!incomeFloat.income.reserve && ` · 入灵池 ${formatGameNumber(incomeFloat.income.reserve)}`}
                {!!incomeFloat.income.lost && ` · 散失 ${formatGameNumber(incomeFloat.income.lost)}`}</small>}
              <p><strong>{formatGameNumber(player.spiritQi)}</strong><span> / {formatGameNumber(array.current.poolCapacity)}</span>
                {arrival && <em key={arrival.id} className="re-arrival" aria-hidden="true">+{formatGameNumber(arrival.amount)}</em>}</p>
              <span className="re-rate">每 5 秒 +{formatGameNumber(getNaturalQiPerRound(player))}{full && <b className="re-tag re-tag-warm">已满</b>}</span>
            </div>
            <div className="lg-pool re-meter" role="meter" aria-label="主阵灵气" aria-valuemin={0}
              aria-valuenow={player.spiritQi} aria-valuemax={array.current.poolCapacity}><i style={{width:`${fill}%`}}/></div>
          </div>
          <p className="re-pool">{poolOpen
            ? <>溢出入灵池 <b>{big(qi.pool)}{poolCapacity!==null && ` / ${formatGameNumber(poolCapacity)}`}</b><GameButton skin="link" fit type="button" className="lg-link" onClick={event=>openDetails('pool',event)}>提取 / 兑换 ›</GameButton></>
            : `阵满后灵气散去 · ${poolUnlock}级开启灵池`}</p>


          {nextRow ? <>
            <h4 className="re-sub">升至 {nextRow.level} 级后</h4>
            <dl className="re-compare" aria-label={`升至 ${nextRow.level} 级后`}>
              <div><dt>主阵上限</dt><dd>{formatGameNumber(array.current.poolCapacity)}<i aria-hidden="true">→</i><b>{formatGameNumber(array.next!.poolCapacity)}</b></dd></div>
              <div><dt>每 5 秒</dt><dd>{formatGameNumber(getNaturalQiPerRound(player))}<i aria-hidden="true">→</i><b>{formatGameNumber(getNaturalQiPerRound(player,nextRow.level))}</b></dd></div>
            </dl>
            <h4 className="re-sub">布阵材料 <small>持有 / 所需 · 点按前往洞府</small></h4>
            <div className="re-materials" role="group" aria-label="布阵材料 持有 / 所需">
              {array.materials.map(m=>{
                const state = m.capacityShortage>0 ? `仓容不足 · 需${m.minimumLevel}级` : m.missing>0 ? `还差 ${materialShortage(m.missing)}` : '已备齐';
                return <GameButton skin="custom" type="button" key={m.id} className="re-material" data-state={m.capacityShortage>0 ? 'capacity' : m.missing>0 ? 'short' : 'ready'}
                  ref={node=>{sourceButtons.current[m.facility]=node;}} onClick={()=>onSource(m.facility)}
                  aria-label={`前往${FACILITY_NAME[m.facility]} · ${m.label} ${materialCount(m.holding)} / ${materialCount(m.needed)} · ${state}`}>
                  <span className="re-material-icon" data-element={m.element}><ElementIcon id={m.element}/></span>
                  <span className="re-material-name"><span>{m.label}</span><small>{state}</small></span>
                  <span className="re-material-count"><b>{materialCount(m.holding)}</b> / {materialCount(m.needed)}</span>
                  <span className="re-material-go">{FACILITY_NAME[m.facility]} ›</span>
                </GameButton>;
              })}
              {array.spiritStoneCost>0 && <GameButton skin="custom" type="button" className="re-material" data-state={array.spiritStoneShortage>0?'short':'ready'}
                ref={node=>{sourceButtons.current.vein=node;}} onClick={()=>onSource('vein')} aria-label="前往灵脉筹备布阵灵石">
                <span className="re-material-icon" data-element="metal"><img src="/assets/icons/item_spirit_stone.png" alt=""/></span>
                <span className="re-material-name"><span>灵石</span><small>{array.spiritStoneShortage>0?`还差 ${materialShortage(array.spiritStoneShortage)}`:'已备齐'}</small></span>
                <span className="re-material-count"><b>{materialCount(player.resources.spiritStone)}</b> / {formatGameNumber(array.spiritStoneCost)}</span>
                <span className="re-material-go">灵脉 ›</span>
              </GameButton>}
            </div>
            <GameButton skin="primary" fit type="button" ref={upgradeButton} className="lg-primary re-upgrade" disabled={blocked||!array.affordable}
              onClick={()=>onAction({kind:'upgradeArray'})}>升阵至 {nextRow.level} 级</GameButton>
            <p className="re-hint" data-blocked={!!array.reason}>{arrayReason}</p>
          </> : <p className="re-hint">法阵已至顶级</p>}
          {qi.frozen !== '0' && <p className="re-frozen">历史兑换凭据 {big(qi.frozen)} · 阵至 {poolUnlock} 级转入灵池</p>}
        </section>
      </div>
    </ScrollArea></main>

    <footer className="lg-footer re-footer">
      <ActionNotice message={sync.qiActionPending ? '' : feedback || sync.qiActionNotice} announceInitial={false}/>
      {(sync.qiActionPending || sync.spiritPending) && <ActionStatus waiting={sync.busy}>
        <span>{sync.message}</span>
        {!sync.needsReauth && <span>正在自动确认…</span>}
      </ActionStatus>}
      <span>Esc {focusArray && !sourceFocus ? '返回功法' : '返回大厅'}</span>
    </footer>

    {details==='resonance' && <ScrollModal open title="五行共鸣" onClose={closeDetails}>
      <div className="re-modal">
        <ResonancePanel player={player} requested={resonanceTarget} onTarget={setResonanceTarget}
          onCultivate={id=>{onSelect(id);setDetails(null);}}/>
      </div>
    </ScrollModal>}
    {details==='pool' && <ScrollModal open title="灵池" onClose={closeDetails}>
      <div className="re-modal">
        <p>灵池余额 <strong>{big(qi.pool)}</strong>{poolCapacity!==null && <> / {formatGameNumber(poolCapacity)} · 可存八小时产量</>}</p>
        {qi.balanceVersion ? <>
          <p>主阵满后流入灵池；需手动提取后使用，不会自动挪用。</p>
          <GameButton skin="primary" fit type="button" className="lg-primary" disabled={blocked||localBusy||withdrawal.maximum===0}
            onClick={()=>void withdraw('pool')}>{withdrawal.maximum ? `提取 ${formatGameNumber(withdrawal.maximum)} 至主阵`:'主阵已满或灵池暂无可提取灵气'}</GameButton>
          {qi.poolEscrow!=='0' && <>
            <p>历史暂存 {big(qi.poolEscrow!)} · 超出新容量的既有灵气完整保留</p>
            <GameButton skin="secondary" fit type="button" className="lg-secondary" disabled={blocked||localBusy||escrowWithdrawal.maximum===0}
              onClick={()=>void withdraw('escrow')}>取回历史灵气 {formatGameNumber(escrowWithdrawal.maximum)}</GameButton>
          </>}
        </> : <p>旧规则灵池仅用于兑换。</p>}
        {qi.migration.transferredHistorical !== '0' && <p>其中由历史兑换凭据转入 {big(qi.migration.transferredHistorical)}</p>}
        {(Object.keys(QI_V2.exchange) as PoolExchangeItem[]).filter(isItemForSale).map(itemId=>{
          const item = getQiPoolExchangePlan(player,itemId,1);
          return <div key={itemId} className="re-exchange" aria-current={exchange===itemId}>
            <div><strong>{getItemConfig(itemId)?.name}</strong><small>{formatGameNumber(item.price)} 灵气 · 今日剩 {item.remaining} 枚</small></div>
            <GameButton skin="secondary" fit type="button" className="lg-secondary" disabled={!!item.reason||blocked||localBusy} onClick={()=>setExchange(itemId)}>选择</GameButton>
          </div>;
        })}
        {plan && <GameButton skin="primary" fit type="button" className="lg-primary" disabled={!!plan.reason||blocked||localBusy} onClick={()=>void buy()}>
          消耗 {formatGameNumber(plan.cost)} 兑换 1 枚</GameButton>}
      </div>
    </ScrollModal>}
  </>;
}
