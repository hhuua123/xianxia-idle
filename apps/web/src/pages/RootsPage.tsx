/** 灵根页：五行灵根升级、先天亲和标签、五行共鸣与聚灵阵蓄水池（GDD §3） */

import { useState } from 'react';
import {
  AFFINITY_CONFIG,
  RESOURCE_MICROS_PER_UNIT,
  RESONANCE_THRESHOLDS,
  SPIRIT_ELEMENTS,
  SPIRIT_GRADES,
  UPGRADE_QI_COST_BY_STAGE,
  getSpiritArrayLevel,
  getSpiritGradeOfStage,
  getSpiritResonance,
} from '@xianxia/shared';
import type { ElementId } from '@xianxia/shared';
import { useGameStore } from '../stores/gameStore';
import { fmtInt, fmtPercent } from '../lib/format';
import { ActionButton, Card, Icon, ProgressBar } from '../components/ui';

const ELEMENT_ICON: Record<ElementId, string> = {
  metal: '/assets/icons/root_metal.png',
  wood: '/assets/icons/root_wood.png',
  water: '/assets/icons/root_water.png',
  fire: '/assets/icons/root_fire.png',
  earth: '/assets/icons/root_earth.png',
};

const ELEMENT_CHAR: Record<ElementId, string> = {
  metal: '金',
  wood: '木',
  water: '水',
  fire: '火',
  earth: '土',
};

