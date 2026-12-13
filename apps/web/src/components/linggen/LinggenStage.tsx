import { GameButton } from '../game/GameButton';
import { getSpiritGradeOfStage, getSpiritRootUpgradePlan, QI_ECONOMY, SPIRIT_ELEMENTS, type ElementId, type PlayerState } from '@xianxia/shared';
import { formatGameNumber } from '../../utils/formatNumber';
import { arrayPlan, elementName, getResonancePlan, number, pct } from './linggenModel';
import type { SpiritOutcome } from '../../services/spiritConfirmation';

export function StageText({stage,rules}: {stage:number;rules?:PlayerState['qiEconomyRulesVersion']}) {
  const grade=getSpiritGradeOfStage(stage,rules);
  return grade?<>{grade.name}第 <b>{rules ? stage-grade.stageFrom+1 : stage}</b> 阶</>:'未觉醒';
}

export function ElementIcon({id}: {id: ElementId}) {
  return <img src={`/assets/ui/linggen/element_${id}.svg`} alt="" draggable={false} />;
}
export function Core({className=''}: {className?: string}) {
  return <img className={`lg-core ${className}`} src="/assets/ui/spirit_root_core.webp" alt="" draggable={false}/>;
}
export function Pool({player}: {player: PlayerState}) {
  const {current} = arrayPlan(player);
  return <div className="lg-pool" role="progressbar" aria-label="灵气储量" aria-valuemin={0}
    aria-valuenow={Math.min(player.spiritQi,current.poolCapacity)} aria-valuemax={current.poolCapacity}>
    <i style={{width:`${Math.min(1,player.spiritQi/current.poolCapacity)*100}%`}} />
  </div>;
}
export function Orbit({player,selected,onSelect,mode,threshold,count}: {
  player: PlayerState; selected:ElementId; onSelect:(id:ElementId)=>void;
  mode:'overview'|'resonance'; threshold:number; count:number;
}) {
  return <div className={`lg-orbit lg-orbit-${mode}`} role="group" aria-label="五行灵根选择">
    <div className="lg-orbit-decoration" aria-hidden="true"><Core /></div>
    {SPIRIT_ELEMENTS.map(({id,name,bonusDesc})=>{
      const stage=player.spiritRoots.stages[id];
      const rootDescription = player.qiEconomyRulesVersion
        ? `${({metal:'攻击',wood:'生命',water:'闪避',fire:'命中',earth:'双抗'} as const)[id]} +${QI_ECONOMY.rootStages[stage].bonusBp / 100}%`
        : bonusDesc;
      const reached=stage>=threshold;
      const plan=getSpiritRootUpgradePlan(player,id);
      const affinity=player.spiritRoots.affinity.includes(id);
      return <GameButton skin="custom" type="button" key={id} className="lg-node" data-element={id} aria-pressed={selected===id}
        aria-label={name} onClick={()=>onSelect(id)}>
        <span className="lg-element-mark" data-lg-anchor={`node-${id}`}><ElementIcon id={id}/>{reached && <i>✓</i>}</span>
        <span className="lg-node-copy"><strong>{name}</strong><small><StageText stage={stage} rules={player.qiEconomyRulesVersion}/></small>
          <small className={mode==='overview'?'lg-node-bonus':undefined}>{mode==='resonance' ? reached ? '已达门槛' : '尚未达标' : rootDescription}</small>
          {mode==='overview' && player.spiritRoots.fateRemark && <small className="lg-node-cost">{plan.atMaxStage?'圆满':`${plan.qiCost} 灵气`}</small>}
          {affinity && <small className="lg-affinity-text">先天亲和</small>}
        </span>
      </GameButton>;
    })}
    {mode==='resonance' && <p className="lg-orbit-count"><strong>{count} / {SPIRIT_ELEMENTS.length}</strong><span>已达标灵根</span></p>}
    {mode==='overview' && <span className="lg-origin-word" aria-hidden="true">本　源</span>}
  </div>;
}

