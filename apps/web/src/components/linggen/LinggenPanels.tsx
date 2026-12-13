import { GameButton } from '../game/GameButton';
import { formatRealmNode } from '../../lib/realmPresentation';
import {
  getFacilityConfig, getSpiritRootUpgradePlan, QI_ECONOMY, CULTIVATION_CURVE_V12, getRealmConfig, SPIRIT_ELEMENTS,
  type CaveFacilityId, type ElementId, type PlayerState,
} from '@xianxia/shared';
import type { SpiritOutcome } from '../../services/spiritConfirmation';
import { formatGameNumber } from '../../utils/formatNumber';
import { formatAttribute } from '../game/AttributeNumber';
import { ElementIcon, StageText } from './LinggenStage';
import { arrayPlan, directEffects, elementName, getResonancePlan, materialCount, materialShortage, number, pct, stageName } from './linggenModel';

type RootResult = Extract<SpiritOutcome,{kind:'upgradeRoot'}>;

const exactEffect = new Intl.NumberFormat('zh-CN',{maximumSignificantDigits:21});

export function formatEffectDelta(value: number, percent: boolean) {
  const sign = value > 0 ? '+' : value < 0 ? '−' : '';
  const unit = percent ? ' 个百分点' : '';
  const magnitude = Math.abs(value);
  return {
    compact: sign + formatAttribute(magnitude) + unit,
    exact: sign + exactEffect.format(magnitude) + unit,
  };
}

function Effects({player,element,before,after,result=false}: {player:PlayerState;element:ElementId;before:number;after:number;result?:boolean}) {
  return <section className="lg-effects" aria-label={player.qiEconomyRulesVersion ? '属性变化' : '本系直接贡献'}>
    <h3>{player.qiEconomyRulesVersion ? '属性变化' : '本系直接贡献'}</h3>
    {player.qiEconomyRulesVersion && <p>灵根相对增幅 +{QI_ECONOMY.rootStages[before].bonusBp / 100}% → +{QI_ECONOMY.rootStages[after].bonusBp / 100}%</p>}
    {directEffects(element,before,after,player).map(row => {
      const unit = row.percent ? '%' : '';
      const delta = formatEffectDelta(row.delta, !!row.percent);
      const exact = `当前 ${exactEffect.format(row.before)}${unit}，培养后 ${exactEffect.format(row.after)}${unit}，差值 ${delta.exact}`;
      return <div className="lg-effect" key={row.id}>
        <span>{row.name}</span>
        <span className="sr-only">{exact}</span>
        <span className="lg-effect-values" aria-hidden="true" title={exact}>
          <span className="lg-effect-transition">
            <span>{formatAttribute(row.before)}{unit}</span>
            <span>→</span>
            <strong>{formatAttribute(row.after)}{unit}</strong>
          </span>
          <small className="lg-effect-delta">{delta.compact}</small>
        </span>
      </div>;
    })}
    <p>{player.qiEconomyRulesVersion ? '按当前配装和状态计算。' : result?'人物最终属性还受五行共鸣、寿元等状态影响。':'此处仅列所选灵根的直接贡献。'}</p>
  </section>;
}

