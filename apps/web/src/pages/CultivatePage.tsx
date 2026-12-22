import { ConfirmButton } from '../components/game/ConfirmButton';
import { GameButton } from '../components/game/GameButton';
import { useActionNotice } from '../components/game/ActionNotice';
import { BattleReportModal } from '../components/game/BattleReportModal';
import '../components/game/tribulation-preparation.css';
import {PurchaseControl} from '../components/game/PurchaseControl';
import { getAlchemyPillOffers,getTribulationPlan, getItemConfig, POJING } from '@xianxia/shared';
import { formatRealmNode } from '../lib/realmPresentation';
import { InfoPopover } from '../components/game/InfoPopover';
/** 修炼页：境界插画、修为/寿元进度、测灵根、破境与渡劫（GDD §9） */

import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import {
  TRIBULATION,
  getBreakthroughStatus,
  getCultivationProgress,
  getCultivationRateSources,
  getCultivationTutorial,
  getRealmConfig,
} from '@xianxia/shared';
import { settledLocalAction, useGameStore } from '../stores/gameStore';
import { fmtInt, fmtPercent, lifespanRemainingRatio } from '../lib/format';
import { exactCultivationMicro, formatCultivationCompact, formatCultivationCompactRange, formatCultivationMicro } from '../lib/cultivationPresentation';
import { cultivationGauge, lobbyActionMode, pathGuide } from '../lib/lobbyPresentation';
import { lobbyAsset, realmActor, realmFx } from '../lib/lobbyScene';
import {
  SealButton,
  RealmLabel,
  ScrollCard,
  ScrollModal,
  SealBadge,
  floatText,
} from '../components/game';
import { syncClient } from '../services/syncClient';
import {
  CONTINUE_BREAKTHROUGH_EVENT,
  TRIBULATION_PROCESS_EVENT,
  TRIBULATION_UNRESOLVED_EVENT,
} from '../services/breakthroughPresentation';

