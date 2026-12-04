import { CultivationRoundBar } from '../components/game/CultivationRoundBar';
/** 修炼页：境界插画、修为/寿元进度、测灵根、破境与渡劫（GDD §9） */

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import {
  BREAKTHROUGH_PILLS,
  countUnlockedItem,
  TRIBULATION,
  getBreakthroughStatus,
  getCultivationProgress,
  getCultivationTutorial,
  getRealmConfig,
} from '@xianxia/shared';
import { LongevityControl } from '../components/LocalLoop';
import { settledLocalAction, useGameStore } from '../stores/gameStore';
import { fmtInt, fmtPercent, lifespanRemainingRatio } from '../lib/format';
import { exactCultivationMicro, formatCultivationMicro } from '../lib/cultivationPresentation';
import { cultivationGauge } from '../lib/lobbyPresentation';
import { realmFigure } from '../lib/lobbyScene';
import {
  SealButton,
  RealmLabel,
  ItemName,
  ItemGrade,
  ScrollCard,
  ScrollModal,
  SealBadge,
  floatText,
} from '../components/game';
import type { PillQuality } from '@xianxia/shared';
import { syncClient } from '../services/syncClient';
import {
  TRIBULATION_PROCESS_EVENT,
  TRIBULATION_UNRESOLVED_EVENT,
} from '../services/breakthroughPresentation';

