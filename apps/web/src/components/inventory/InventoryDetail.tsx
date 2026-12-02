import { useState } from 'react';
import {
  BREAKTHROUGH_PILLS, CRAFTING_CONFIG, SKILL_CONFIG, SKILLS, getEquipmentSaleBlock,
  getItemConfig, isInsightPillPaused, type InventoryEntry, type PlayerState,
} from '@xianxia/shared';
import { ItemGrade, ItemGradeFrame, ItemName, GameNumber, SealButton, floatText } from '../game';
import { useGameStore } from '../../stores/gameStore';
import { getInventoryArtwork } from '../../lib/inventoryAssets';
import { previewInventoryEquip, qualityName, slotName } from '../../lib/inventoryPresentation';
import { InventoryLock } from './InventoryLock';

const goodReasons: Record<string, string> = {
  item_locked: '已锁定',
  equipment_sale_enhanced: '已强化',
  equipment_sale_no_price: '无出售价格',
};
export const saleBlockLabel = (reason: string) => goodReasons[reason] ?? '当前不可出售';
const fixed = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 });
const statText = (value: number) => fixed.format(Math.round(value * 100) / 100);
function StatValue({ value, signed = false }: { value: number; signed?: boolean }) {
  const prefix = signed && value > 0 ? '+' : '';
  const rounded = Math.round(value * 100) / 100;
  return Number.isInteger(rounded)
    ? <GameNumber value={rounded} prefix={prefix} />
    : <span title={`${prefix}${value}`}>{prefix}{statText(value)}</span>;
}

function Artwork({ src, fallback }: { src: string; fallback: string }) {
  const [failed, setFailed] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  return unavailable ? <span className="inventory-art-unavailable" aria-hidden="true">藏</span> : (
    <img
      data-inventory-art
      src={failed ? fallback : src}
      alt=""
      onError={() => {
        if (!failed && src !== fallback) setFailed(true);
        else setUnavailable(true);
      }}
    />
  );
}

