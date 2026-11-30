import { formatGameNumber } from '../utils/formatNumber';
import { GameNumber } from '../components/game/GameNumber';
/** 灵根页：五行灵根升级、先天亲和标签、五行共鸣与聚灵阵蓄水池（GDD §3）
 *
 * 复审 B3：费用/品阶/折扣/可升级性一律消费共享层 getSpiritRootUpgradePlan
 * 只读预览，页面内不得另行推演业务数值或硬编码品阶边界。
 */

import { useState } from 'react';
import {
  RESOURCE_MICROS_PER_UNIT,
  RESONANCE_THRESHOLDS,
  SPIRIT_ELEMENTS,
  getSpiritArrayLevel,
  getSpiritResonance,
  getSpiritRootUpgradePlan,
} from '@xianxia/shared';
import type { ElementId } from '@xianxia/shared';
import { useGameStore } from '../stores/gameStore';
import { fmtInt, fmtPercent } from '../lib/format';
import { SealButton, ScrollCard, JadeProgressBar, SealBadge, floatText } from '../components/game';
import { Icon } from '../components/ui';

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
  const resetPlayer = useGameStore((s) => s.resetPlayer);

  const [toast, setToast] = useState<string | null>(null);

  const arrayConfig = getSpiritArrayLevel(player.spiritArrayLevel);
  const nextArray = arrayConfig.upgradeCost;
  const untested = player.spiritRoots.fateRemark === '';
  const resonance = getSpiritResonance(player);
  const deadState = untested && player.realm.realmId !== 'mortal';

  return (
    <div className="space-y-4">
      {/* 聚灵法阵：慢速旋转 + 12–24 小时蓄水池 */}
      <ScrollCard variant="jade">
        <div className="flex items-center gap-3">
          <Icon
            src="/assets/icons/spirit_array.png"
            alt="聚灵法阵"
            fallback="阵"
            className="animate-slow-spin h-14 w-14 shrink-0"
          />
          <div className="min-w-0 flex-1">
            <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-2">
              <h3 className="font-title text-sm font-semibold">
                聚灵法阵 · 第 {player.spiritArrayLevel} 重
              </h3>
              <span className="tabular-nums text-xs text-[var(--text-secondary)]">
                每 5 秒 +<GameNumber value={arrayConfig.qiPerSecond * 5} /> 灵气
              </span>
            </div>
            <JadeProgressBar
              label="灵气蓄水池"
              valueText={`${formatGameNumber(player.spiritQi)} / ${formatGameNumber(arrayConfig.poolCapacity)}`}
              valueTitle={`${fmtInt(player.spiritQi)} / ${fmtInt(arrayConfig.poolCapacity)}`}
              ratio={player.spiritQi / arrayConfig.poolCapacity}
            />
            <p className="mt-1 text-[10px] text-[var(--text-secondary)]">
              池容量兜住 12–24 小时产出
            </p>
          </div>
        </div>
        <div className="mt-3 flex flex-col items-stretch gap-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-[var(--text-secondary)]">
            {nextArray ? (
              <>
                升级需灵木 <GameNumber value={nextArray.wood} /> · 玄铁{' '}
                <GameNumber value={nextArray.iron} /> · 灵草{' '}
                <GameNumber value={nextArray.herb} />
              </>
            ) : (
              '已至当前极致，静待大晋之机'
            )}
          </p>
          {nextArray && (
            <SealButton
              variant="jade"
              disabled={
                player.resources.wood < nextArray.wood * RESOURCE_MICROS_PER_UNIT ||
                player.resources.iron < nextArray.iron * RESOURCE_MICROS_PER_UNIT ||
                player.resources.herb < nextArray.herb * RESOURCE_MICROS_PER_UNIT
              }
              onClick={() => {
                const result = upgradeArray();
                setToast(result.message);
                if (result.ok && !result.pending) floatText('聚灵阵精进', 'gold');
              }}
            >
              升级聚灵阵
            </SealButton>
          )}
        </div>
      </ScrollCard>

      {deadState ? (
        /* 复审 B2：已过凡人期却未测灵根的异常演示存档——给明确恢复入口 */
        <ScrollCard className="text-center">
          <p className="mb-2 text-sm">存档状态异常：已入修行之境，却未测灵根。</p>
          <p className="mb-4 text-xs text-[var(--text-secondary)]">
            测灵根仅限凡人期，引擎已拒绝此类状态的产生（未测灵根不可引气入体）。
            演示壳可重置存档重新开始。
          </p>
          <SealButton variant="cinnabar" onClick={() => resetPlayer()}>
            重置演示存档
          </SealButton>
        </ScrollCard>
      ) : untested ? (
        <ScrollCard className="text-center">
          <p className="mb-3 text-sm text-[var(--text-secondary)]">
            尚未测灵根——先天亲和决定你在下品灵根阶段的灵气消耗折扣；测灵根后方可引气入体。
          </p>
          <SealButton
            variant="gold"
            onClick={() => {
              const result = testRoots();
              setToast(result.message);
              if (result.ok && !result.pending) floatText('灵根已明', 'gold');
            }}
          >
            测灵根
          </SealButton>
        </ScrollCard>
      ) : (
        <>
          {/* 命格与共鸣 */}
          <ScrollCard className="flex flex-wrap items-center justify-between gap-2">
            <p className="min-w-0 text-xs text-[var(--text-secondary)]">
              命格：
              <span className="text-[var(--text-primary)]">{player.spiritRoots.fateRemark}</span>
            </p>
            {resonance ? (
              <SealBadge variant="jade">
                {resonance.name} · 全属性 +{fmtPercent(resonance.bonusRate)}
              </SealBadge>
            ) : (
              (() => {
                const next = RESONANCE_THRESHOLDS.find(
                  (t) =>
                    !SPIRIT_ELEMENTS.every((el) => player.spiritRoots.stages[el.id] >= t.minStage),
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
          </ScrollCard>

          {/* 五行灵根列表（全部消费共享预览，零硬编码业务边界） */}
          <ScrollCard className="space-y-3">
            {SPIRIT_ELEMENTS.map((element) => {
              const plan = getSpiritRootUpgradePlan(player, element.id);
              const isAffinity = player.spiritRoots.affinity.includes(element.id);
              return (
                <div key={element.id} className="root-line flex items-center gap-3">
                  <Icon
                    src={ELEMENT_ICON[element.id]}
                    alt={element.name}
                    fallback={ELEMENT_CHAR[element.id]}
                    className="h-10 w-10 shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="font-title text-sm font-semibold">{element.name}</span>
                      <span className="text-[10px] text-[var(--text-secondary)]">
                        {element.bonusDesc}
                      </span>
                      {isAffinity && (
                        <SealBadge variant="gold">
                          先天亲和 · {plan.discountGradeName} -{Math.round(plan.discountRate * 100)}
                          %
                        </SealBadge>
                      )}
                    </div>
                    <div className="mt-1 flex items-center gap-2">
                      <span className="tabular-nums whitespace-nowrap text-xs text-[var(--text-secondary)]">
                        {plan.stage === 0
                          ? '未觉醒'
                          : `${plan.displayGradeName} 第 ${plan.stage} 阶`}
                      </span>
                      <div className="flex h-1.5 flex-1 gap-0.5">
                        {Array.from({ length: plan.gradePips }, (_, i) => (
                          <div
                            key={i}
                            className="h-full flex-1 rounded-sm"
                            style={{
                              backgroundColor:
                                i < plan.gradePipsFilled
                                  ? 'var(--accent-jade)'
                                  : 'var(--border-subtle)',
                            }}
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="tabular-nums text-xs text-[var(--text-secondary)]">
                      {plan.atMaxStage ? (
                        '圆满'
                      ) : (
                        <GameNumber value={plan.qiCost} suffix=" 灵气" />
                      )}
                    </p>
                    <SealButton
                      variant="ink"
                      disabled={!plan.upgradeable}
                      onClick={() => {
                        const result = upgradeRoot(element.id);
                        setToast(result.message);
                        if (result.ok && !result.pending) floatText(`${element.name}精进`, 'jade');
                      }}
                      className="mt-1 px-3 py-1 text-xs"
                    >
                      {plan.atMaxStage ? '圆满' : '升级'}
                    </SealButton>
                  </div>
                </div>
              );
            })}
          </ScrollCard>
        </>
      )}

      {toast && (
        <div role="status" className="game-notice" onClick={() => setToast(null)}>
          {toast}
        </div>
      )}
    </div>
  );
}