/** stage：大厅里人物坐在场景平台上，有透明抠图时用抠图。 */
export function CultivationScene({ stage = false }: { stage?: boolean }) {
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
  const [pillQuality, setPillQuality] = useState<PillQuality>('normal');
  const [usePill, setUsePill] = useState(false);
  const submitted = useRef(false);

  const realm = getRealmConfig(player.realm.realmId);
  const tutorial = getCultivationTutorial(player);
  const status = getBreakthroughStatus(player);
  const progress = player.numericVersion === 3 ? getCultivationProgress(player) : null;
  const breakthroughCost = progress?.nextCostMicro ?? null;

  const untested = !(player.qiV2?.rootTested ?? (player.spiritRoots.fateRemark !== ''));
  const gauge = cultivationGauge(player);
  const lifespanCap = player.lifespan.base + player.lifespan.bonusYears;
  const decaying = player.age >= lifespanCap;
  const artState = [
    player.injury.active ? 'is-injured' : '',
    decaying ? 'is-decaying' : '',
    gauge.full ? 'is-full' : '',
  ].filter(Boolean).join(' ');
  const figure = stage ? realmFigure(player.realm.realmId) : { cutout: false, src: `/assets/realm/realm_${player.realm.realmId}.webp` };
  const layerKey = `${player.realm.realmId}:${player.realm.periodIndex}:${player.realm.layer}`;
  const failBonus =
    Math.min(player.breakthroughFailCount, TRIBULATION.maxFailBonusStacks) *
    TRIBULATION.failBonusPerFail;
  const targetRealmId = realm.nextRealmId;
  const pill =
    targetRealmId === null
      ? undefined
      : BREAKTHROUGH_PILLS.find((p) => p.targetRealmId === targetRealmId);
  const normalPills = pill ? countUnlockedItem(player, pill.id) : 0;
  const patternedPills = pill ? countUnlockedItem(player, `${pill.id}:patterned`) : 0;
  const effectiveQuality =
    pillQuality === 'normal'
      ? normalPills > 0
        ? 'normal'
        : 'patterned'
      : patternedPills > 0
        ? 'patterned'
        : 'normal';
  const selectedPill =
    usePill && pill && normalPills + patternedPills > 0 ? pill : undefined;
  const pillBonus = selectedPill
    ? effectiveQuality === 'patterned'
      ? selectedPill.patternedBonus
      : selectedPill.bonus
    : 0;
  const previewRate =
    status.kind === 'realm-tribulation'
      ? Math.min(1, (realm.tribulation?.baseSuccessRate ?? 0) + failBonus + pillBonus)
      : 0;

  const runTribulation = async () => {
    if (submitted.current) return;
    submitted.current = true;
    setShowTribulation(false);
    window.dispatchEvent(new CustomEvent(TRIBULATION_PROCESS_EVENT, { detail: { before: player } }));
    const unresolved = (message: string) =>
      window.dispatchEvent(
        new CustomEvent(TRIBULATION_UNRESOLVED_EVENT, { detail: message }),
      );
    const result = await settledLocalAction(realmBreakthrough(
      selectedPill ? { pillId: selectedPill.id, pillQuality: effectiveQuality } : undefined,
    ));
    if (!result.ok) unresolved(result.message);
    else if (result.pending) {
      void syncClient.syncNow().then(() => unresolved(syncClient.getSnapshot().message));
    }
  };

  return (
    <div className="cultivation-scene">
      <div className={`meditation-art ${artState}${figure.cutout ? ' is-cutout' : ''}`}>
        <div
          className="qi-ring"
          role="img"
          aria-label={`修为进度 ${Math.floor(gauge.ratio * 100)}%`}
          style={{ '--qi-progress': gauge.ratio } as CSSProperties}
        >
          <span className="qi-ring-track" aria-hidden="true" />
          <span className="qi-ring-fill" aria-hidden="true" />
          <span className="qi-ring-flash" key={layerKey} aria-hidden="true" />
        </div>
        <img
          src={figure.src}
          alt={`${realm.name}打坐图`}
          className="dark:brightness-90"
        />
        <div className="meditation-aura" aria-hidden="true" />
        {[
          { x: 32, y: 72 },
          { x: 70, y: 67 },
          { x: 24, y: 58 },
          { x: 62, y: 79 },
          { x: 77, y: 48 },
          { x: 45, y: 83 },
          { x: 55, y: 65 },
        ].map((p, i) => (
          <span
            key={i}
            aria-hidden="true"
            className="spirit-particle"
            style={{ left: `${p.x}%`, top: `${p.y}%`, animationDelay: `${-i * 1.1}s` }}
          />
        ))}
      </div>
      <div className="scene-controls space-y-3">
        <CultivationRoundBar player={player} />
        {tutorial && breakthroughCost && (
          <p className="cultivation-base-rate" title={exactCultivationMicro(breakthroughCost)}>
            本阶段需 {formatCultivationMicro(breakthroughCost)} 修为 · 手动确认必成
          </p>
        )}
        {player.cultivationRulesVersion === 2 && progress?.index === 0 && !player.sect.currentSectId && (
          <SealButton variant="jade" onClick={() => setActiveTab('sect')}>初入练气 · 前往选宗</SealButton>
        )}
        {player.realm.realmId === 'mortal' && untested && (
          <SealButton
            variant="jade"
            className="w-full"
            onClick={async () => {
              const result = await settledLocalAction(testRoots());
              setToast(result.message);
              if (result.ok && !result.pending) floatText('灵根已明', 'gold');
            }}
          >
            测灵根 · 窥探天机
          </SealButton>
        )}

        {status.ready &&
          status.kind === 'mid-stage' &&
          !(player.realm.realmId === 'mortal' && untested) && (
            <SealButton
              variant="jade"
              className="w-full"
              onClick={async () => {
                const result = await settledLocalAction(midBreakthrough());
                if (!result.ok || result.pending) setToast(result.message);
              }}
            >
              {tutorial?.label ?? `破境 · ${realm.periodNames[player.realm.periodIndex]} → ${realm.periodNames[player.realm.periodIndex + 1]}`}
            </SealButton>
          )}

        {status.ready && status.kind === 'realm-instant' &&
          !(player.realm.realmId === 'mortal' && untested) && (
          <SealButton
            variant="jade"
            className="w-full"
            onClick={async () => {
              const result = await settledLocalAction(realmBreakthrough());
              if (!result.ok || result.pending) setToast(result.message);
            }}
          >
            {tutorial?.label ?? '引气入体 · 拜入修行'}
          </SealButton>
        )}

        {status.ready && status.kind === 'realm-tribulation' && (
          <SealButton
            variant="cinnabar"
            className="w-full"
            onClick={() => {
              submitted.current = false;
              setUsePill(false);
              setPillQuality('normal');
              setShowTribulation(true);
            }}
          >
            渡劫 · <RealmLabel realmId={realm.id} /> → {targetRealmId && <RealmLabel realmId={targetRealmId} />}
          </SealButton>
        )}
      </div>

      {/* 渡劫弹窗：基础成功率 + 历劫保底 + 破境丹 */}
      <ScrollModal
        open={showTribulation}
        title={`渡劫准备 · ${realm.name}`}
        titleContent={<>渡劫准备 · <RealmLabel realmId={realm.id} /></>}
        onClose={() => setShowTribulation(false)}
      >
        <div className="space-y-4">
          <div className="space-y-1 text-sm">
            {targetRealmId && <p><RealmLabel realmId={realm.id} /> → <RealmLabel realmId={targetRealmId} /></p>}
            {breakthroughCost !== null && (
              <p className="flex justify-between">
                <span>成功所需修为</span>
                <span title={exactCultivationMicro(breakthroughCost)}>
                  {formatCultivationMicro(breakthroughCost)}
                </span>
              </p>
            )}
            <p className="flex justify-between">
              <span className="text-[var(--text-secondary)]">基础成功率</span>
              <span className="tabular-nums">
                {fmtPercent(realm.tribulation?.baseSuccessRate ?? 0)}
              </span>
            </p>
            <p className="flex justify-between">
              <span className="text-[var(--text-secondary)]">历劫悟道保底</span>
              <span className="tabular-nums">
                +{fmtPercent(failBonus)}（败 {player.breakthroughFailCount} 次）
              </span>
            </p>
            {pill && (
              <div className="flex items-center justify-between">
                <span className="text-[var(--text-secondary)]">破境丹</span>
                <div className="flex items-center gap-2 text-xs">
                  <label className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      disabled={normalPills + patternedPills === 0}
                      checked={!!selectedPill}
                      onChange={(e) => setUsePill(e.target.checked)}
                    />
                    <ItemName itemId={pill.id} /> <ItemGrade itemId={pill.id} />
                  </label>
                  {selectedPill && (
                    <select
                      value={effectiveQuality}
                      onChange={(e) => setPillQuality(e.target.value as PillQuality)}
                      className="rounded border border-[var(--border-subtle)] bg-[var(--bg-card)] px-1 py-0.5"
                    >
                      <option value="normal" disabled={!normalPills}>
                        普通 · {normalPills} 颗
                      </option>
                      <option value="patterned" disabled={!patternedPills}>
                        丹纹极品 · {patternedPills} 颗
                      </option>
                    </select>
                  )}
                </div>
              </div>
            )}
            <p className="flex justify-between">
              <span>破境丹加成</span>
              <span>+{fmtPercent(pillBonus)}</span>
            </p>
            <p className="flex justify-between border-t border-[var(--border-subtle)] pt-2 font-semibold">
              <span>合计成功率</span>
              <span className="tabular-nums text-[var(--accent-gold)]">
                {fmtPercent(previewRate)}
              </span>
            </p>
          </div>
          {previewRate < 1 && (
            <p className="tribulation-warning">
              当前渡劫成功率不足
              100%，失败将按{progress ? '本关所需修为' : '积存修为'}扣去一部分，并陷入重伤。建议服用破境丹或积攒历劫底蕴。
            </p>
          )}
          <SealButton variant="cinnabar" className="w-full" onClick={runTribulation}>
            迎接天雷
          </SealButton>
        </div>
      </ScrollModal>

      {toast && (
        <div role="status" className="game-notice">
          {toast}
        </div>
      )}
    </div>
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
