import { GameButton } from '../game/GameButton';
import { ActionNotice, useActionNotice } from '../game/ActionNotice';
import { AttributeNumber } from '../game/AttributeNumber';
import { AttributeBonuses, SoulRatio } from '../game/EquipmentAttributes';
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { getEquipmentStatContribution, getGearConfig, getItemConfig, SKILL_CONFIG, unequipGear, type EquipmentSlot, type PlayerState } from '@xianxia/shared';
import { previewInventoryEquip, qualityName, slotName } from '../../lib/inventoryPresentation';
import { settledLocalAction, useGameStore } from '../../stores/gameStore';
import { syncClient } from '../../services/syncClient';
import { GearArt, GearName, NeishiDialog } from './NeishiPrimitives';

const equipmentError = (reason: string) => reason === 'enhancement_inherit_conflict'
  ? '新旧装备均已强化，无法继承'
  : reason === 'inventory_full' ? '纳戒已满，无法卸下' : '当前装备状态无法操作';

function quote(player: PlayerState, id: number | null, slot: EquipmentSlot) {
  const entry = player.inventory.find((item) => item.instanceId === id && getGearConfig(item.itemId)?.slot === slot);
  const preview = entry && previewInventoryEquip(player, entry);
  return entry && preview ? { entry, preview, signature: JSON.stringify([entry, preview.equipped, preview.equip.reason, preview.before, preview.after]) } : null;
}

export function EquipmentCompareDrawer({ player, slot, initialId, close, onEnhance, onNotice }: {
  player: PlayerState; slot: EquipmentSlot; initialId?: number | null; close: () => void; onEnhance:()=>void; onNotice: (value: string) => void;
}) {
  const visitBag = useGameStore((s) => s.visitGearBag);
  const skill = useGameStore((s) => s.skillAction);
  const candidates = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const list = candidates.current;
    const selected = list?.querySelector<HTMLElement>('[aria-pressed=true]');
    if (list && selected) list.scrollTop = selected.getBoundingClientRect().top - list.getBoundingClientRect().top;
  }, [initialId]);
  const [id, setId] = useState(initialId ?? null);
  const [signature, setSignature] = useState(() => quote(player, initialId ?? null, slot)?.signature ?? '');
  const [notice, setNotice] = useActionNotice(initialId && !quote(player, initialId, slot) ? '原选装备已不在纳戒，请重新选择。' : '');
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
    if (event.defaultPrevented || event.nativeEvent.isComposing || !['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(event.key)) return;
    const nodes = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button[data-candidate]')];
    if (!nodes.length) return;
    event.preventDefault();
    const index = nodes.indexOf(document.activeElement as HTMLButtonElement);
    const next = nodes[Math.max(0, Math.min(nodes.length-1, index + (['ArrowUp','ArrowLeft'].includes(event.key) ? -1 : 1)))];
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
  const rows = SKILL_CONFIG.statMeta.filter(({id:key}) => (before && after && Math.abs(after[key] - before[key]) > 1e-9));
  const candidate = current && {...current.entry, enhanceLevel: current.preview.equip.ok ? current.preview.inheritedLevel : current.entry.enhanceLevel};
  const delta = before && after ? after.power - before.power : 0;
  return <NeishiDialog title={`更换${slotName(slot)}`}
    className="ns-compare" close={close}>
    <div className="ns-compare-grid">
      <section className="ns-candidates">
        <header><h3>候选装备 · {options.length}</h3>
          <GameButton skin="link" fit className="ns-link" type="button" aria-label="前往纳戒查看本部位 ›" onClick={() => visitBag(slot,id)}>纳戒 ›</GameButton>
        </header>
        <div ref={candidates} className="ns-candidate-scroll" onKeyDown={arrow}>
          {options.map((entry) => {
            return <GameButton skin="custom" type="button" key={entry.instanceId} data-candidate={entry.instanceId}
              aria-label={`比较${getItemConfig(entry.itemId)!.name} #${entry.instanceId}`} aria-pressed={id === entry.instanceId}
              onClick={() => select(entry.instanceId)}>
              <span className="ns-candidate-art"><GearArt entry={entry} thumbnail /></span>
              <span><GearName entry={entry} /><small>#{entry.instanceId} · {qualityName(getItemConfig(entry.itemId)!.quality)} {entry.locked && '· 锁定'}</small></span>
            </GameButton>;
          })}
          {!options.length && <p>纳戒中暂无同部位装备。</p>}
        </div>
      </section>
      <section className="ns-compare-result">
        <div className="ns-compare-scroll">
          <div className="ns-current-next">
            {[equipped, candidate].map((item,i) => <div key={i}>
              <small>{i ? '候选' : '已穿戴'}</small>
              {item ? <>
                <GearName entry={item} />
                {item.soulMix&&<SoulRatio mix={item.soulMix}/>}
                <AttributeBonuses bonuses={getEquipmentStatContribution(item.itemId,item.enhanceLevel,item.forgedRolls, item.soulMix).total}/>
              </> : <p>{i ? '请选择装备' : '尚未穿戴'}</p>}
            </div>)}
          </div>
          {equipped && <GameButton skin="link" fit className="ns-link ns-enhance-link" onClick={onEnhance}>强化此器</GameButton>}
          {equipped && <GameButton skin="link" fit className="ns-link" type="button" disabled={!unequip?.ok} onClick={async () => {
            const result = await settledLocalAction(skill({type:'unequip',slot}));
            setNotice(result.message);
          }}>卸下装备</GameButton>}
          {unequip && !unequip.ok && <p className="ns-warning">{equipmentError(unequip.reason)}</p>}
          {current ? <>
            {current.entry.locked && current.preview.equip.ok && <span className="ns-subtle">锁定 · 可穿戴</span>}
            {before && after ? <>
              <div className="ns-power-change" data-delta={Math.sign(delta)}>
                战力{delta === 0 ? '不变' : delta > 0 ? '提升' : '降低'} {delta !== 0 && <AttributeNumber value={delta} signed compact={false}/>}
              </div>
              {rows.length > 0 && <table><thead><tr><th>属性</th><th>当前</th><th>换后</th><th>变化</th></tr></thead>
                <tbody>{rows.map(({id:key,name,percent}) => <tr key={key}><th scope="row">{key === 'crit' ? '暴击几率' : name}</th>
                  <td><AttributeNumber value={before[key]} suffix={percent ? '%' : ''} /></td>
                  <td><AttributeNumber value={after[key]} suffix={percent ? '%' : ''} /></td>
                  <td data-delta={Math.sign(after[key]-before[key])}><AttributeNumber value={after[key]-before[key]} signed suffix={percent ? '%' : ''} /></td></tr>)}</tbody>
              </table>}
              {equipped && equipped.enhanceLevel > 0 && <p>新装备继承 +{current.preview.inheritedLevel}，旧装备归零入戒。</p>}
            </> : <p className="ns-warning">{equipmentError(current.preview.equip.reason ?? '')}</p>}
          </> : <p className="ns-subtle">点选候选装备可对比属性和战力。</p>}
          <ActionNotice message={notice}/>
          {stale && <p className="ns-warning" role="alert">候选或属性已变化，请{current ? '重新点选该装备复核' : '选择仍在纳戒的装备'}。</p>}

        </div>
        <GameButton skin="primary" fit className="ns-primary" type="button" disabled={stale || !current?.preview.equip.ok || syncClient.getSnapshot().busy}
          onClick={submit}>{current ? `换上${getItemConfig(current.entry.itemId)!.name}` : '请选择候选装备'}</GameButton>
      </section>
    </div>
  </NeishiDialog>;
}
