import { useState, useRef, useCallback, type CSSProperties } from 'react';
import {
  CRAFTING_CONFIG,
  ENHANCEMENT_CAPS,
  EQUIPMENT_SLOT_IDS as slots,
  RESONANCE_STAGES,
  SKILL_CONFIG,
  SECRET_REALM_DAILY,
  clonePlayerState,
  computeCombatStats,
  countUnlockedItem,
  enhancementCap,
  enhancementMultiplier,
  gearResonance,
  getEquipmentEnhancePlan,
  getEquipmentStatContribution,
  getItemConfig,
  resonanceStage,
  resourceUnits,
  type EquipmentSlot,
  type PlayerState,
} from '@xianxia/shared';
import { formatRealmNode } from '../../lib/realmPresentation';
import { confirmProgressionAction } from '../../services/confirmedProgression';
import { useGameStore } from '../../stores/gameStore';
import { GameButton } from '../game/GameButton';
import { ScrollModal } from '../game/ScrollModal';
import { formatAttribute } from '../game/AttributeNumber';
import { point, tone, ResonanceEffect, type Ceremony } from './ResonanceEffect';
import './gear-enhancement.css';

const max = CRAFTING_CONFIG.enhancement.maxLevel;
const percent = (level: number) => Math.round((enhancementMultiplier(level) - 1) * 100);
function opensAfter(level: number) {
  for (const realmId of ['foundation', 'jindan', 'yuanying'] as const) {
    const periodIndex = ENHANCEMENT_CAPS[realmId].findIndex((cap) => cap > level);
    if (periodIndex !== -1) return formatRealmNode({ realmId, periodIndex }) + '开放 +' + (level + 1);
  }
  return '六器之巅 · 强化圆满';
}

function preview(player: PlayerState, slot: EquipmentSlot, canAdvance: boolean) {
  const item = player.equipmentSlots[slot];
  if (!item) return;
  const current = computeCombatStats(player),
    next = clonePlayerState(player);
  if (canAdvance) next.equipmentSlots[slot]!.enhanceLevel++;
  const after = canAdvance ? computeCombatStats(next) : current;
  const carried = getEquipmentStatContribution(item.itemId, item.enhanceLevel, item.forgedRolls, item.soulMix).base;
  const stats = SKILL_CONFIG.statMeta.filter(({ id }) => carried[id] || current[id] !== after[id]);
  return { current, after, stats, res: gearResonance(next) };
}