/** 大厅中央修炼轴：透明人物 + 境界灵气，底部修为状态与唯一主操作；渡劫准备弹窗。 */
export function CultivationScene({ onInspect }: { onInspect?: () => void }) {
  const player = useGameStore((s) => s.player);
  const setActiveTab = useGameStore((s) => s.setActiveTab);
  const testRoots = useGameStore((s) => s.testRoots);
  const midBreakthrough = useGameStore((s) => s.midBreakthrough);
  const realmBreakthrough = useGameStore((s) => s.realmBreakthrough);

  const [toast, setToast] = useActionNotice<string | null>(null);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3000);
    return () => clearTimeout(timer);
  }, [toast]);
  const [buyDemon,setBuyDemon]=useState(false);
  const [showTribulation, setShowTribulation] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pillWish, setPillWish] = useState(0);
  const [demonWish,setDemonWish]=useState(0);
  const [showDemon,setShowDemon]=useState(false);
  const submitted = useRef(false);
  const lastPills = useRef(0);

  const realm = getRealmConfig(player.realm.realmId);
  const tutorial = getCultivationTutorial(player);
  const basePlan = getTribulationPlan(player);
  // 破境丹：受单次上限与纳戒未锁定存量双重约束，所选数量随之收拢。
  // 成功率封顶 100%，再多服只会白耗，选择上限同时收在“刚好圆满”的颗数。
  const pillsToFull = basePlan ? Math.max(0, Math.ceil((1 - basePlan.successRate) / POJING.bonusPerPill - 1e-9)) : 0;
  const pillLimit = basePlan ? Math.min(basePlan.maxPills, basePlan.pillsAvailable, pillsToFull) : 0;
  const pillCount = Math.min(pillWish, pillLimit);
  const demonCount=Math.min(demonWish,10,basePlan?.demonPillsAvailable??0);
  const plan = basePlan ? getTribulationPlan(player,pillCount,demonCount) : null;
  const status = getBreakthroughStatus(player);
  const progress = getCultivationProgress(player);
  const mode = lobbyActionMode(player);
  const guide = pathGuide(player);

  const breakthroughCost = player.numericVersion === 3 ? progress.nextCostMicro : null;
  const gauge = cultivationGauge(player);
  const lifespanCap = player.lifespan.base + player.lifespan.bonusYears;
  const decaying = player.age >= lifespanCap;
  const artState = [
    player.injury.active ? 'is-injured' : '',
    decaying ? 'is-decaying' : '',
    gauge.full ? 'is-full' : '',
  ].filter(Boolean).join(' ');
  const { profile } = useSyncExternalStore(syncClient.subscribe, syncClient.getSnapshot);
  const actor = realmActor(player.realm.realmId, profile?.gender ?? 'male');
  const fx = realmFx(player.realm.realmId);
  const layerKey = `${player.realm.realmId}:${player.realm.periodIndex}:${player.realm.layer}`;
  const failBonus =
    plan?.failBonus ?? Math.min(player.breakthroughFailCount, TRIBULATION.maxFailBonusStacks) *
    TRIBULATION.failBonusPerFail;
  const previewRate = plan?.successRate ?? (status.kind === 'realm-tribulation'
    ? Math.min(1, (realm.tribulation?.baseSuccessRate ?? 0) + failBonus) : 1);

  const runTribulation = async (pills:number, demons:number) => {
    if (submitted.current) return;
    submitted.current = true;
    lastPills.current = pills;
    setShowTribulation(false);
    window.dispatchEvent(new CustomEvent(TRIBULATION_PROCESS_EVENT, { detail: { before: useGameStore.getState().player } }));
    const unresolved = (message: string) =>
      window.dispatchEvent(
        new CustomEvent(TRIBULATION_UNRESOLVED_EVENT, { detail: message }),
      );
    const result = await settledLocalAction(useGameStore.getState().realmBreakthrough({pillCount:pills,demonPillCount:demons}));
    setPillWish(0);setDemonWish(0);
    if (!result.ok) unresolved(result.message);
    else if (result.pending) {
      void syncClient.syncNow().then(() => unresolved(syncClient.getSnapshot().message));
    }
  };

  /** 必成的小关直接引雷；有风险或须战心魔时先选丹。 */
  const openTribulation = (pills = 0) => {
    submitted.current = false;
    const current = getTribulationPlan(useGameStore.getState().player);
    if (current && current.gate !== 'realm' && current.successRate >= 1) void runTribulation(0,0);
    else { setPillWish(pills); setShowTribulation(true); }
  };

  useEffect(() => {
    const continueBreakthrough = () => {
      const current = useGameStore.getState();
      const next = getBreakthroughStatus(current.player);
      if (!next.ready) return;
      submitted.current = false;
      if (next.kind === 'realm-tribulation') {
        // 连续渡劫沿用上一劫的服丹数，存量不足或已满成时由 pillLimit 收拢。
        openTribulation(lastPills.current);
      }
      else {
        const action = next.kind === 'mid-stage' ? current.midBreakthrough : current.realmBreakthrough;
        void Promise.resolve(settledLocalAction(action())).then(result => {
          if (!result.ok || result.pending) setToast(result.message);
          if (result.pending) void syncClient.syncNow();
        });
      }
    };
    window.addEventListener(CONTINUE_BREAKTHROUGH_EVENT, continueBreakthrough);
    return () => window.removeEventListener(CONTINUE_BREAKTHROUGH_EVENT, continueBreakthrough);
  }, []);

  /** 防重：一次只允许一个提交在途。 */
  const once = (fn: () => Promise<void>) => async () => {
    if (busy) return;
    setBusy(true);
    try { await fn(); } finally { setBusy(false); }
  };
  const gateWord = plan?.gate === 'layer' ? '晋层' : plan?.gate === 'period' ? '破境' : '破关';
  const weakSeconds = Math.ceil((plan?.weaknessRemainingMs ?? 0) / 1000);
  const action: { title: string; label: string; note: string; onClick?: () => void } = (() => {
    switch (mode) {
      case 'untested':
        return {
          title: '凡躯初定 · 天机未测', label: '测灵根 · 窥探天机', note: guide.text,
          onClick: once(async () => {
            const result = await settledLocalAction(testRoots());
            setToast(result.message);
            if (result.ok && !result.pending) floatText('灵根已明', 'gold');
          }),
        };
      case 'sect':
        return { title: '初入练气 · 择宗问道', label: '初入练气 · 前往选宗', note: guide.text, onClick: () => setActiveTab('sect') };
      case 'ready':
        return {
          title: '修为圆满 · 晋层在即',
          label: tutorial?.label ?? (status.kind === 'mid-stage'
            ? `破境 · ${realm.periodNames[player.realm.periodIndex]} → ${realm.periodNames[player.realm.periodIndex + 1]}`
            : '引气入体 · 拜入修行'),
          note: breakthroughCost !== null ? `晋升消耗 ${formatCultivationCompact(breakthroughCost)} 修为` : guide.text,
          onClick: once(async () => {
            const result = await settledLocalAction(status.kind === 'mid-stage' ? midBreakthrough() : realmBreakthrough());
            if (!result.ok || result.pending) setToast(result.message);
          }),
        };
      case 'tribulation':
        return {
          title: '修为圆满 · 天劫将至', label: `渡劫${gateWord}`,
          note: `${plan?.thunderCount ?? 9}道天雷 · 成功率 ${fmtPercent(previewRate)}`,
          onClick: () => openTribulation(),
        };
      case 'weak':
        if (player.spiritEyes?.remainingMs) return { title: '吞云兽重创 · 静养调息', label: '重伤未愈', note: '重伤剩余 '+Math.ceil(player.spiritEyes.remainingMs/1000)+'秒' };
        return { title: '天劫余威 · 静养调息', label: '调息之中', note: `虚弱调息中 · ${weakSeconds}秒` };
      case 'terminal':
        return { title: '已至当前境界上限', label: '静心修炼中', note: '已至当前境界终点' };
      default:
        return {
          title: '凝神聚气 · 静心修炼', label: '静心修炼中',
          note: guide.icon === 'guide' ? `持续吐纳 · ${guide.text}` : guide.text,
        };
    }
  })();
  const percent = Math.floor(gauge.ratio * 100);
  const range = progress.perRoundRange;
  const rateText = `${formatCultivationMicro(range.minMicro)}–${formatCultivationMicro(range.maxMicro)}`;
  const rateCompact = formatCultivationCompactRange(range.minMicro, range.maxMicro);

  return (
    <>
      <div className={`lv2-actor ${artState}${actor.cutout ? ' is-cutout' : ''}`} key={layerKey}>
        <span className="lv2-actor-shadow" aria-hidden="true" />
        {fx.includes('platform') && <img className="lv2-fx lv2-fx-platform" src={lobbyAsset('fx/cultivation_platform_foundation.webp')} alt="" />}
        <img className="lv2-actor-img" src={actor.src} alt={`${realm.name}打坐图`} />
        {onInspect && <button type="button" className="lv2-inspect" aria-label="打坐人物 · 进入内视" title="内视" onClick={onInspect} />}
        {fx.includes('glow') && <img className="lv2-fx lv2-fx-glow" src={lobbyAsset('fx/cultivation_jindan_glow.webp')} alt="" />}
        {fx.includes('ring') && <img className="lv2-fx lv2-fx-ring" src={lobbyAsset('fx/cultivation_ring_qi.webp')} alt="" />}
        {fx.length > 0 && [1, 2, 3].map((i) => <span key={i} className={`lv2-spark s${i}`} aria-hidden="true" />)}
      </div>
      <section className="lv2-action" aria-label="修炼操作" data-mode={mode}>
        <div className="lv2-action-title">{action.title}</div>
        <div className="lv2-prog-meta">
          <span>修为进度</span>
          <strong title={gauge.threshold === null ? undefined : `${exactCultivationMicro(gauge.balance.toString())} / ${exactCultivationMicro(gauge.threshold.toString())}`}>
            {gauge.full ? '圆满' : `${percent}%`}
          </strong>
        </div>
        <div className="lv2-progress" role="progressbar" aria-label="修为进度" aria-valuemin={0} aria-valuemax={100} aria-valuenow={gauge.full ? 100 : percent}>
          <span style={{ '--lv2-progress': gauge.full ? 1 : gauge.ratio } as CSSProperties} />
        </div>
        <div className="lv2-rate">
          修炼效率 <b title={`每轮修为 ${rateText}`}>{rateCompact}</b>
          <InfoPopover label="修为来源详情">
            <b>每轮修为来源</b>
            {getCultivationRateSources(player).map(source => <span key={source.id}>
              {source.name}：{BigInt(source.micro) >= 0n ? '+' : '−'}{formatCultivationMicro((BigInt(source.micro) < 0n ? -BigInt(source.micro) : BigInt(source.micro)).toString())}
            </span>)}
            <strong>每轮总计：{rateText}</strong>
          </InfoPopover>
        </div>
        <GameButton skin="custom"
          type="button"
          className="lv2-primary"
          data-variant={mode === 'tribulation' ? 'cinnabar' : 'jade'}
          disabled={!action.onClick || busy}
          aria-busy={busy || undefined}
          onClick={action.onClick}
        >
          {action.label}
        </GameButton>
        <div className="lv2-action-note">{action.note}</div>
      </section>

      {/* 渡劫弹窗：基础成功率 + 历劫保底 + 破境丹 */}
      <ScrollModal scene open={buyDemon&&showTribulation} title="购心魔丹" onClose={()=>setBuyDemon(false)}>
        <p>练气渡劫可服筑基心魔丹。每颗降低心魔强度 5 个百分点，至多服用 10 颗。</p>
        {getAlchemyPillOffers(player).filter(x=>x.itemId===plan?.demonPillId).map(x=><div key={x.itemId} className="estate-row"><small>每颗 {x.price} 灵石 · 今日余 {x.remaining} · 已有 {plan?.demonPillsAvailable}</small><PurchaseControl source={{type:'pill'}} itemId={x.itemId} price={x.price} remaining={x.remaining}/></div>)}
      </ScrollModal>
      <ScrollModal
        open={showTribulation}
        className="tribulation-preparation"
        closePosition="top-right"
        closeLabel="再想想"
        title={`渡劫准备 · ${realm.name}`}
        titleContent={<>渡劫准备 · <RealmLabel realmId={realm.id} /></>}
        onClose={() => {setShowTribulation(false);setPillWish(0);setDemonWish(0);}}
      >
        <div className="tribulation-invitation">
          <div className="tribulation-preparation-summary">
          <img className="tribulation-invitation-art" src={lobbyAsset('tribulation/tribulation_entry_scene.webp')} alt="" />
          <div className="tribulation-summary-route"><p className="tribulation-invitation-route">{formatRealmNode(player.realm)}{plan && <> → {formatRealmNode(plan.target)}</>}</p>
          <p className="tribulation-invitation-caption">{plan?.thunderCount ?? 9} 道天雷 · 叩问天关</p></div>
          <div className="tribulation-chance"><span>{plan?.gate==='realm'?'雷劫成功率 · 须先胜心魔':'突破成功率'}</span><strong>{fmtPercent(previewRate)}</strong></div>
          <p className="tribulation-chance-source">基础 {fmtPercent(plan?.baseRate ?? realm.tribulation?.baseSuccessRate ?? 1)} · 历劫底蕴 +{fmtPercent(failBonus)}{plan?.gardenBonus ? <> · 天机香 +{fmtPercent(plan.gardenBonus)}</> : null}{plan?.artifactBonus ? <> · 法宝 +{fmtPercent(plan.artifactBonus)}</> : null}{plan?.pillBonus ? <> · 破境丹 +{fmtPercent(plan.pillBonus)}</> : null}</p>
          </div>
          {(previewRate < 1 || plan?.gate==='realm') && <section className="tribulation-risk" role="note">
            {plan?.protectedBySoul ? <>
            <h3>元婴遁 · 护劫一次</h3>
            <p>若此劫未过，自动消耗一次元婴遁，保留修为，免去虚弱。</p>
            <p>历劫悟道照常累积，已投入的丹药不退还。</p>
            </> : <><h3>渡劫风险</h3>
            <p>失败扣除所需修为的 <b>20%</b>{plan && <>（<span title={exactCultivationMicro(plan.failureLossMicro)}>{formatCultivationMicro(plan.failureLossMicro)}</span>）</>}。</p>
            <p>虚弱 <b>10 分钟</b>，期间无法再次渡劫。{pillCount > 0 && '已投入的破境丹不返还。'}</p></>}
          </section>}
          {breakthroughCost !== null && <p className="tribulation-invitation-cost">成功消耗修为 <b title={exactCultivationMicro(breakthroughCost)}>{formatCultivationMicro(breakthroughCost)}</b></p>}
          {basePlan?.pillId && <PojingPillPicker pillId={basePlan.pillId} count={pillCount} limit={pillLimit}
            max={basePlan.maxPills} available={basePlan.pillsAvailable} onChange={setPillWish} />}
          {plan?.gate==='realm'&&<section className="tribulation-pill-picker tribulation-demon-picker" aria-label="心魔试炼准备">
            <header><h3>心魔试炼</h3>{player.realm.realmId==='qi'&&<GameButton skin="link" fit onClick={()=>setBuyDemon(true)}>购心魔丹</GameButton>}<span>强度 {Math.round(plan.demonStrength*100)}%</span></header>
            <p className="tribulation-demon-warning">先胜心魔，再引天雷。失败只处罚一次；确认投入的丹药不退还。</p>
            <div className="tribulation-pill-picker-info"><span className="tribulation-pill-picker-name">{getItemConfig(plan.demonPillId!)?.name ?? '心魔丹'}<em>存 {plan.demonPillsAvailable}</em></span><small>每颗降低5个百分点</small></div>
            <div className="tribulation-pill-stepper"><GameButton skin="icon" fit type="button" aria-label="少服一颗心魔丹" disabled={demonCount===0} onClick={()=>setDemonWish(demonCount-1)}>−</GameButton><output aria-live="polite">{demonCount} / 10</output><GameButton skin="icon" fit type="button" aria-label="多服一颗心魔丹" disabled={demonCount>=Math.min(10,plan.demonPillsAvailable)} onClick={()=>setDemonWish(demonCount+1)}>＋</GameButton></div>
          </section>}
          <ConfirmButton variant="jade" className="w-full" disabled={!status.ready} onClick={()=>void runTribulation(pillCount,demonCount)}
            risk="none"
            resetKey={[formatRealmNode(player.realm), pillCount, demonCount].join(':')}>确认渡劫</ConfirmButton>
        </div>
      </ScrollModal>

      {player.tribulation?.demonBattle&&<GameButton skin="custom" className="tribulation-last-demon" onClick={()=>setShowDemon(true)}>查看上次心魔战</GameButton>}
      <BattleReportModal report={showDemon?player.tribulation?.demonBattle??null:null} onClose={()=>setShowDemon(false)} title="心魔试炼" scene={{id:'inner_demon',kind:'trial',subtitle:'照见本心'}} settlementNote="突破已结算，查看战报不会重复消耗或发放"/>

    </>
  );
}

