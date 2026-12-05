import '../components/game/tribulation-preparation.css';
import { getTribulationPlan } from '@xianxia/shared';
import { formatRealmNode } from '../lib/realmPresentation';
import { InfoPopover } from '../components/game/InfoPopover';
/** 修炼页：境界插画、修为/寿元进度、测灵根、破境与渡劫（GDD §9） */

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import {
  TRIBULATION,
  getBreakthroughStatus,
  getCultivationProgress,
  getCultivationRateSources,
  getCultivationTutorial,
  getRealmConfig,
} from '@xianxia/shared';
import { LongevityControl } from '../components/LocalLoop';
import { settledLocalAction, useGameStore } from '../stores/gameStore';
import { fmtInt, fmtPercent, lifespanRemainingRatio } from '../lib/format';
import { exactCultivationMicro, formatCultivationMicro } from '../lib/cultivationPresentation';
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
export function CultivationScene() {
  const player = useGameStore((s) => s.player);
  const setActiveTab = useGameStore((s) => s.setActiveTab);
  const testRoots = useGameStore((s) => s.testRoots);
  const midBreakthrough = useGameStore((s) => s.midBreakthrough);
  const realmBreakthrough = useGameStore((s) => s.realmBreakthrough);

  const [toast, setToast] = useState<string | null>(null);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3000);
    return () => clearTimeout(timer);
  }, [toast]);
  const [showTribulation, setShowTribulation] = useState(false);
  const [busy, setBusy] = useState(false);
  const submitted = useRef(false);

  const realm = getRealmConfig(player.realm.realmId);
  const tutorial = getCultivationTutorial(player);
  const plan = getTribulationPlan(player);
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
  const actor = realmActor(player.realm.realmId);
  const fx = realmFx(player.realm.realmId);
  const layerKey = `${player.realm.realmId}:${player.realm.periodIndex}:${player.realm.layer}`;
  const failBonus =
    plan?.failBonus ?? Math.min(player.breakthroughFailCount, TRIBULATION.maxFailBonusStacks) *
    TRIBULATION.failBonusPerFail;
  const previewRate = plan?.successRate ?? (status.kind === 'realm-tribulation'
    ? Math.min(1, (realm.tribulation?.baseSuccessRate ?? 0) + failBonus) : 1);

  const runTribulation = async () => {
    if (submitted.current) return;
    submitted.current = true;
    setShowTribulation(false);
    window.dispatchEvent(new CustomEvent(TRIBULATION_PROCESS_EVENT, { detail: { before: player } }));
    const unresolved = (message: string) =>
      window.dispatchEvent(
        new CustomEvent(TRIBULATION_UNRESOLVED_EVENT, { detail: message }),
      );
    const result = await settledLocalAction(realmBreakthrough());
    if (!result.ok) unresolved(result.message);
    else if (result.pending) {
      void syncClient.syncNow().then(() => unresolved(syncClient.getSnapshot().message));
    }
  };

  useEffect(() => {
    const continueBreakthrough = () => {
      const current = useGameStore.getState();
      const next = getBreakthroughStatus(current.player);
      if (!next.ready) return;
      submitted.current = false;
      if (next.kind === 'realm-tribulation') setShowTribulation(true);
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
          note: breakthroughCost !== null ? `晋升消耗 ${formatCultivationMicro(breakthroughCost)} 修为` : guide.text,
          onClick: once(async () => {
            const result = await settledLocalAction(status.kind === 'mid-stage' ? midBreakthrough() : realmBreakthrough());
            if (!result.ok || result.pending) setToast(result.message);
          }),
        };
      case 'tribulation':
        return {
          title: '修为圆满 · 天劫将至', label: `渡劫${gateWord}`,
          note: `${plan?.thunderCount ?? 9}道天雷 · 成功率 ${fmtPercent(previewRate)}`,
          onClick: () => { submitted.current = false; setShowTribulation(true); },
        };
      case 'weak':
        return { title: '天劫余威 · 静养调息', label: '调息之中', note: `虚弱调息中 · ${weakSeconds}秒` };
      case 'terminal':
        return { title: '已至川国之巅', label: '静心修炼中', note: '已至当前境界终点' };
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

  return (
    <>
      <div className={`lv2-actor ${artState}${actor.cutout ? ' is-cutout' : ''}`} key={layerKey}>
        <span className="lv2-actor-shadow" aria-hidden="true" />
        {fx.includes('platform') && <img className="lv2-fx lv2-fx-platform" src={lobbyAsset('fx/cultivation_platform_foundation.webp')} alt="" />}
        <img className="lv2-actor-img" src={actor.src} alt={`${realm.name}打坐图`} />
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
          修炼效率 <b title="每轮修为">{rateText}</b>
          <InfoPopover label="修为来源详情">
            <b>每轮修为来源</b>
            {getCultivationRateSources(player).map(source => <span key={source.id}>
              {source.name}：{BigInt(source.micro) >= 0n ? '+' : '−'}{formatCultivationMicro((BigInt(source.micro) < 0n ? -BigInt(source.micro) : BigInt(source.micro)).toString())}
            </span>)}
            <strong>每轮总计：{rateText}</strong>
          </InfoPopover>
        </div>
        <button
          type="button"
          className="lv2-primary"
          data-variant={mode === 'tribulation' ? 'cinnabar' : 'jade'}
          disabled={!action.onClick || busy}
          aria-busy={busy || undefined}
          onClick={action.onClick}
        >
          {action.label}
        </button>
        <div className="lv2-action-note">{action.note}</div>
      </section>

      {/* 渡劫弹窗：基础成功率 + 历劫保底 + 破境丹 */}
      <ScrollModal
        open={showTribulation}
        className="tribulation-preparation"
        closeLabel="再想想"
        title={`渡劫准备 · ${realm.name}`}
        titleContent={<>渡劫准备 · <RealmLabel realmId={realm.id} /></>}
        onClose={() => setShowTribulation(false)}
      >
        <div className="tribulation-invitation">
          <img className="tribulation-invitation-art" src={lobbyAsset('tribulation/tribulation_entry_scene.webp')} alt="" />
          <p className="tribulation-invitation-route">{formatRealmNode(player.realm)}{plan && <> → {formatRealmNode(plan.target)}</>}</p>
          <p className="tribulation-invitation-caption">{plan?.thunderCount ?? 9} 道天雷 · 叩问天关</p>
          <div className="tribulation-chance"><span>突破成功率</span><strong>{fmtPercent(previewRate)}</strong></div>
          <p className="tribulation-chance-source">基础 {fmtPercent(plan?.baseRate ?? realm.tribulation?.baseSuccessRate ?? 1)} · 历劫底蕴 +{fmtPercent(failBonus)}</p>
          {previewRate < 1 && <section className="tribulation-risk" role="note">
            <h3>天威难测，此行可能失败</h3>
            <p>失败将扣除本次突破所需修为的 <b>20%</b>{plan && <>（<span title={exactCultivationMicro(plan.failureLossMicro)}>{formatCultivationMicro(plan.failureLossMicro)}</span>）</>}。</p>
            <p>随后虚弱 <b>10 分钟</b>，期间无法再次渡劫。</p>
          </section>}
          {breakthroughCost !== null && <p className="tribulation-invitation-cost">成功消耗修为 <b title={exactCultivationMicro(breakthroughCost)}>{formatCultivationMicro(breakthroughCost)}</b></p>}
          <label className="tribulation-pill-reserved"><input type="checkbox" disabled checked={false} readOnly /><span>使用渡劫丹提高成功率<small>丹位暂空 · 炼丹功能开放后可用</small></span></label>
          <SealButton variant="jade" className="w-full" disabled={!status.ready} onClick={runTribulation}>确认渡劫</SealButton>
        </div>
      </ScrollModal>

      {toast && (
        <div role="status" className="game-notice">
          {toast}
        </div>
      )}
    </>
  );
}

export function CultivatePage() {
  const player = useGameStore((s) => s.player),
    realm = getRealmConfig(player.realm.realmId);
  const cap = player.lifespan.base + player.lifespan.bonusYears;
  const remaining = lifespanRemainingRatio(player.age, cap);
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
                {requirement === null ? '已至川国之巅' : formatCultivationMicro(requirement)}
              </dd>
            </div>
          )}
        </dl>
        <div className="cultivation-status">
          <SealBadge
            variant={remaining < 0.15 || player.injury.active ? 'cinnabar' : 'jade'}
          >
            {remaining <= 0
              ? '衰朽压制'
              : remaining < 0.15
                ? '大限将至'
                : player.injury.active
                  ? '气息未稳'
                  : '气息平稳'}
          </SealBadge>
          {player.injury.active && (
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
            大限将至，请尽快突破或服用延寿丹。
          </p>
        )}
        <LongevityControl />
        <p className="mt-5 text-xs leading-6 text-[var(--text-secondary)]">
          {modern
            ? '小层修为足够时自动晋升。练气及以后的小期自动晋升，大境界仍需主动突破，等待期间照常积存修为。'
            : '小层修为圆满时自动晋升。中阶段需手动破境，大境界需历经天雷。'}
        </p>
      </ScrollCard>
    </>
  );
}