export function GrowthPanel({player,element,busy,onTest,onGrow,onRecover,online}: {
  player:PlayerState; element:ElementId; busy:boolean; onTest:()=>void; onGrow:()=>void; onRecover:()=>void; online:boolean;
}) {
  const p=getSpiritRootUpgradePlan(player,element);
  const tested=!!player.spiritRoots.fateRemark || (!!player.qiEconomyRulesVersion && p.insufficientReason!=='untested' &&
    (player.spiritRoots.affinity.length>0 || Object.values(player.spiritRoots.stages).some(stage=>stage>0)));
  const canTest=!tested && player.realm.realmId==='mortal' && SPIRIT_ELEMENTS.every(({id})=>player.spiritRoots.stages[id]===0);
  const affinity=player.spiritRoots.affinity.includes(element);
  return <>
    <header className="lg-growth-head">
      <span>当前选中</span><h2>{elementName(element)}</h2>
      <span className="lg-element-mark" data-element={element}><ElementIcon id={element}/></span>
      {tested && <p>{affinity && <b className="lg-badge">先天亲和 · 永久减耗12%</b>} {player.spiritRoots.fateRemark}</p>}
    </header>
    {!tested ? <div className="lg-untested">
      <h3>{canTest?'尚未测灵根':'存档状态异常'}</h3>
      <p>{canTest?'免费测定一次先天亲和与命格。测定不消耗资源，也不提升灵根阶数。':'当前角色无法完成初次测定。请先核对存档或重新读取云籍；当前不能付费培养。'}</p>
      {canTest?<GameButton skin="primary" fit type="button" className="lg-primary" disabled={busy} onClick={onTest}>免费测灵根</GameButton>
        :online?<GameButton skin="secondary" fit type="button" className="lg-secondary" onClick={onRecover}>重新读取云籍</GameButton>:null}
    </div> : <>
      <div className="lg-stage-line"><div><small>当前</small><strong><StageText stage={p.stage} rules={player.qiEconomyRulesVersion}/></strong></div>{p.nextStage!==null && <>
        <span aria-hidden="true">→</span><div><small>培养后</small><strong><StageText stage={p.nextStage} rules={player.qiEconomyRulesVersion}/></strong></div></>}</div>
      <Effects player={player} element={element} before={p.stage} after={p.nextStage??p.stage}/>
      <div className="lg-growth-cost">
        {p.atMaxStage ? <p>{player.qiEconomyRulesVersion ? '已达当前灵根上限。' : '已达中品圆满。'}</p> :
        <><p>本次消耗 <strong>{number.format(p.qiCost)} <small>灵气</small></strong></p>
          <small>{p.discountApplied?`已计入${p.discountSource==='resonance'?'五行共鸣':'先天亲和'}减免 ${pct(p.discountRate)}，原需 ${p.baseCost}`:
            affinity?`先天亲和永久减免12%，当前已至培养上限`:'按本阶基础费用结算'}</small>
        </>}
      </div>
      {!p.atMaxStage && <GameButton skin="primary" fit type="button" data-lg-anchor="primary" className="lg-primary lg-growth-button" disabled={busy||!p.upgradeable} onClick={onGrow}>
        {p.stage===0?'觉醒':'培养'}{elementName(element)} · {number.format(p.qiCost)} 灵气
      </GameButton>}
      {!p.atMaxStage && <p className="lg-balance">{p.insufficientReason==='realm_cap' ? `当前境界最多培养至第 ${p.maxStage} 阶${p.inherited?'，已有阶位继续生效':''}。`
        : p.insufficientReason==='insufficient_capacity' ? `基础灵气容量不足，需聚灵阵第 ${p.requiredArrayLevel} 重。`
        : p.insufficientReason==='insufficient_qi' ?
        `灵气不足，还需 ${number.format(p.qiCost-player.spiritQi)}` :
        `预计剩余 ${number.format(player.spiritQi-p.qiCost)} 灵气`}</p>}
      <p className="lg-panel-foot">{player.qiEconomyRulesVersion ? '先天亲和永久减少对应灵根培养灵气消耗12%，与五行共鸣取较高优惠。' : '各系可分别培养。先天亲和与五行共鸣分别结算。'}</p>
    </>}
  </>;
}