function ResonanceGuide({ player, close }: { player: PlayerState; close: () => void }) {
  const res = gearResonance(player);
  return (
    <ScrollModal open scene title="共鸣谱" className="res-guide" closePosition="top-right" onClose={close}>
      <p>三件、六件各取已达成的最高一档，合计为装备本体的生命和攻击加成。计入洗练，不重复计算强化。</p>
      <table>
        <thead>
          <tr>
            <th>境阶</th>
            <th>单件</th>
            <th>三器</th>
            <th>六器</th>
            <th>达标</th>
          </tr>
        </thead>
        <tbody>
          {RESONANCE_STAGES.slice(1).map((s) => (
            <tr key={s.level}>
              <td>
                {s.name} +{s.level}
              </td>
              <td>+{percent(s.level)}%</td>
              {[res.three, res.six].map((group, i) => (
                <td key={i} data-attuned={group.level === s.level}>
                  +{s.bonus}%
                </td>
              ))}
              <td>
                {slots.filter((id) => (player.equipmentSlots[id]?.enhanceLevel ?? 0) >= s.level).length}/6
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        当前共鸣 <strong>+{res.bonus}%</strong>。直接换上 +0 新装可继承强化，卸下后共鸣按实穿重算。
      </p>
      <h3>境界上限</h3>
      <p>筑基后期 +{ENHANCEMENT_CAPS.foundation[2]}，金丹与元婴按前期至圆满逐步开放。</p>
      {(['jindan', 'yuanying'] as const).map((realmId) => (
        <p key={realmId}>
          {realmId === 'jindan' ? '金丹' : '元婴'}　
          {ENHANCEMENT_CAPS[realmId].map((n) => '+' + n).join(' ／ ')}
        </p>
      ))}
      <h3>灵材出处</h3>
      <p>煞海浮林得煞海珠，浮世山谷得浮世石。元婴后两境第三、六层另可自选不朽木或五彩石。祈仙阶亦有售。</p>
    </ScrollModal>
  );
}

export function GearEnhancement({
  player,
  initial,
  close,
}: {
  player: PlayerState;
  initial: EquipmentSlot;
  close: () => void;
}) {
  const [slot, select] = useState(initial),
    [guide, showGuide] = useState(false);
  const [queue, setQueue] = useState<Ceremony[]>([]),
    [pending, setPending] = useState(false);
  const [message, notice] = useState('');
  const flight = useRef(false);
  const finish = useCallback(() => setQueue((prev) => prev.slice(1)), []);
  const scene = queue[0],
    busy = pending || !!scene;
  const item = player.equipmentSlots[slot],
    level = item?.enhanceLevel ?? 0;
  const cfg = item && getItemConfig(item.itemId),
    plan = getEquipmentEnhancePlan(player, slot);
  const nextLevel = plan ? level + 1 : level;
  const stage = resonanceStage(nextLevel),
    breakthrough = !!plan && stage.level === nextLevel;
  const cap = enhancementCap(player),
    res = gearResonance(player);
  const view = preview(player, slot, !!plan);
  const balance = Math.floor(resourceUnits(player.resources.spiritStone));
  const material = plan && getItemConfig(plan.materialId),
    stock = plan ? countUnlockedItem(player, plan.materialId) : 0;
  const shortage =
    plan &&
    (stock < plan.materialCount ? material?.name + '不足' : balance < plan.spiritStone ? '灵石不足' : '');
  const locked = !item
    ? '请选择已穿戴的装备'
    : !cap
      ? '筑基后期开启'
      : level >= max
        ? '强化圆满'
        : !plan
          ? '已达本期上限'
          : '';
  const action = locked || shortage || (breakthrough ? '强化突破' : '强化');
  const newBonus = view && view.res.bonus > res.bonus;
  const hint = !item
    ? '先在内视穿戴装备'
    : !plan
      ? opensAfter(level)
      : shortage && stock < 1
        ? level < 5
          ? '前往煞海浮林或祈仙阶'
          : level < 10
            ? '前往浮世山谷或祈仙阶'
            : '元婴两境三、六层自选，亦可在祈仙阶购买'
        : '失败不掉级，每败提升 ' + SECRET_REALM_DAILY.enhancePity + ' 个百分点，成功重置';

  async function attempt() {
    if (!plan || !item || busy || flight.current || shortage) return;
    flight.current = true;
    setPending(true);
    notice('');
    const quote = { instanceId: item.instanceId, level, serial: player.enhancementSerial ?? 0 };
    try {
      const result = await confirmProgressionAction(() =>
        useGameStore.getState().growthAction({ type: 'enhance', slot, quote }),
      );
      const receipt = result.response?.actionResults.at(-1);
      if (
        !result.confirmed ||
        !receipt ||
        typeof receipt !== 'object' ||
        !('slot' in receipt) ||
        receipt.slot !== slot ||
        !('success' in receipt) ||
        !('level' in receipt) ||
        receipt.level !== (receipt.success ? nextLevel : level)
      ) {
        notice(result.feedback.message || '未取得本次强化回执');
        return;
      }
      const success = receipt.success === true;
      const list: Ceremony[] = [
        {
          kind: success ? (breakthrough ? 'breakthrough' : 'success') : 'fail',
          level: nextLevel,
          nodes: [slots.indexOf(slot)],
          headline: stage.name + ' · 突破',
          subline: cfg?.name + '  +' + nextLevel + ' · 单件 +' + percent(nextLevel) + '%',
        },
      ];
      if (success && 'awakened' in receipt && Array.isArray(receipt.awakened)) {
        for (const group of ['three', 'six'] as const) {
          if (!receipt.awakened.includes(group)) continue;
          const nodes = slots.flatMap((s, i) =>
            (s === slot ? nextLevel : (player.equipmentSlots[s]?.enhanceLevel ?? 0)) >= nextLevel ? [i] : [],
          );
          list.push({
            kind: group,
            level: nextLevel,
            nodes,
            headline: group === 'three' ? '三器共鸣' : '六器共鸣',
            subline: '共鸣合计 +' + view!.res.bonus + '%',
          });
        }
      }
      setQueue(list);
      notice(
        success
          ? cfg?.name + ' 强化至 +' + nextLevel + (newBonus ? ' · 共鸣 +' + view!.res.bonus + '%' : '')
          : '强化未成 · 等级不变，下次成功率 ' +
              Math.min(100, plan.successRate + SECRET_REALM_DAILY.enhancePity) +
              '%',
      );
    } catch {
      notice('强化回执暂未送达，请稍后再试');
    } finally {
      flight.current = false;
      setPending(false);
    }
  }
  return (
    <>
      <ScrollModal
        open
        scene
        className="res-modal"
        title="六器共鸣"
        closePosition="top-right"
        onClose={close}
      >
        <div className="res-layout">
          <section className="res-scene" aria-label="六器阵盘" data-phase={scene?.kind}>
            <img className="res-prepare" src="/assets/enhance/bloom.webp" alt="" />
            <div className="res-field">
              <div className="res-wheel" style={{ '--aura': tone(level) } as CSSProperties}>
                <img className="res-dial" src="/assets/enhance/wheel.webp" alt="" />
                <div className="res-core">{cfg ? <img src={cfg.icon} alt="" /> : <span>空位</span>}</div>
                {slots.map((id, i) => {
                  const gear = player.equipmentSlots[id],
                    data = SKILL_CONFIG.equipmentSlots.find((s) => s.id === id)!;
                  const [x, y] = point(i),
                    rank = gear?.enhanceLevel ?? 0;
                  return (
                    <GameButton
                      skin="custom"
                      key={id}
                      className="res-seat"
                      aria-label={data.name + (gear ? ' +' + rank : ' 未穿戴')}
                      aria-pressed={slot === id}
                      disabled={busy}
                      data-empty={!gear}
                      style={{ left: 50 + x + '%', top: 50 + y + '%', '--aura': tone(rank) } as CSSProperties}
                      onClick={() => {
                        select(id);
                        notice('');
                      }}
                    >
                      <img alt="" src={gear ? getItemConfig(gear.itemId)?.icon : data.icon} />
                      <span>{gear ? '+' + rank : data.name}</span>
                    </GameButton>
                  );
                })}
                {scene && <ResonanceEffect key={scene.kind} scene={scene} finish={finish} />}
              </div>
            </div>
            <GameButton
              skin="custom"
              className="res-summary"
              disabled={busy}
              aria-label="查看共鸣谱"
              onClick={() => showGuide(true)}
            >
              <span>
                三器 <b>+{res.three.level}</b>
              </span>
              <span>
                六器 <b>+{res.six.level}</b>
              </span>
              <strong>
                共鸣 +{res.bonus}%{newBonus && <i> → +{view.res.bonus}%</i>}　›
              </strong>
            </GameButton>
          </section>
          <section className="res-detail" aria-label="装备强化">
            <header>
              <h3>
                {cfg?.name ?? '尚未穿戴'}{' '}
                {item && (
                  <b>
                    +{level}
                    {plan && <> → +{nextLevel}</>}
                  </b>
                )}
              </h3>
              <div>
                {item && (
                  <span>
                    {stage.name} · 单件 +{percent(level)}%{plan && ' → +' + percent(nextLevel) + '%'}
                  </span>
                )}
                <span>
                  {cap
                    ? formatRealmNode({
                        realmId: player.realm.realmId,
                        periodIndex: player.realm.periodIndex,
                      }) +
                      '上限 +' +
                      cap
                    : '筑基后期开启'}
                </span>
              </div>
            </header>
            <div className="res-stats">
              <h4>
                人物属性{' '}
                <strong>
                  {newBonus
                    ? '共鸣 +' + res.bonus + '% → +' + view.res.bonus + '%'
                    : plan
                      ? '强化后'
                      : '当前'}
                </strong>
              </h4>
              <div className="res-values" data-count={view?.stats.length ?? 0}>
                {view?.stats.map(({ id, name, percent }) => (
                  <div key={id}>
                    <span>{name}</span>
                    <span>
                      {formatAttribute(view.current[id], false)}
                      {percent ? '%' : ''}
                      {plan && (
                        <>
                          {' '}
                          →{' '}
                          <b>
                            {formatAttribute(view.after[id], false)}
                            {percent ? '%' : ''}
                          </b>
                        </>
                      )}
                    </span>
                  </div>
                ))}
                {!item && <p>此处尚无装备</p>}
              </div>
            </div>
            <div className="res-fees">
              {material && plan ? (
                <>
                  <div>
                    <span data-low={stock < plan.materialCount}>
                      <img alt="" src={material.icon} />
                      {material.name}　{stock} / {plan.materialCount}
                    </span>
                    <span data-low={balance < plan.spiritStone}>
                      灵石　{plan.spiritStone.toLocaleString('zh-CN')}
                    </span>
                  </div>
                  <div>
                    <span>
                      成功率 <b>{plan.successRate}%</b>
                    </span>
                    <span>
                      基础 {plan.baseRate}%　连败 {plan.failures} 次
                    </span>
                  </div>
                </>
              ) : (
                <p>{item ? opensAfter(level) : '穿戴后可在此强化'}</p>
              )}
            </div>
            <GameButton
              skin="custom"
              className="res-action"
              onClick={() => void attempt()}
              disabled={busy || !!locked || !!shortage}
              data-break={breakthrough}
            >
              {pending
                ? '凝聚灵力…'
                : scene
                  ? scene.kind === 'fail'
                    ? '强化未成'
                    : scene.kind === 'success'
                      ? '强化成功'
                      : scene.headline
                  : action}
            </GameButton>
            <small role="status" className="res-notice">
              {message || (!plan && item ? '换上 +0 新装时自动继承强化' : hint)}
            </small>
          </section>
        </div>
      </ScrollModal>
      {guide && <ResonanceGuide player={player} close={() => showGuide(false)} />}
    </>
  );
}
