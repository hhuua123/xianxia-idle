import {
  getFacilityConfig, getSpiritRootUpgradePlan, RESONANCE_THRESHOLDS, SPIRIT_ELEMENTS,
  type CaveFacilityId, type ElementId, type PlayerState,
} from '@xianxia/shared';
import type { SpiritOutcome } from '../../services/spiritConfirmation';
import { formatGameNumber } from '../../utils/formatNumber';
import { ElementIcon, StageText } from './LinggenStage';
import { arrayPlan, directEffects, elementName, getResonancePlan, materialCount, number, pct, stageName } from './linggenModel';

type RootResult = Extract<SpiritOutcome,{kind:'upgradeRoot'}>;

function Effects({element,before,after,result=false}: {element:ElementId;before:number;after:number;result?:boolean}) {
  return <section className="lg-effects" aria-label="本系直接贡献">
    <h3>本系直接贡献</h3>
    {directEffects(element,before,after).map((row)=>
      <div className="lg-effect" key={row.id}>
        <span>{row.name}</span><span>{number.format(row.before)}{row.percent?'%':''}</span>
        <span aria-hidden="true">→</span><strong>{number.format(row.after)}{row.percent?'%':''}</strong>
        <small>{row.delta>0?'+':''}{number.format(row.delta)}{row.percent?' 个百分点':''}</small>
      </div>)}
    <p>{result?'人物最终属性还受五行共鸣、寿元等状态影响。':'此处仅列所选灵根的直接贡献。'}</p>
  </section>;
}

export function GrowthPanel({player,element,busy,onTest,onGrow,onRecover,online}: {
  player:PlayerState; element:ElementId; busy:boolean; onTest:()=>void; onGrow:()=>void; onRecover:()=>void; online:boolean;
}) {
  const p=getSpiritRootUpgradePlan(player,element);
  const tested=!!player.spiritRoots.fateRemark;
  const canTest=!tested && player.realm.realmId==='mortal' && SPIRIT_ELEMENTS.every(({id})=>player.spiritRoots.stages[id]===0);
  const affinity=player.spiritRoots.affinity.includes(element);
  return <>
    <header className="lg-growth-head">
      <span>当前选中</span><h2>{elementName(element)}</h2>
      <span className="lg-element-mark" data-element={element}><ElementIcon id={element}/></span>
      {tested && <p>{affinity && <b className="lg-badge">先天亲和</b>} {player.spiritRoots.fateRemark}</p>}
    </header>
    {!tested ? <div className="lg-untested">
      <h3>{canTest?'尚未测灵根':'存档状态异常'}</h3>
      <p>{canTest?'免费测定一次先天亲和与命格。测定不消耗资源，也不提升灵根阶数。':'当前角色无法完成初次测定。请先核对存档或重新读取云籍；当前不能付费培养。'}</p>
      {canTest?<button type="button" className="lg-primary" disabled={busy} onClick={onTest}>免费测灵根</button>
        :online?<button type="button" className="lg-secondary" onClick={onRecover}>重新读取云籍</button>:null}
    </div> : <>
      <div className="lg-stage-line"><div><small>当前</small><strong><StageText stage={p.stage}/></strong></div>{p.nextStage!==null && <>
        <span aria-hidden="true">→</span><div><small>培养后</small><strong><StageText stage={p.nextStage}/></strong></div></>}</div>
      <Effects element={element} before={p.stage} after={p.nextStage??p.stage}/>
      <div className="lg-growth-cost">
        {p.atMaxStage ? <p>已达中品圆满。</p> :
        <><p>本次消耗 <strong>{number.format(p.qiCost)} <small>灵气</small></strong></p>
          <small>{p.discountApplied?`已计入${p.discountGradeName}亲和减免 ${pct(p.discountRate)}，原需 ${p.baseCost}`:
            affinity?`亲和仅在${p.discountGradeName}阶段减免，本次按原价`:'按本阶基础费用结算'}</small>
        </>}
      </div>
      {!p.atMaxStage && <button type="button" data-lg-anchor="primary" className="lg-primary lg-growth-button" disabled={busy||!p.upgradeable} onClick={onGrow}>
        {p.stage===0?'觉醒':'培养'}{elementName(element)} · {number.format(p.qiCost)} 灵气
      </button>}
      {!p.atMaxStage && <p className="lg-balance">{p.insufficientReason==='insufficient_qi' ?
        `灵气不足，还需 ${number.format(p.qiCost-player.spiritQi)}` :
        `预计剩余 ${number.format(player.spiritQi-p.qiCost)} 灵气`}</p>}
      <p className="lg-panel-foot">各系可分别培养。先天亲和与五行共鸣分别结算。</p>
    </>}
  </>;
}

export function MilestonePanel({result,onBack,onInsight,player}: {result:RootResult; onBack:()=>void; onInsight:()=>void; player:PlayerState}) {
  const r=result.receipt;
  return <>
    <header className="lg-detail-head"><h2>✓ {r.stageBefore===0?'觉醒完成':'跨品完成'}</h2>
      <p>{elementName(r.element)}由{stageName(r.stageBefore)}晋入{stageName(r.stageAfter)}</p></header>
    <Effects element={r.element} before={r.stageBefore} after={r.stageAfter} result />
    <section className="lg-settlement"><h3>修炼结算</h3><p>消耗灵气 <strong>−{number.format(r.qiCost)}</strong></p>
      <p>结算时灵气 <strong>{number.format(result.balance)}</strong></p>
      {r.discountApplied && <small>先天亲和减免已计入本次消耗。</small>}
    </section>
    <div className="lg-milestone-note">
      {result.resonanceChanged && r.resonanceAfter
        ? `新激活${r.resonanceAfter.name} · 11 项战斗属性 +${pct(r.resonanceAfter.bonusRate)}`
        : `共鸣进度 ${getResonancePlan(player).count} / ${SPIRIT_ELEMENTS.length} · 本次未改变已生效共鸣`}
    </div>
    <button type="button" data-lg-anchor="primary" className="lg-primary lg-milestone-button" onClick={onBack}>返回培养</button>
    <button type="button" className="lg-link lg-center" onClick={onInsight}>查看内视 ›</button>
  </>;
}