export function MilestonePanel({result,onBack,onInsight,player}: {result:RootResult; onBack:()=>void; onInsight:()=>void; player:PlayerState}) {
  const r=result.receipt;
  return <>
    <header className="lg-detail-head"><h2>✓ {r.stageBefore===0?'觉醒完成':'跨品完成'}</h2>
      <p>{elementName(r.element)}由{stageName(r.stageBefore, player.qiEconomyRulesVersion)}晋入{stageName(r.stageAfter, player.qiEconomyRulesVersion)}</p></header>
    <Effects player={player} element={r.element} before={r.stageBefore} after={r.stageAfter} result />
    <section className="lg-settlement"><h3>修炼结算</h3><p>消耗灵气 <strong>−{number.format(r.qiCost)}</strong></p>
      <p>当前灵气 <strong>{number.format(player.spiritQi)}</strong></p>
      {player.spiritRoots.stages[r.element] > r.stageAfter &&
        <p>当前{elementName(r.element)} <strong>{stageName(player.spiritRoots.stages[r.element],player.qiEconomyRulesVersion)}</strong></p>}
      {r.discountApplied && <small>培养减免已计入本次消耗。</small>}
    </section>
    <div className="lg-milestone-note">
      {result.resonanceChanged && r.resonanceAfter
        ? `新激活${r.resonanceAfter.name} · ${player.qiEconomyRulesVersion?'后续培养减免':'11 项战斗属性 +'}${pct(r.resonanceAfter.bonusRate)}`
        : `共鸣进度 ${getResonancePlan(player).count} / ${SPIRIT_ELEMENTS.length} · 本次未改变已生效共鸣`}
    </div>
    <GameButton skin="primary" fit type="button" data-lg-anchor="primary" className="lg-primary lg-milestone-button" onClick={onBack}>返回培养</GameButton>
    <GameButton skin="link" fit type="button" className="lg-link lg-center" onClick={onInsight}>查看内视 ›</GameButton>
  </>;
}

