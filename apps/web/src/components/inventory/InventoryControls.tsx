import { inventoryCategories, inventoryPlacement, type InventoryCategory } from '../../lib/inventoryCategories';
import { ConfirmButton } from '../game/ConfirmButton';
import { GameChoice, GameSelect } from '../game/GameFields';
import { GameButton } from '../game/GameButton';
import { useState } from 'react';
import {
  ITEM_QUALITY_IDS, SKILL_CONFIG, ITEMS, REALM_GRADES, resourceUnits,
  type InventoryEntry,
} from '@xianxia/shared';
import { GradeBadge, ManualTierBadge, ItemName, ItemGrade, GameNumber, ScrollModal, SealButton } from '../game';
import {
  emptyFilters, filterInventory, qualityName, slotName, manualTierOrder,
  type InventoryFilters, type SalePreview,
} from '../../lib/inventoryPresentation';

export function InventoryCategories({ entries, category, onCategory }: {
  entries: readonly InventoryEntry[];
  category: InventoryCategory;
  onCategory: (category: InventoryCategory) => void;
}) {
  const counts = new Map<InventoryCategory, number>();
  for (const entry of entries) {
    const id = inventoryPlacement(entry.itemId)?.category;
    if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return (
    <nav className="inventory-categories" aria-label="纳戒分类">
      {inventoryCategories.map(({ id, name, icon }) => (
        <GameButton skin="custom" type="button" key={id} onClick={() => onCategory(id)} aria-pressed={category === id}>
          <img src={icon} alt="" width="30" height="30" />
          <span>{name}</span><GameNumber value={counts.get(id) ?? 0} />
        </GameButton>
      ))}
    </nav>
  );
}

function toggleValue<T>(list: T[], item: T) {
  return list.includes(item) ? list.filter((value) => value !== item) : [...list, item];
}
export function InventoryFilterDialog({ filters, apply, close, entries, category, query }: {
  filters: InventoryFilters;
  apply: (filters: InventoryFilters) => void;
  close: () => void;
  entries: readonly InventoryEntry[];
  category: InventoryCategory;
  query: string;
}) {
  const [draft, setDraft] = useState(filters);
  return (
    <ScrollModal scrollBody open title="筛选藏物" onClose={close} closeLabel="取消筛选" className="inventory-dialog" focusTitle>
      <div className="inventory-filter-fields">
        {category === 'equipment' && (
          <label className="inventory-filter-slot">
            部位
            <GameSelect aria-label="部位" value={draft.slot}
              onChange={v => {
                const slot = SKILL_CONFIG.equipmentSlots.find(entry => entry.id === v);
                setDraft({ ...draft, slot: slot?.id ?? '' });
              }}
              options={[{value: '', label: '全部部位'}, ...SKILL_CONFIG.equipmentSlots.map(({id}) => ({value:id, label:slotName(id) ?? id}))]} />
          </label>
        )}
        {category === 'manual' ? <fieldset><legend>功法阶位</legend>
          {manualTierOrder.map((tier) => <label key={tier}>
            <GameChoice type="checkbox" checked={draft.manualTiers?.includes(tier) ?? false}
              onChange={() => setDraft({ ...draft, manualTiers: toggleValue(draft.manualTiers ?? [], tier) })} />
            <ManualTierBadge tier={tier} />
          </label>)}
        </fieldset> : <><fieldset><legend>品级</legend>
          {[...REALM_GRADES.map((entry) => entry.grade), null]
            .filter((grade) => ITEMS.some((item) => inventoryPlacement(item.id)?.category === category && item.realmGrade === grade))
            .map((grade) => <label key={grade ?? 'general'}>
              <GameChoice type="checkbox" checked={draft.grades.includes(grade)}
                onChange={() => setDraft({ ...draft, grades: toggleValue(draft.grades, grade) })} />
              <GradeBadge grade={grade} />
            </label>)}
        </fieldset>
        <fieldset><legend>品质</legend>
          {ITEM_QUALITY_IDS.map((id) => (
            <label key={id}><GameChoice type="checkbox" checked={draft.qualities.includes(id)}
              onChange={() => setDraft({ ...draft, qualities: toggleValue(draft.qualities, id) })} />
              <span>{qualityName(id)}</span>
            </label>
          ))}
        </fieldset></>}
        <fieldset><legend>锁定状态</legend>
          {(['locked', 'unlocked'] as const).map((id) => (
            <label key={id}><GameChoice type="checkbox" checked={draft.locks.includes(id)}
              onChange={() => setDraft({ ...draft, locks: toggleValue(draft.locks, id) })} />
              {id === 'locked' ? '已锁定' : '未锁定'}
            </label>
          ))}
        </fieldset>
        {category === 'equipment' && (
          <fieldset><legend>强化状态</legend>
            {(['enhanced', 'plain'] as const).map((id) => (
              <label key={id}><GameChoice type="checkbox" checked={draft.enhancements.includes(id)}
                onChange={() => setDraft({ ...draft, enhancements: toggleValue(draft.enhancements, id) })} />
                {id === 'enhanced' ? '已强化' : '未强化'}
              </label>
            ))}
          </fieldset>
        )}
      </div>
      <footer className="inventory-dialog-actions">
        <span aria-live="polite">符合条件 <GameNumber value={filterInventory(entries, category, query, draft).length} suffix=" 条" /></span>
        <SealButton variant="ink" onClick={() => setDraft(emptyFilters)}>重置条件</SealButton>
        <SealButton onClick={() => apply(draft)}>应用筛选</SealButton>
      </footer>
    </ScrollModal>
  );
}

export function InventorySaleDialog({ preview, condition, outdated, busy, retry, remove, close, confirm }: {
  preview: SalePreview;
  condition: string;
  outdated: boolean;
  busy: boolean;
  retry?: () => void;
  remove: (id: number) => void;
  close: () => void;
  confirm: () => void;
}) {
  return (
    <ScrollModal scrollBody open title="出售装备 · 请核对" onClose={close} closeLabel="返回调整" className="inventory-dialog" focusTitle
      footer={<footer className="inventory-dialog-actions">
        <strong>共 {preview.detail.soldCount} 件 · <GameNumber value={resourceUnits(preview.detail.spiritStoneMicro)} suffix=" 灵石" /></strong>
        {retry && !outdated ? <SealButton variant="ink" onClick={retry}>重新同步</SealButton> :
          <ConfirmButton risk="change" resetKey={preview.rows.map(r => r.instanceId).join(',')} variant="cinnabar" disabled={outdated || busy} onClick={confirm}>确认出售</ConfirmButton>}
      </footer>}>
      <p className="inventory-hint">仅出售下列装备实例。装备及其专属属性将永久移除，无法赎回，仅获得所列灵石。当前条件 · {condition}</p>
      <ul className="inventory-review-list" aria-label="待售装备实例">
        {preview.rows.map(({ instanceId, itemId, name, price }) => (
          <li key={instanceId}>
            <span><ItemName itemId={itemId} /> <ItemGrade itemId={itemId} /> <small>#{instanceId}</small></span>
            <GameNumber value={price} suffix=" 灵石" />
            <GameButton skin="link" fit type="button" className="inventory-text-button" aria-label={`移出 ${name} #${instanceId}`} disabled={outdated} onClick={() => remove(instanceId)}>移出</GameButton>
          </li>
        ))}
      </ul>
      {outdated ? (
        <p role="alert" className="inventory-alert">清单中的藏物或结算条件已变化。本次确认已失效，请返回后重新选择、复核。</p>
      ) : retry ? (
        <p role="alert" className="inventory-alert">上次结算尚未完成。请先同步，再确认出售。</p>
      ) : (
        <p className="inventory-hint">如有想保留的装备，请先移出清单。</p>
      )}
    </ScrollModal>
  );
}