/** 破境丹步进器：按突破前当前境界取丹；上限取单次上限与纳戒存量较小者。 */
function PojingPillPicker({ pillId, count, limit, max, available, onChange }: {
  pillId: string; count: number; limit: number; max: number; available: number; onChange: (n: number) => void;
}) {
  const name = getItemConfig(pillId)?.name ?? '破境丹';
  const step = (n: number) => onChange(Math.max(0, Math.min(limit, n)));
  return (
    <div className="tribulation-pill-picker" role="group" aria-label={`服用${name}`}>
      <div className="tribulation-pill-picker-info">
        <span className="tribulation-pill-picker-name">服用{name}<em>存 {available}</em></span>
        <small>每颗 +{fmtPercent(POJING.bonusPerPill)} · 此关至多 {max} 颗</small>
      </div>
      <div className="tribulation-pill-stepper">
        <GameButton skin="icon" fit type="button" aria-label="少服一颗" disabled={count <= 0} onClick={() => step(count - 1)}>−</GameButton>
        <output aria-live="polite" aria-label={`已选 ${count} 颗`}>{count}</output>
        <GameButton skin="icon" fit type="button" aria-label="多服一颗" disabled={count >= limit} onClick={() => step(count + 1)}>＋</GameButton>
        <GameButton skin="custom" type="button" className="tribulation-pill-max" disabled={count >= limit} onClick={() => step(limit)}>满</GameButton>
      </div>
      {available === 0 && <small className="tribulation-pill-empty">纳戒中没有{name}，可在丹房以灵草与精魄炼制</small>}
    </div>
  );
}

