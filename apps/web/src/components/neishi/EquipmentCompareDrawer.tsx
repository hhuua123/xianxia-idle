import { ActionNotice, useActionNotice } from '../game/ActionNotice';
import { AttributeNumber } from '../game/AttributeNumber';
import { EquipmentAttributes } from '../game/EquipmentAttributes';
import { useState, type KeyboardEvent } from 'react';
import { getGearConfig, getItemConfig, SKILL_CONFIG, unequipGear, type EquipmentSlot, type PlayerState } from '@xianxia/shared';
import { previewInventoryEquip, qualityName, slotName } from '../../lib/inventoryPresentation';
import { settledLocalAction, useGameStore } from '../../stores/gameStore';
import { syncClient } from '../../services/syncClient';
import { GearArt, GearName, ItemBase, NeishiDialog } from './NeishiPrimitives';

const equipmentError = (reason: string) => reason === 'enhancement_inherit_conflict'
  ? '新旧装备均已强化，无法继承'
  : reason === 'inventory_full' ? '纳戒已满，无法卸下' : '当前装备状态无法操作';

function quote(player: PlayerState, id: number | null, slot: EquipmentSlot) {
  const entry = player.inventory.find((item) => item.instanceId === id && getGearConfig(item.itemId)?.slot === slot);
  const preview = entry && previewInventoryEquip(player, entry);
  return entry && preview ? { entry, preview, signature: JSON.stringify([entry, preview.equipped, preview.equip.reason, preview.before, preview.after]) } : null;
}