export function ArrayPanel({player,busy,onUpgrade,onSource}: {
  player:PlayerState;busy:boolean;onUpgrade:()=>void;onSource:(id:CaveFacilityId)=>void;
}) {
  const a=arrayPlan(player);
  const source=a.missing[0];
  return <>
    <header className="lg-detail-head"><h2>{a.next?<>升至第 <b>{a.next.level}</b> 重</>:'聚灵法阵 · 圆满'}</h2>
      <p>{a.next?'扩充灵池，增强引灵之力。升级不补满灵气。':'当前法阵已达最高配置档。'}</p></header>
    {a.next && <>
      <div className="lg-array-table">
        <p><span>当前</span><span>升级后</span></p>
        <div><span>每 5 秒等值灵气</span><strong>{number.format(a.rate*5)}</strong><span>→</span><strong>{number.format(a.next.qiPerSecond*a.factor*5)} 灵气</strong></div>
        <div><span>灵池容量</span><strong>{formatGameNumber(a.current.poolCapacity)}</strong><span>→</span><strong>{formatGameNumber(a.next.poolCapacity)}</strong></div>
        {a.factor!==1 && <small>衰朽时显示有效产能。基础 {a.current.qiPerSecond} → {a.next.qiPerSecond} / 秒。</small>}
      </div>
      <section className="lg-materials"><h3>布阵材料 <small>持有 / 所需</small></h3>
        <div className="lg-material-grid">{a.materials.map((m)=><article key={m.id} data-missing={m.missing>0}>
          <header><ElementIcon id={m.element}/><span>{m.label}</span></header>
          <p title={`${m.holding} / ${m.needed} 微单位`}>{materialCount(m.holding)} / {materialCount(m.needed)}</p>
          {m.missing>0 ? <><p className="lg-shortage" title={`缺少 ${m.missing} 微单位`}>还差 {materialCount(m.missing)} 份</p>
            <button type="button" className="lg-link" onClick={()=>onSource(m.facility)}>前往{getFacilityConfig(m.facility).name} ›</button>
          </>:<p>已备齐</p>}
        </article>)}</div>
      </section>
      <div className="lg-array-actions">
        <p>{source?`${a.missing.map((m)=>m.label).join('、')}不足，布阵材料尚未备齐。`:'材料已备齐。'}</p>
        <button type="button" data-lg-anchor="primary" className="lg-primary" disabled={busy||!!source} onClick={onUpgrade}>升级聚灵阵</button>
        {source && <button type="button" data-lg-anchor="source" className="lg-secondary" onClick={()=>onSource(source.facility)}>前往洞府 · {getFacilityConfig(source.facility).name}</button>}
        <small>材料来自洞府。产能按整秒结算。</small>
      </div>
    </>}
  </>;
}

export function ResonancePanel({player,requested,onTarget,onCultivate}: {
  player:PlayerState;requested?:string;onTarget:(id:string)=>void;onCultivate:(id:ElementId)=>void;
}) {
  const r=getResonancePlan(player,requested);
  const first=r.missing[0];
  return <>
    <header className="lg-detail-head"><h2>{r.target.name}</h2><p>五行各达 {r.target.minStage} 阶 · 目标进度 {r.count} / {SPIRIT_ELEMENTS.length}</p></header>
    <section className="lg-res-effect">
      <h3>同气连枝</h3>
      <p>目标效果：11 项战斗属性 +{pct(r.target.bonusRate)}。</p>
      <p>{r.active?`当前生效：${r.active.name} +${pct(r.active.bonusRate)}${r.complete?' · 圆满':''}`:'当前尚未激活共鸣。'} 取最高档，自动生效。</p>
      <div role="group" aria-label="共鸣目标">
        {RESONANCE_THRESHOLDS.map(({id,name})=><button key={id} type="button" className="lg-link" aria-pressed={r.target.id===id} onClick={()=>onTarget(id)}>{name}</button>)}
      </div>
    </section>
    <section className="lg-missing" data-count={r.missing.length}>
      <h3>{first?'尚待圆满':'此档已达标'} <small>{first?`还差 ${r.missing.length} 系`:''}</small></h3>
      {first && <div className="lg-missing-grid">{r.missing.map(({id,name})=>{
        const p=getSpiritRootUpgradePlan(player,id);
        return <article key={id}><header><span className="lg-element-mark" data-element={id}><ElementIcon id={id}/></span><div><h4>{name}</h4><p><StageText stage={p.stage}/></p></div></header>
          <p>目标第 {r.target.minStage} 阶</p><small>下一阶需 {number.format(p.qiCost)} 灵气</small>
          <button type="button" className="lg-link" onClick={()=>onCultivate(id)}>培养{name} ›</button>
        </article>;
      })}</div>}
      {first && <button type="button" data-lg-anchor="primary" className="lg-primary" onClick={()=>onCultivate(first.id)}>前往{first.name}</button>}
      {!first && <p>五系均已达要求。实际加成以当前最高达标档为准。</p>}
      <p className="lg-panel-foot">培养费用按下一阶计算。共鸣随五行成长自动更新。</p>
    </section>
  </>;
}
