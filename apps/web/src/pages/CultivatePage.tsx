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
import { ActionButton, Card, Modal, ProgressBar, StatChip } from '../components/ui';
import { realmDisplayName } from '../components/shell';
import type { PillQuality } from '@xianxia/shared';

export function CultivatePage() {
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
  const lifespanCap = player.lifespan.base + player.lifespan.bonusYears;
  const remaining = lifespanRemainingRatio(player.age, lifespanCap);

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
    } else {
      setToast(result.message);
      setShowTribulation(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* 境界打坐插画：圆角装裱 + 4 秒呼吸光效；夜间压暗（桌面端由左栏常驻展示） */}
      <div className="animate-realm-breathe overflow-hidden rounded-2xl border border-[var(--border-subtle)] lg:hidden">
        <img
          src={`/assets/realm/realm_${player.realm.realmId}.webp`}
          alt={`${realm.name}打坐图`}
          className="aspect-square w-full object-cover dark:brightness-90"
        />
      </div>

      <Card>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-title text-base font-semibold">{realmDisplayName(player)}</h2>
          <span className="text-xs text-[var(--text-secondary)]">
            {player.realm.realmId === 'mortal'
              ? '过渡期'
              : realm.periodNames[player.realm.periodIndex]}
          </span>
        </div>
        <ProgressBar
          label={`修为（第 ${player.realm.layer} / ${realm.layersPerPeriod} 层）`}
          valueText={`${cultivationPoints(player.realm.cultivationMicro).toFixed(1)} / ${realm.expPerLayer}`}
          ratio={cultivationRatio}
        />
        <div className="mt-3 flex gap-4">
          <StatChip label="年龄" value={`${fmtInt(player.age)} 岁`} />
          <StatChip label="寿元上限" value={`${fmtInt(lifespanCap)} 岁`} warn={remaining < 0.15} />
          <StatChip label="灵气" value={fmtInt(player.spiritQi)} />
        </div>
        <div className="mt-3">
          <ProgressBar
            label="寿元"
            valueText={`余 ${fmtPercent(remaining)}`}
            ratio={1 - remaining}
            warn={remaining < 0.15}
          />
        </div>
        {player.injury.active && (
          <p className="mt-2 text-xs text-[var(--accent-cinnabar)]">
            重伤未愈：修炼效率减半，静养中……
          </p>
        )}
        {remaining < 0.15 && (
          <p className="mt-1 text-xs text-[var(--accent-cinnabar)]">
            大限将至，修为获取大幅衰减，请尽快突破或服用延寿丹。
          </p>
        )}
      </Card>

      <EncounterEntry />
      {player.cultivationBuff && (
        <p className="text-sm tabular-nums text-[var(--accent-jade)]">
          机缘加持 · 修炼 ×{player.cultivationBuff.efficiencyRate} · 余{' '}
          {Math.ceil(player.cultivationBuff.remainingSeconds / 60)} 分钟
        </p>
      )}
      <LongevityControl />
      {/* 操作区 */}
      <Card className="space-y-3">
        {player.realm.realmId === 'mortal' && untested && (
          <ActionButton
            variant="secondary"
            className="w-full"
            onClick={() => {
              const result = testRoots();
              setToast(result.message);
            }}
          >
            测灵根 · 窥探天机
          </ActionButton>
        )}

        {status.ready && status.kind === 'mid-stage' && (
          <ActionButton
            variant="primary"
            className="w-full"
            onClick={() => {
              const result = midBreakthrough();
              setToast(result.message);
            }}
          >
            破境 · {realm.periodNames[player.realm.periodIndex]} →{' '}
            {realm.periodNames[player.realm.periodIndex + 1]}
          </ActionButton>
        )}

        {status.ready && status.kind === 'realm-instant' && (
          <>
            <ActionButton
              variant="primary"
              className="w-full"
              disabled={untested}
              onClick={() => {
                const result = realmBreakthrough();
                setToast(result.message);
              }}
            >
              {untested ? '引气入体（须先测灵根）' : '引气入体 · 拜入修行'}
            </ActionButton>
            {untested && (
              <p className="text-center text-xs text-[var(--text-secondary)]">
                天机未测，灵根未明——请先点击上方「测灵根 · 窥探天机」。
              </p>
            )}
          </>
        )}

        {status.ready && status.kind === 'realm-tribulation' && (
          <ActionButton
            variant="primary"
            className="w-full"
            onClick={() => {
              setResultText(null);
              setShowTribulation(true);
            }}
          >
            渡劫 · {realm.name} → {targetRealmId ? getRealmConfig(targetRealmId).name : ''}
          </ActionButton>
        )}

        {!status.ready && status.reason === 'cultivation_not_full' && (
          <p className="text-center text-xs text-[var(--text-secondary)]">
            {player.realm.layer === realm.layersPerPeriod
              ? '末层修为圆满后方可破境'
              : '修为未满，静心打坐中……'}
          </p>
        )}
      </Card>

      {/* 渡劫弹窗：基础成功率 + 历劫保底 + 破境丹 */}
      <Modal
        open={showTribulation}
        title={`渡劫 · ${realm.name}`}
        onClose={() => setShowTribulation(false)}
      >
        {resultText ? (
          <div className="space-y-4 text-center">
            <p className="text-sm">{resultText}</p>
            <ActionButton
              className="w-full"
              onClick={() => {
                setShowTribulation(false);
                setResultText(null);
              }}
            >
              谨守道心
            </ActionButton>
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
            <ActionButton variant="primary" className="w-full" onClick={runTribulation}>
              迎接天雷
            </ActionButton>
            <p className="text-center text-[10px] text-[var(--text-secondary)]">
              失败将扣除部分修为并重伤（修炼减半）；每败一次，此番渡劫永久 +10%（上限 +30%）。
            </p>
          </div>
        )}
      </Modal>

      {toast && (
        <div
          className="fixed inset-x-4 bottom-24 z-50 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-4 py-2 text-center text-sm shadow-lg lg:bottom-8 lg:left-auto lg:right-8 lg:w-80"
          onClick={() => setToast(null)}
        >
          {toast}
        </div>
      )}
    </div>
  );
}
