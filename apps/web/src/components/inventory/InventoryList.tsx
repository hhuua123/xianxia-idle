import { GameChoice } from '../game/GameFields';
import { GameButton } from '../game/GameButton';
import { GongfaArtwork } from '../gongfa/GongfaArtwork';
import { AttributeNumber } from '../game/AttributeNumber';
import { getEquipmentStatContribution } from '@xianxia/shared';
import { type Ref } from 'react';
import {
  getEquipmentSaleBlock, getGearConfig, getGongfaByBook, getItemConfig, realmGradeName, SKILL_CONFIG, GONGFA_RULES, type InventoryEntry,
} from '@xianxia/shared';
import { ItemGrade, ItemGradeFrame, ItemName, GameNumber } from '../game';
import { qualityName, slotName } from '../../lib/inventoryPresentation';
import { saleBlockLabel } from './InventoryDetail';
import { InventoryLock } from './InventoryLock';

export function InventoryList({ rows, listRef, activeId, selectedIds, batch, blocked, onView, toggle }: {
  rows: readonly InventoryEntry[];
  listRef: Ref<HTMLDivElement>;
  activeId: number | null;
  selectedIds: ReadonlySet<number>;
  batch: boolean;
  blocked: boolean;
  onView: (id: number) => void;
  toggle: (id: number) => void;
}) {
  return (
    <div className="inventory-list-scroll" ref={listRef}>
      <ul className="inventory-list" aria-label="藏物清单">
        {rows.map((entry) => {
          const item = getItemConfig(entry.itemId)!;
          const manual = getGongfaByBook(item.id);
          const gear = getGearConfig(entry.itemId);
          const saleBlock = gear && getEquipmentSaleBlock(entry);
          const stat = gear && SKILL_CONFIG.statMeta.find(({ id }) => gear.statBonuses[id]);
          return (
            <li key={entry.instanceId} data-active={entry.instanceId === activeId} data-instance-id={entry.instanceId}>
              {batch && (
                <GameChoice
                  type="checkbox"
                  aria-label={`勾选 ${item.name} #${entry.instanceId}`}
                  checked={selectedIds.has(entry.instanceId)}
                  disabled={!!saleBlock || blocked}
                  onChange={() => toggle(entry.instanceId)}
                />
              )}
              <GameButton skin="custom" type="button" className="inventory-row" aria-label={`查看${item.name}`}
                aria-description={entry.locked ? '已锁定' : undefined}
                aria-current={entry.instanceId === activeId ? 'true' : undefined}
                onClick={() => onView(entry.instanceId)}>
                <ItemGradeFrame itemId={item.id} className="inventory-thumbnail">
                  {manual ? <GongfaArtwork skillId={manual.id} size="thumb" width="40" height="40" loading="lazy" />
                    : <img src={item.icon} alt="" width="40" height="40" loading="lazy" />}
                </ItemGradeFrame>
                <span className="inventory-row-name">
                  <span className="inventory-name-line">
                    <strong title={`${item.name} · ${item.manualTier ? GONGFA_RULES.tiers[item.manualTier].name : realmGradeName(item.realmGrade)}`}><ItemName itemId={item.id} /></strong>
                    {entry.locked && <InventoryLock decorative />}
                  </span>
                  {gear && <small>{slotName(gear.slot)} · #{entry.instanceId}</small>}
                </span>
                <span className="inventory-row-quality"><ItemGrade itemId={item.id} />{!item.manualTier && <small>{qualityName(item.quality)}</small>}</span>
                {stat ? (
                  <span className="inventory-row-stat">{stat.id === 'crit' ? '暴击几率' : stat.name} <AttributeNumber value={getEquipmentStatContribution(item.id, entry.enhanceLevel, entry.forgedRolls, entry.soulMix).total[stat.id]!} signed suffix={stat.percent ? '%' : ''} /></span>
                ) : null}
                <span className="inventory-row-state">
                  {entry.enhanceLevel > 0
                      ? <span>强化 +{entry.enhanceLevel}</span>
                      : saleBlock && saleBlock !== 'item_locked'
                        ? <span>{saleBlockLabel(saleBlock)}</span>
                        : !gear && <GameNumber value={entry.quantity} prefix="×" />}
                </span>
              </GameButton>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