function GearComparison({ comparison }: { comparison: NonNullable<ReturnType<typeof previewInventoryEquip>> }) {
  const { equipped, gear, equip, before, after, inheritedLevel } = comparison;
  const [allStats, setAllStats] = useState(false);
  const rows = [...SKILL_CONFIG.statMeta, { id: 'power' as const, name: '综合战力', percent: false }];
  const visible = rows.filter((row) => allStats || row.id === 'power' || (after && Math.abs(before[row.id] - after[row.id]) > 1e-8));
  return (
    <section className="inventory-comparison" aria-label="同部位比较">
      <h3>同部位比较 <small>{slotName(gear.slot)}</small></h3>
      <p>当前装备 · {equipped ? <><ItemName itemId={equipped.itemId} /> +{equipped.enhanceLevel}</> : '当前未穿戴'}</p>
      {after ? (
        <>
          <table>
            <thead><tr><th>人物属性</th><th>换装前</th><th>换装后</th><th>变化</th></tr></thead>
            <tbody>
              {visible.map(({ id, name, percent }) => {
                const delta = after[id] - before[id];
                const change = Math.abs(delta) < 1e-8 ? 0 : delta;
                return (
                  <tr key={id}>
                    <th scope="row">{name}</th>
                    <td>{percent ? `${statText(before[id])}%` : <StatValue value={before[id]} />}</td>
                    <td>{percent ? `${statText(after[id])}%` : <StatValue value={after[id]} />}</td>
                    <td data-change={Math.sign(change)}>
                      {change === 0 ? '不变' : percent
                        ? `${change > 0 ? '+' : ''}${statText(change)} 个百分点`
                        : <StatValue value={change} signed />}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {visible.length < rows.length || allStats ? (
            <button type="button" className="inventory-text-button" aria-expanded={allStats} onClick={() => setAllStats(!allStats)}>
              {allStats ? '收起未变化属性' : '查看全部属性'}
            </button>
          ) : null}
          {equipped && equipped.enhanceLevel > 0 && (
            <p className="inventory-hint">新装继承 +{inheritedLevel} 强化，旧装归为 +0 后退回纳戒。</p>
          )}
        </>
      ) : (
        <div className="inventory-alert" role="status">
          {!equip.ok && equip.reason === 'enhancement_inherit_conflict'
            ? '新旧装备均已强化，无法继承。请先卸下当前装备，再决定如何换装。'
            : '当前藏物或装备状态无法换装，请同步后重新查看。'}
        </div>
      )}
    </section>
  );
}

export function InventoryDetail({ entry, player, blocked, onClose, onNotice, onSell, docked, onLearn }: {
  entry: InventoryEntry;
  player: PlayerState;
  blocked: boolean;
  onClose: () => void;
  onNotice: (message: string) => void;
  onSell: () => void;
  docked: boolean;
  onLearn?: (id: string) => void;
}) {
  const skillAction = useGameStore((s) => s.skillAction);
  const growthAction = useGameStore((s) => s.growthAction);
  const lock = useGameStore((s) => s.lockItem);
  const item = getItemConfig(entry.itemId)!;
  const compare = previewInventoryEquip(player, entry);
  const sellBlock = getEquipmentSaleBlock(entry);
  const manual = SKILLS.some((s) => s.manualItemId === item.id);
  const contract = CRAFTING_CONFIG.companions.some((c) => c.contractItemId === item.id);
  const breakthrough = BREAKTHROUGH_PILLS.some((pill) =>
    item.id === pill.id || item.id === pill.id + CRAFTING_CONFIG.patternedSuffix
  );
  const paused = isInsightPillPaused(player, item.id);
  const usablePill = item.category === 'pill' && !breakthrough && !paused;
  const artwork = getInventoryArtwork(item);

  const useItem = () => {
    const result = compare || manual
      ? skillAction({ type: compare ? 'gear' : 'learn', instanceId: entry.instanceId })
      : growthAction({ type: contract ? 'contract' : 'usePill', instanceId: entry.instanceId });
    onNotice(result.message);
    if (result.ok) {
      if (!result.pending) floatText(result.message, 'jade');
      const learnedSkill = manual && SKILLS.find((definition) => definition.manualItemId === item.id);
      if (learnedSkill) onLearn?.(learnedSkill.id);
      onClose();
    }
  };

  return (
    <article className="inventory-detail" aria-label="物品详情">
      <header className="inventory-detail-title">
        <div>
          {docked ? <h2 className="inventory-item-title">
            <ItemName itemId={item.id} />{entry.locked && <InventoryLock />}
          </h2> : null}
          <p><ItemGrade itemId={item.id} /> <span>{qualityName(item.quality)}</span>
            {item.category === 'pill' && <> · {item.id.endsWith(CRAFTING_CONFIG.patternedSuffix) ? '丹纹丹' : '普通丹'}</>}
            {compare && <> · {slotName(compare.gear.slot)} · #{entry.instanceId} · 强化 +{entry.enhanceLevel}</>}
          </p>
        </div>
        {docked && <button type="button" className="inventory-text-button" onClick={onClose}>关闭详情</button>}
      </header>
      <div className="inventory-artwork" data-small-art={artwork === item.icon}>
        <ItemGradeFrame itemId={item.id}><Artwork key={artwork + item.icon} src={artwork} fallback={item.icon} /></ItemGradeFrame>
      </div>
      <p className="inventory-description">{paused ? '悟道丹用途调整中，暂不可服用。已持有的丹药仍保留。' : item.description}</p>
      <p className="inventory-hint">
        持有 <GameNumber value={entry.quantity} />
        {compare && !sellBlock && <> · 单件售价 <GameNumber value={item.sellPrice} suffix=" 灵石" /></>}
        {compare && sellBlock && sellBlock !== 'item_locked' && <> · {saleBlockLabel(sellBlock)}，不会进入出售清单</>}
      </p>
      {item.exclusiveSectId && <p className="inventory-alert">叛离所属宗门时收回专属秘籍，锁定不能免除断承。</p>}
      {breakthrough && <p className="inventory-hint">此丹药可在渡劫准备台选用。</p>}
      {compare && <GearComparison key={entry.instanceId} comparison={compare} />}
      <footer className="inventory-detail-actions">
        {(compare || manual || contract || usablePill) && (
          <SealButton onClick={useItem} disabled={blocked || (compare ? !compare.equip.ok : entry.locked)}>
            {compare ? '穿戴装备' : manual ? '研习秘籍' : contract ? '契约灵兽' : '服用丹药'}
          </SealButton>
        )}
        <SealButton variant="ink" disabled={blocked} onClick={() => {
          const result = lock(entry.instanceId);
          onNotice(result.message);
        }}>{entry.locked ? '解锁物品' : '锁定物品'}</SealButton>
        {compare && !sellBlock && <SealButton variant="ink" disabled={blocked} onClick={onSell}>出售此件</SealButton>}
      </footer>
    </article>
  );
}