export function RootsPage() {
  const player = useGameStore((s) => s.player);
  const testRoots = useGameStore((s) => s.testRoots);
  const upgradeRoot = useGameStore((s) => s.upgradeRoot);
  const upgradeArray = useGameStore((s) => s.upgradeArray);

  const [toast, setToast] = useState<string | null>(null);

  const arrayConfig = getSpiritArrayLevel(player.spiritArrayLevel);
  const nextArray = arrayConfig.upgradeCost;
  const untested = player.spiritRoots.fateRemark === '';
  const resonance = getSpiritResonance(player);

  return (
    <div className="space-y-4">
      {/* 聚灵法阵：慢速旋转 + 12–24 小时蓄水池 */}
      <Card>
        <div className="flex items-center gap-4">
          <Icon
            src="/assets/icons/spirit_array.png"
            alt="聚灵法阵"
            fallback="阵"
            className="animate-slow-spin h-14 w-14 shrink-0"
          />
          <div className="min-w-0 flex-1">
            <div className="mb-1 flex items-baseline justify-between">
              <h3 className="font-title text-sm font-semibold">
                聚灵法阵 · 第 {player.spiritArrayLevel} 重
              </h3>
              <span className="tabular-nums text-xs text-[var(--text-secondary)]">
                每 5 秒 +{arrayConfig.qiPerSecond * 5} 灵气
              </span>
            </div>
            <ProgressBar
              label="灵气蓄水池（兜住 12–24 小时产出）"
              valueText={`${fmtInt(player.spiritQi)} / ${fmtInt(arrayConfig.poolCapacity)}`}
              ratio={player.spiritQi / arrayConfig.poolCapacity}
            />
          </div>
        </div>
        <div className="mt-3 flex items-center justify-between gap-3">
          <p className="text-xs text-[var(--text-secondary)]">
            {nextArray
              ? `升级需：灵木 ${nextArray.wood} · 玄铁 ${nextArray.iron} · 灵草 ${nextArray.herb}`
              : '已至当前极致，静待大晋之机'}
          </p>
          {nextArray && (
            <ActionButton
              variant="secondary"
              disabled={
                player.resources.wood < nextArray.wood * RESOURCE_MICROS_PER_UNIT ||
                player.resources.iron < nextArray.iron * RESOURCE_MICROS_PER_UNIT ||
                player.resources.herb < nextArray.herb * RESOURCE_MICROS_PER_UNIT
              }
              onClick={() => setToast(upgradeArray().message)}
            >
              升级聚灵阵
            </ActionButton>
          )}
        </div>
      </Card>

      {untested ? (
        <Card className="text-center">
          <p className="mb-3 text-sm text-[var(--text-secondary)]">
            尚未测灵根——先天亲和决定你在下品灵根阶段的灵气消耗折扣。
          </p>
          <ActionButton
            variant="primary"
            onClick={() => {
              const result = testRoots();
              setToast(result.message);
            }}
          >
            测灵根
          </ActionButton>
        </Card>
      ) : (
        <>
          {/* 命格与共鸣 */}
          <Card className="flex items-center justify-between">
            <p className="text-xs text-[var(--text-secondary)]">
              命格：<span className="text-[var(--text-primary)]">{player.spiritRoots.fateRemark}</span>
            </p>
            {resonance ? (
              <span className="rounded-full bg-[var(--accent-jade)]/10 px-2 py-0.5 text-xs font-medium text-[var(--accent-jade)]">
                {resonance.name} · 全属性 +{fmtPercent(resonance.bonusRate)}
              </span>
            ) : (
              (() => {
                const next = RESONANCE_THRESHOLDS.find(
                  (t) => SPIRIT_ELEMENTS.every((el) => player.spiritRoots.stages[el.id] >= t.minStage) === false,
                );
                if (!next) return null;
                const reached = SPIRIT_ELEMENTS.filter(
                  (el) => player.spiritRoots.stages[el.id] >= next.minStage,
                ).length;
                return (
                  <span className="text-xs text-[var(--text-secondary)]">
                    {next.name}进度：{reached} / {SPIRIT_ELEMENTS.length}
                  </span>
                );
              })()
            )}
          </Card>

          {/* 五行灵根列表 */}
          <Card className="space-y-3">
            {SPIRIT_ELEMENTS.map((element) => {
              const stage = player.spiritRoots.stages[element.id];
              const grade = getSpiritGradeOfStage(Math.max(stage, 1));
              const isAffinity = player.spiritRoots.affinity.includes(element.id);
              const maxStage = SPIRIT_GRADES[SPIRIT_GRADES.length - 1].stageTo;
              const nextStage = stage + 1;
              const baseCost = UPGRADE_QI_COST_BY_STAGE[nextStage] ?? 0;
              const discountApplied = isAffinity && stage < 10; // 下品折扣
              const cost = discountApplied
                ? Math.round(baseCost * (1 - AFFINITY_CONFIG.discountRate))
                : baseCost;
              return (
                <div key={element.id} className="flex items-center gap-3">
                  <Icon
                    src={ELEMENT_ICON[element.id]}
                    alt={element.name}
                    fallback={ELEMENT_CHAR[element.id]}
                    className="h-10 w-10 shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-title text-sm font-semibold">{element.name}</span>
                      <span className="text-[10px] text-[var(--text-secondary)]">
                        {element.bonusDesc}
                      </span>
                      {isAffinity && (
                        <span className="rounded-full bg-[var(--accent-gold)]/10 px-1.5 py-0.5 text-[10px] font-medium text-[var(--accent-gold)]">
                          先天亲和 · 下品 -15%
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex items-center gap-2">
                      <span className="tabular-nums text-xs text-[var(--text-secondary)]">
                        {stage === 0 ? '未觉醒' : `${grade?.name ?? ''} 第 ${stage} 阶`}
                      </span>
                      <div className="flex h-1.5 flex-1 gap-0.5">
                        {Array.from({ length: 10 }, (_, i) => {
                          const inGrade = stage - (grade?.stageFrom ?? 1) + 1;
                          return (
                            <div
                              key={i}
                              className="h-full flex-1 rounded-sm"
                              style={{
                                backgroundColor:
                                  i < Math.min(inGrade, 10)
                                    ? 'var(--accent-jade)'
                                    : 'var(--border-subtle)',
                              }}
                            />
                          );
                        })}
                      </div>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="tabular-nums text-xs text-[var(--text-secondary)]">
                      {stage >= maxStage ? '圆满' : `${cost} 灵气`}
                    </p>
                    <ActionButton
                      variant="ghost"
                      disabled={stage >= maxStage || player.spiritQi < cost}
                      onClick={() => setToast(upgradeRoot(element.id).message)}
                      className="mt-1 px-3 py-1 text-xs"
                    >
                      {stage >= maxStage ? '圆满' : '升级'}
                    </ActionButton>
                  </div>
                </div>
              );
            })}
          </Card>
        </>
      )}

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