export function OverviewSummaries({player,onArray,onResonance}: {player:PlayerState;onArray:()=>void;onResonance:()=>void}) {
  const array=arrayPlan(player);
  const resonance=getResonancePlan(player);
  return <div className="lg-summaries">
    <section className="lg-array-summary">
      <img src="/assets/ui/spirit_gathering_array.webp" alt="" />
      <div><h3>聚灵法阵 · 第 <b>{player.spiritArrayLevel}</b> 重</h3>
        <p>每 5 秒等值 +{number.format(array.rate*5)} 灵气</p>
        <Pool player={player}/>
        {array.array ? <>
          <small>基础 {number.format(player.spiritQi)} / {number.format(array.current.poolCapacity)}</small>
          <small>{array.reserveUnlocked
            ? `灵池 ${number.format(array.reserve)} / ${number.format(array.reserveCapacity)}`
            : `灵池第 ${QI_ECONOMY.pool.unlockLevel} 重开启`}</small>
          {array.baseFull && <small>{array.storageTitle}</small>}
        </> : <small>{array.baseFull ? '灵气充盈 · 已达储量上限'
          : `${formatGameNumber(player.spiritQi)} / ${formatGameNumber(array.current.poolCapacity)}`}</small>}
      </div>
      <GameButton skin="link" fit type="button" className="lg-link" data-lg-return="array" onClick={onArray}>查看聚灵阵 ›</GameButton>
    </section>
    <section className="lg-res-summary">
      <header><h3>{resonance.complete?'五行共鸣 · 圆满':resonance.target.name}</h3><b>{resonance.count} / {SPIRIT_ELEMENTS.length}</b></header>
      <p className="lg-mini-elements">{SPIRIT_ELEMENTS.map(({id,name})=>
        <span key={id} data-reached={!resonance.missing.some((item)=>item.id===id)} title={name}>{name[0]}</span>)}</p>
      <p>{resonance.active && (player.qiEconomyRulesVersion ? `后续培养减免 ${pct(resonance.active.bonusRate)}` : `当前生效 +${pct(resonance.active.bonusRate)}`)}
        <GameButton skin="link" fit type="button" className="lg-link" data-lg-return="resonance" onClick={onResonance}>查看共鸣详情 ›</GameButton></p>
    </section>
  </div>;
}

export function MilestoneStage({receipt,rules}: {receipt:Extract<SpiritOutcome,{kind:'upgradeRoot'}>['receipt'];rules?:PlayerState['qiEconomyRulesVersion']}) {
  return <div className="lg-milestone-art">
    <Core />
    <span className="lg-element-mark" data-element={receipt.element} data-lg-anchor="result-mark"><ElementIcon id={receipt.element}/><i>✓</i></span>
    <p><StageText stage={receipt.stageAfter} rules={rules}/> · 已培养</p>
  </div>;
}
export function ArrayStage({player}: {player:PlayerState}) {
  const array=arrayPlan(player);
  return <div className="lg-array-art">
    <img src="/assets/ui/spirit_gathering_array.webp" alt="聚灵法阵台座" />
    <div className="lg-array-storage"><h3>{array.storageTitle}</h3>
      <p><span>{array.array ? '基础灵气' : '灵气储量'}</span><strong>{number.format(player.spiritQi)} / {number.format(array.current.poolCapacity)}</strong></p>
      <Pool player={player}/>
      {array.array && (array.reserveUnlocked ? <>
        <p><span>灵池储备</span><strong>{number.format(array.reserve)} / {number.format(array.reserveCapacity)}</strong></p>
        <div className="lg-pool" role="progressbar" aria-label="灵池储备" aria-valuenow={array.reserve}
          aria-valuemin={0} aria-valuemax={array.reserveCapacity}>
          <i style={{width:`${array.reserve / array.reserveCapacity * 100}%`}} />
        </div>
      </> : <p>第 {QI_ECONOMY.pool.unlockLevel} 重开启灵池</p>)}
      {array.array && <>
        <p>{array.storageHint}</p>
        <p>累计损失 {BigInt(player.qiEconomy!.lost).toLocaleString('zh-CN')} 灵气</p>
      </>}
      <p>聚灵产能 每 5 秒等值 +{number.format(array.rate*5)} 灵气{array.factor!==1 && (array.array
        ? ` · 衰朽，健康时每 5 秒 +${number.format(array.current.qiPerSecond * 5)}`
        : ` · 衰朽有效 ${number.format(array.rate)}/秒，基础 ${array.current.qiPerSecond}/秒`)}</p>
    </div>
  </div>;
}
export const resultTitle = (outcome: Extract<SpiritOutcome,{kind:'upgradeRoot'}>) =>
  outcome.receipt.stageBefore===0 ? `${elementName(outcome.receipt.element)}觉醒` : `${elementName(outcome.receipt.element)}跨品`;
