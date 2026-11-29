/** 修炼页：境界插画、修为/寿元进度、测灵根、破境与渡劫（GDD §9） */

import { useState } from 'react';
import {
  BREAKTHROUGH_PILLS,
  TRIBULATION,
  cultivationPoints,
  getBreakthroughStatus,
  getRealmConfig,
  expPerLayerMicro,
} from '@xianxia/shared';
import { EncounterEntry, LongevityControl } from '../components/LocalLoop';
import { useGameStore } from '../stores/gameStore';
import { fmtInt, fmtPercent, lifespanRemainingRatio } from '../lib/format';
import {
  SealButton,
  ScrollCard,
  ScrollModal,
  JadeProgressBar,
  SealBadge,
  floatText,
} from '../components/game';
import type { PillQuality } from '@xianxia/shared';

export function CultivationScene() {
  const player = useGameStore((s) => s.player);
  const testRoots = useGameStore((s) => s.testRoots);
  const midBreakthrough = useGameStore((s) => s.midBreakthrough);
  const realmBreakthrough = useGameStore((s) => s.realmBreakthrough);
  const pills = useGameStore((s) => s.pills);

  const [toast, setToast] = useState<string | null>(null);
  const [showTribulation, setShowTribulation] = useState(false);
  const [pillQuality, setPillQuality] = useState<PillQuality>('normal');
  const [usePill, setUsePill] = useState(false);
  const [resultText, setResultText] = useState<string | null>(null);

  const realm = getRealmConfig(player.realm.realmId);
  const status = getBreakthroughStatus(player);
  const layerCapMicro = expPerLayerMicro(realm);
  const cultivationRatio = player.realm.cultivationMicro / layerCapMicro;

  const untested = player.spiritRoots.fateRemark === '';
  const failBonus =
    Math.min(player.breakthroughFailCount, TRIBULATION.maxFailBonusStacks) *
    TRIBULATION.failBonusPerFail;
  const targetRealmId = realm.nextRealmId;
  const pill =
    targetRealmId === null
      ? undefined
      : BREAKTHROUGH_PILLS.find((p) => p.targetRealmId === targetRealmId);
  const pillBonus = pill
    ? usePill
      ? pillQuality === 'patterned'
        ? pill.patternedBonus
        : pill.bonus
      : 0
    : 0;
  const previewRate =
    status.kind === 'realm-tribulation'
      ? Math.min(1, (realm.tribulation?.baseSuccessRate ?? 0) + failBonus + pillBonus)
      : 0;

  const runTribulation = () => {
    const result = realmBreakthrough(
      usePill && pill ? { pillId: pill.id, pillQuality } : undefined,
    );
    if (!result.ok) {
      setToast(result.message);
      return;
    }
    if (result.feedback) {
      setResultText(`${result.feedback.message}（本地演示判定）`);
      floatText(
        result.feedback.success ? '天雷散尽 · 道基已成' : '渡劫未成 · 静养道心',
        result.feedback.success ? 'gold' : 'cinnabar',
      );
    } else {
      setToast(result.message);
      setShowTribulation(false);
    }
  };

  return (
    <div className="cultivation-scene">
      <div className="meditation-art">
        <img
          src={`/assets/realm/realm_${player.realm.realmId}.webp`}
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
      <div className="scene-calligraphy">
        <strong>{realm.name}</strong>
        <span>心归一处 · 万籁入定</span>
      </div>
      <div className="scene-encounter">
        <EncounterEntry />
      </div>
      <div className="scene-controls space-y-3">
        <JadeProgressBar
          label={`修为 · 第 ${player.realm.layer} / ${realm.layersPerPeriod} 层`}
          valueText={`${cultivationPoints(player.realm.cultivationMicro).toFixed(2)} / ${realm.expPerLayer}`}
          ratio={cultivationRatio}
        />
        {player.realm.realmId === 'mortal' && untested && (
          <SealButton
            variant="jade"
            className="w-full"
            onClick={() => {
              const result = testRoots();
              setToast(result.message);
              if (result.ok && !result.pending) floatText('灵根已明', 'gold');
            }}
          >
            测灵根 · 窥探天机
          </SealButton>
        )}

        {status.ready && status.kind === 'mid-stage' && (
          <SealButton
            variant="gold"
            className="w-full"
            onClick={() => {
              const result = midBreakthrough();
              setToast(result.message);
              if (result.ok && !result.pending) floatText('破境成功', 'gold');
            }}
          >
            破境 · {realm.periodNames[player.realm.periodIndex]} →{' '}
            {realm.periodNames[player.realm.periodIndex + 1]}
          </SealButton>
        )}

        {status.ready && status.kind === 'realm-instant' && (
          <>
            <SealButton
              variant="gold"
              className="w-full"
              disabled={untested}
              onClick={() => {
                const result = realmBreakthrough();
                setToast(result.message);
                if (result.ok && !result.pending) floatText('引气入体', 'gold');
              }}
            >
              {untested ? '引气入体（须先测灵根）' : '引气入体 · 拜入修行'}
            </SealButton>
            {untested && (
              <p className="text-center text-xs text-[var(--text-secondary)]">
                天机未测，灵根未明——请先点击上方「测灵根 · 窥探天机」。
              </p>
            )}
          </>
        )}

        {status.ready && status.kind === 'realm-tribulation' && (
          <SealButton
            variant="cinnabar"
            className="w-full"
            onClick={() => {
              setResultText(null);
              setShowTribulation(true);
            }}
          >
            渡劫 · {realm.name} → {targetRealmId ? getRealmConfig(targetRealmId).name : ''}
          </SealButton>
        )}

        {!status.ready && status.reason === 'cultivation_not_full' && (
          <p className="text-center text-xs text-[var(--text-secondary)]">
            {player.realm.layer === realm.layersPerPeriod
              ? '末层修为圆满后方可破境'
              : '修为未满，静心打坐中……'}
          </p>
        )}
      </div>

      {/* 渡劫弹窗：基础成功率 + 历劫保底 + 破境丹 */}
      <ScrollModal
        open={showTribulation}
        title={`渡劫 · ${realm.name}`}
        onClose={() => setShowTribulation(false)}
      >
        {resultText ? (
          <div className="space-y-4 text-center">
            <p className="text-sm">{resultText}</p>
            <SealButton
              className="w-full"
              onClick={() => {
                setShowTribulation(false);
                setResultText(null);
              }}
            >
              谨守道心
            </SealButton>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="space-y-1 text-sm">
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
                        checked={usePill}
                        onChange={(e) => setUsePill(e.target.checked)}
                      />
                      {pill.name}
                    </label>
                    {usePill && (
                      <select
                        value={pillQuality}
                        onChange={(e) => setPillQuality(e.target.value as PillQuality)}
                        className="rounded border border-[var(--border-subtle)] bg-[var(--bg-card)] px-1 py-0.5"
                      >
                        <option value="normal">普通 · {pill ? (pills[pill.id] ?? 0) : 0} 颗</option>
                        <option value="patterned">
                          丹纹极品 · {pill ? (pills[`${pill.id}:patterned`] ?? 0) : 0} 颗
                        </option>
                      </select>
                    )}
                  </div>
                </div>
              )}
              <p className="flex justify-between border-t border-[var(--border-subtle)] pt-2 font-semibold">
                <span>合计成功率</span>
                <span className="tabular-nums text-[var(--accent-gold)]">
                  {fmtPercent(previewRate)}
                </span>
              </p>
            </div>
            <SealButton variant="cinnabar" className="w-full" onClick={runTribulation}>
              迎接天雷
            </SealButton>
            <p className="text-center text-[10px] text-[var(--text-secondary)]">
              失败将扣除部分修为并重伤（修炼减半）；每败一次，此番渡劫永久 +10%（上限 +30%）。
            </p>
          </div>
        )}
      </ScrollModal>

      {toast && (
        <div role="status" className="game-notice" onClick={() => setToast(null)}>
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
  return (
    <>
      <div className="mobile-cultivation-scene">
        <CultivationScene />
      </div>
      <ScrollCard className="cultivation-detail" variant="jade">
        <h1>静心修炼</h1>
        <p className="detail-intro">
          {player.spiritRoots.fateRemark || '天机未测，先于静处感知五行，再引天地灵气入体。'}
        </p>
        <dl className="inner-state">
          <div>
            <dt>当前境界</dt>
            <dd>{realm.name}</dd>
          </div>
          <div>
            <dt>行年</dt>
            <dd>{fmtInt(player.age)} 岁</dd>
          </div>
          <div>
            <dt>寿元余量</dt>
            <dd>{fmtPercent(remaining)}</dd>
          </div>
        </dl>
        <div className="cultivation-status">
          <SealBadge variant={remaining < 0.15 || player.injury.active ? 'cinnabar' : 'jade'}>
            {remaining <= 0
              ? '衰朽压制'
              : remaining < 0.15
                ? '大限将至'
                : player.injury.active
                  ? '气息未稳'
                  : '气息平稳'}
          </SealBadge>
          {player.injury.active && <SealBadge variant="cinnabar">重伤未愈 · 静养中</SealBadge>}
          {player.cultivationBuff && (
            <SealBadge variant="gold">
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
          小层修为圆满时自动晋升。中阶段需手动破境，大境界需历经天雷。
        </p>
      </ScrollCard>
    </>
  );
}