export function EquipmentCompareDrawer({ player, slot, initialId, close, onNotice }: {
  player: PlayerState; slot: EquipmentSlot; initialId?: number | null; close: () => void; onNotice: (value: string) => void;
}) {
  const visitBag = useGameStore((s) => s.visitGearBag);
  const skill = useGameStore((s) => s.skillAction);
  const [id, setId] = useState(initialId ?? null);
  const [signature, setSignature] = useState(() => quote(player, initialId ?? null, slot)?.signature ?? '');
  const [notice, setNotice] = useActionNotice(initialId && !quote(player, initialId, slot) ? '原选装备已不在纳戒，请重新选择。' : '');
  const [expanded, setExpanded] = useState(false);
  const equipped = player.equipmentSlots[slot];
  const options = player.inventory.filter((item) => getGearConfig(item.itemId)?.slot === slot);
  const current = quote(player, id, slot);
  const stale = !!id && current?.signature !== signature;
  const unequip = equipped && unequipGear(player, slot);
  const select = (next: number) => {
    setId(next);
    setSignature(quote(player,next,slot)?.signature ?? '');
    setNotice('');
  };
  const arrow = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || event.nativeEvent.isComposing || !['ArrowUp','ArrowDown'].includes(event.key)) return;
    const nodes = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button[data-candidate]')];
    if (!nodes.length) return;
    event.preventDefault();
    const index = nodes.indexOf(document.activeElement as HTMLButtonElement);
    const next = nodes[Math.max(0, Math.min(nodes.length-1, index + (event.key === 'ArrowUp' ? -1 : 1)))];
    select(Number(next.dataset.candidate)); next.focus();
  };
  const submit = async () => {
    const fresh = quote(useGameStore.getState().player,id,slot);
    if (!fresh?.preview.equip.ok || fresh.signature !== signature) {
      setNotice('状态已变化，请重新确认候选。'); return;
    }
    const result = await settledLocalAction(skill({type:'gear',instanceId:fresh.entry.instanceId}));
    if (result.ok) { onNotice(result.message); close(); }
    else setNotice(result.message);
  };
  const after = current?.preview.after;
  const before = current?.preview.before;
  const rows = SKILL_CONFIG.statMeta.filter(({id:key}) => expanded || (before && after && Math.abs(after[key] - before[key]) > 1e-9));
  return <NeishiDialog title={`更换${slotName(slot)}`} subtitle={`来自纳戒 · ${slotName(slot)} ${options.length} 件`}
    className="ns-compare" close={close}>
    <div className="ns-compare-grid">
      <section className="ns-candidates">
        <h3>候选装备</h3>
        <div className="ns-candidate-scroll" onKeyDown={arrow}>
          {options.map((entry) => {
            return <button type="button" key={entry.instanceId} data-candidate={entry.instanceId}
              aria-label={`比较${getItemConfig(entry.itemId)!.name} #${entry.instanceId}`} aria-pressed={id === entry.instanceId}
              onClick={() => select(entry.instanceId)}>
              <span className="ns-candidate-art"><GearArt entry={entry} thumbnail /></span>
              <span><GearName entry={entry} /><small>#{entry.instanceId} · {qualityName(getItemConfig(entry.itemId)!.quality)} · <ItemBase entry={entry} /></small></span>
              <small>{entry.locked ? '锁定 · 可试穿' : entry.enhanceLevel > 0 ? '已强化' : '可试穿'}</small>
            </button>;
          })}
          {!options.length && <p>纳戒中暂无同部位装备。</p>}
        </div>
        <p className="ns-subtle">锁定可穿戴，换装后锁定状态保留。</p>
        <button className="ns-link" type="button" onClick={() => visitBag(slot,id)}>前往纳戒查看本部位 ›</button>
      </section>
      <section className="ns-compare-result">
        <div className="ns-compare-scroll">
          <div className="ns-current-next">
            <div><small>已穿戴</small>{equipped ? <GearName entry={equipped} /> : <p>当前未穿戴</p>}</div>
            <div><small>候选</small>{current && <GearName entry={current.entry} />}</div>
          </div>
          {equipped && <button className="ns-link" type="button" disabled={!unequip?.ok} onClick={async () => {
            const result = await settledLocalAction(skill({type:'unequip',slot}));
            setNotice(result.message);
          }}>卸下装备</button>}
          {unequip && !unequip.ok && <p className="ns-warning">{equipmentError(unequip.reason)}</p>}
          {current ? <>
            {current.entry.locked && current.preview.equip.ok && <span className="ns-subtle">锁定 · 可穿戴</span>}
            <div className="ns-compare-art"><GearArt entry={current.entry} /></div>
            <div className="ns-gear-baselines">
              {equipped && <div>当前装备 <EquipmentAttributes itemId={equipped.itemId} level={equipped.enhanceLevel} rolls={equipped.forgedRolls} /></div>}
              <div>{current.preview.equip.ok ? '候选装备 · 换装后' : '候选装备'}
                <EquipmentAttributes itemId={current.entry.itemId} rolls={current.entry.forgedRolls}
                  level={current.preview.equip.ok ? current.preview.inheritedLevel : current.entry.enhanceLevel} />
              </div>
            </div>
            {before && after ? <>
              <h3>穿戴后角色面板</h3>
              <table><thead><tr><th>属性</th><th>当前</th><th>换后</th><th>变化</th></tr></thead>
                <tbody>{rows.map(({id:key,name,percent}) => <tr key={key}><th scope="row">{name}</th>
                  <td><AttributeNumber value={before[key]} suffix={percent ? '%' : ''} /></td>
                  <td><AttributeNumber value={after[key]} suffix={percent ? '%' : ''} /></td>
                  <td data-delta={Math.sign(after[key]-before[key])}>{Math.abs(after[key] - before[key]) <= 1e-9 ? '不变' : <AttributeNumber value={after[key]-before[key]} signed suffix={percent ? ' 个百分点' : ''} />}</td></tr>)}</tbody>
              </table>
              <button type="button" className="ns-link" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? '收起不变属性' : `其余 ${SKILL_CONFIG.statMeta.length-rows.length} 项不变 · 展开`}</button>
              {equipped && equipped.enhanceLevel > 0 && <p>新装备继承 +{current.preview.inheritedLevel}，旧装备归零为 +0 回到纳戒。</p>}
            </> : <p className="ns-warning">{equipmentError(current.preview.equip.reason ?? '')}</p>}
          </> : <p className="ns-subtle">选择候选装备，查看真实属性变化。</p>}
          <ActionNotice message={notice}/>
          {stale && <p className="ns-warning" role="alert">候选或属性已变化，请{current ? '重新点选该装备复核' : '选择仍在纳戒的装备'}。</p>}

        </div>
        <button className="ns-primary" type="button" disabled={stale || !current?.preview.equip.ok || syncClient.getSnapshot().busy}
          onClick={submit}>{current ? `换上${getItemConfig(current.entry.itemId)!.name}` : '请选择候选装备'}</button>
      </section>
    </div>
  </NeishiDialog>;
}