export function ArrayPanel({player,busy,onUpgrade,onSource}: {
  player:PlayerState;busy:boolean;onUpgrade:()=>void;onSource:(id:CaveFacilityId)=>void;
}) {
  const a=arrayPlan(player);
  const source=a.missing[0];
  return <>
    <header className="lg-detail-head"><h2>{a.next?<>升至第 <b>{a.next.level}</b> 重</>:'聚灵法阵 · 圆满'}</h2>
      <p>{a.next?'扩充灵池，增强引灵之力。升级不补满灵气。':'已达当前聚灵阵上限。'}</p></header>
    {a.array && <p>当前境界上限第 {a.realmCap} 重 · 修为基础产率加成 +{a.bonusBp / 100}%</p>}
    {a.array && <p>{(() => {
      const tier = QI_ECONOMY.cultivationBonusMilestones.find(row => row.bonusBp > a.bonusBp);
      const node = tier && CULTIVATION_CURVE_V12[tier.minGlobalLayerIndex];
      const realm = node && getRealmConfig(node.realmId);
      return tier && node && realm ? `下一档 +${tier.bonusBp / 100}% 需阵 ${tier.arrayLevel} 重、${formatRealmNode(node)}` : '修为加成已达当前上限';
    })()}</p>}
    {a.next && <>
      <div className="lg-array-table">
        <p><span>当前</span><span>升级后</span></p>
        <div><span>每 5 秒等值灵气</span><strong>{number.format(a.rate*5)}</strong><span>→</span><strong>{number.format(a.next.qiPerSecond*a.factor*5)} 灵气</strong></div>
        <div><span>{a.array ? '基础池容量' : '灵池容量'}</span><strong>{formatGameNumber(a.current.poolCapacity)}</strong><span>→</span><strong>{formatGameNumber(a.next.poolCapacity)}</strong></div>
        {a.array && a.nextArray && <>
          <div><span>灵池容量</span><strong>{number.format(a.array.reserveCapacity)}</strong><span>→</span><strong>{number.format(a.nextArray.reserveCapacity)}</strong></div>
          <div><span>基础修为加成</span><strong>{a.bonusBp / 100}%</strong><span>→</span><strong>{(a.nextBonusBp ?? 0) / 100}%</strong></div>
        </>}
        {a.factor!==1 && <small>衰朽时显示有效产能。基础 {a.current.qiPerSecond} → {a.next.qiPerSecond} 等值产气/秒。</small>}
      </div>
      <section className="lg-materials"><h3>布阵材料 <small>持有 / 所需</small></h3>
        <div className="lg-material-grid">{a.materials.map((m)=><article key={m.id} data-missing={m.missing>0}>
          <header><ElementIcon id={m.element}/><span>{m.label}</span></header>
          <p className="lg-material-count" title={`${m.holding} / ${m.needed} 微单位`}>{materialCount(m.holding)} / {materialCount(m.needed)}</p>
          {m.capacity!==null && <p>仓容量 {materialCount(m.capacity)}</p>}
          {m.capacityShortage>0 ? <><p className="lg-shortage">需 {m.minimumLevel} 级仓，容量差 {materialShortage(m.capacityShortage)}</p>
            <GameButton skin="link" fit type="button" className="lg-link" onClick={()=>onSource(m.facility)}>前往{getFacilityConfig(m.facility).name} ›</GameButton></>
          : m.missing>0 ? <><p className="lg-shortage lg-material-shortage" title={`缺少 ${m.missing} 微单位`}>还差 {materialShortage(m.missing)} 份</p>
            <GameButton skin="link" fit type="button" className="lg-link" onClick={()=>onSource(m.facility)}>前往{getFacilityConfig(m.facility).name} ›</GameButton>
          </>:<p>已备齐</p>}
        </article>)}</div>
      </section>
      <div className="lg-array-actions">
        <p>{a.reason==='realm_cap'?'已达当前境界上限，破境后可继续升级。':a.reason==='insufficient_capacity'?'材料仓容量不足，请先扩仓。':source?`${a.missing.map((m)=>m.label).join('、')}不足，布阵材料尚未备齐。`:'材料已备齐。'}</p>
        <GameButton skin="primary" fit type="button" data-lg-anchor="primary" className="lg-primary" disabled={busy||!a.affordable} onClick={onUpgrade}>升级聚灵阵</GameButton>
        {source && <GameButton skin="secondary" fit type="button" data-lg-anchor="source" className="lg-secondary" onClick={()=>onSource(source.facility)}>前往洞府 · {getFacilityConfig(source.facility).name}</GameButton>}
        <small>{a.array ? '建设费用采用暂定配置。' : '材料来自洞府。'}</small>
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
      <p>{player.qiEconomyRulesVersion ? '后续培养减免 ' : '目标效果为 11 项战斗属性 +'}{pct(r.target.bonusRate)}。</p>
      <p>{r.active?`当前生效：${r.active.name} ${player.qiEconomyRulesVersion?'减免':'+'}${pct(r.active.bonusRate)}${r.complete?' · 圆满':''}`:'当前尚未激活共鸣。'} 取最高档，自动生效。</p>
      <div role="group" aria-label="共鸣目标">
        {r.tiers.map(({id,name})=><GameButton skin="link" fit key={id} type="button" className="lg-link" aria-pressed={r.target.id===id} onClick={()=>onTarget(id)}>{name}</GameButton>)}
      </div>
    </section>
    <section className="lg-missing" data-count={r.missing.length}>
      <h3>{first?'尚待圆满':'此档已达标'} <small>{first?`还差 ${r.missing.length} 系`:''}</small></h3>
      {first && <div className="lg-missing-grid">{r.missing.map(({id,name})=>{
        const p=getSpiritRootUpgradePlan(player,id);
        return <article key={id}><header><span className="lg-element-mark" data-element={id}><ElementIcon id={id}/></span><div><h4>{name}</h4><p><StageText stage={p.stage} rules={player.qiEconomyRulesVersion}/></p></div></header>
          <p>目标第 {r.target.minStage} 阶</p><small>下一阶需 {number.format(p.qiCost)} 灵气</small>
          <GameButton skin="link" fit type="button" className="lg-link" onClick={()=>onCultivate(id)}>培养{name} ›</GameButton>
        </article>;
      })}</div>}
      {first && <GameButton skin="primary" fit type="button" data-lg-anchor="primary" className="lg-primary" onClick={()=>onCultivate(first.id)}>前往{first.name}</GameButton>}
      {!first && <p>五系均已达要求。当前最高达标档自动生效。</p>}
      <p className="lg-panel-foot">培养费用按下一阶计算。共鸣随五行成长自动更新。</p>
    </section>
  </>;
}