export function CultivatePage() {
  const player = useGameStore((s) => s.player),
    realm = getRealmConfig(player.realm.realmId);
  const cap = player.lifespan.base + player.lifespan.bonusYears;
  const remaining = lifespanRemainingRatio(player.age, cap);
  const wounded = player.injury.active || !!player.spiritEyes?.remainingMs;
  const modern = player.numericVersion === 3;
  const cultivation = modern ? getCultivationProgress(player) : null;
  const requirement = cultivation?.nextCostMicro ?? null;
  return (
    <>
      <div className="mobile-cultivation-scene">
        <CultivationScene />
      </div>
      <ScrollCard className="cultivation-detail" variant="jade">
        <h1>静心修炼</h1>
        <p className="detail-intro">
          {player.spiritRoots.fateRemark ||
            '天机未测，先于静处感知五行，再引天地灵气入体。'}
        </p>
        <dl className="inner-state">
          <div>
            <dt>当前境界</dt>
            <dd><RealmLabel realmId={realm.id} /></dd>
          </div>
          <div>
            <dt>行年</dt>
            <dd>{fmtInt(player.age)} 岁</dd>
          </div>
          <div>
            <dt>寿元余量</dt>
            <dd>{fmtPercent(remaining)}</dd>
          </div>
          {cultivation && (
            <div>
              <dt>修为余额</dt>
              <dd title={exactCultivationMicro(cultivation.balanceMicro)}>
                {formatCultivationMicro(cultivation.balanceMicro)}
              </dd>
            </div>
          )}
          {cultivation && (
            <div>
              <dt>{requirement === null ? '晋升状态' : '本层晋升所需'}</dt>
              <dd title={requirement === null ? undefined : exactCultivationMicro(requirement)}>
                {requirement === null ? '已至当前境界上限' : formatCultivationMicro(requirement)}
              </dd>
            </div>
          )}
        </dl>
        <div className="cultivation-status">
          <SealBadge
            variant={remaining < 0.15 || wounded ? 'cinnabar' : 'jade'}
          >
            {remaining <= 0
              ? '衰朽压制'
              : remaining < 0.15
                ? '大限将至'
                : wounded
                  ? '气息未稳'
                  : '气息平稳'}
          </SealBadge>
          {wounded && (
            <SealBadge variant="cinnabar">重伤未愈 · 静养中</SealBadge>
          )}
          {!modern && player.cultivationBuff && (
            <SealBadge variant="jade">
              机缘加持 ×{player.cultivationBuff.efficiencyRate} · 余{' '}
              {Math.ceil(player.cultivationBuff.remainingSeconds / 60)} 分钟
            </SealBadge>
          )}
        </div>
        {remaining < 0.15 && (
          <p className="mb-4 text-xs leading-6 text-[var(--accent-cinnabar)]">
            大限将至，请尽快突破境界。
          </p>
        )}
        <p className="mt-5 text-xs leading-6 text-[var(--text-secondary)]">
          {modern
            ? '小层修为足够时自动晋升。练气及以后的小期自动晋升，大境界仍需主动突破，等待期间照常积存修为。'
            : '小层修为圆满时自动晋升。中阶段需手动破境，大境界需历经天雷。'}
        </p>
      </ScrollCard>
    </>
  );
}
