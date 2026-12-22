import { useState } from 'react';
import {
  PET_BATCH_LIMIT, PET_V3, getItemConfig, petForm, queryPetOffer, unboundPetSpecies,
  type InventoryEntry, type PetAction, type PlayerState,
} from '@xianxia/shared';
import { petReason } from '../../lib/petPresentation';
import { GameButton, ScrollModal, SealButton } from '../game';
import { ConfirmButton } from '../game/ConfirmButton';
import { GameInput } from '../game/GameInput';

const [minWisps, maxWisps] = PET_V3.dissolveRanges[0];
const range = (n: number) => `${n * minWisps}～${n * maxWisps} 缕`;
type Props = {
  player: PlayerState;
  blocked: boolean;
  submit: (action: PetAction) => void;
};

export function UnboundPetActions({ entry, player, blocked, submit, onDissolve }: Props & {
  entry: InventoryEntry;
  onDissolve: () => void;
}) {
  const bind = queryPetOffer(player, { type: 'v3Bind', instanceId: entry.instanceId });
  return <section className="ring-pet-bond" aria-label="灵兽认主">
    <p>灵兽苑 {bind.plan.capacity.used}/{bind.plan.capacity.maximum} · 解灵每只可得 {range(1)}同类精血</p>
    {!bind.count && <p role="status">{petReason(bind.stopReason)}</p>}
    <div>
      <SealButton disabled={blocked || !bind.count} onClick={() => submit(bind.action)}>认主</SealButton>
      <SealButton variant="ink" disabled={blocked || entry.locked} onClick={onDissolve}>解灵</SealButton>
    </div>
  </section>;
}

export function DissolveUnboundDialog({ player, blocked, submit, initialId, close }: Props & {
  initialId: number | null;
  close: () => void;
}) {
  const rows = player.inventory.filter(entry => unboundPetSpecies(entry.itemId));
  const [counts, setCounts] = useState<Record<number, number>>(() => initialId ? { [initialId]: 1 } : {});
  const stacks = Object.entries(counts).filter(([, n]) => n > 0)
    .map(([id, quantity]) => ({ instanceId: Number(id), quantity }));
  const total = stacks.reduce((sum, row) => sum + row.quantity, 0);
  const offer = total && total <= PET_BATCH_LIMIT
    ? queryPetOffer(player, {type: 'v3DissolveUnbound', stacks}) : null;
  const available = rows.reduce((sum, e) => sum + (e.locked ? 0 : e.quantity), 0);
  const limit = Math.min(PET_BATCH_LIMIT, available);
  const selectAll = () => {
    let left = limit;
    const all: Record<number, number> = {};
    for (const row of rows) {
      if (row.locked) continue;
      all[row.instanceId] = Math.min(row.quantity, left);
      left -= all[row.instanceId];
    }
    setCounts(all);
  };
  return <ScrollModal scrollBody open title="批量解灵" onClose={close} focusTitle closePosition="top-right"
    footer={<div className="ring-pet-footer">
      <p role="status">{offer && !offer.count ? petReason(offer.stopReason) :
        total ? `已选 ${total} 只 · 可得 ${range(total)}精血` : '请选择未认主的灵兽'}</p>
      <div>
        <GameButton skin="secondary" disabled={blocked} onClick={close}>取消</GameButton>
        <ConfirmButton skin="danger" risk="permanent" resetKey={offer?.action.petQuote ?? ''}
          disabled={blocked || !offer?.count} onClick={() => offer && submit(offer.action)}>确认解灵</ConfirmButton>
      </div>
    </div>}>
    <div className="ring-pet-list">
      <div className="ring-pet-head">
        <p>每只得 {range(1)}同类精血<br/>解灵后不可找回</p>
        <GameButton skin="link" fit disabled={blocked || !limit}
          onClick={() => total === limit ? setCounts({}) : selectAll()}>
          {limit && total === limit ? '清空选择' : `${available > limit ? '选满' : '全选'} ${limit} 只`}
        </GameButton>
      </div>
      {rows.map(entry => {
        const {instanceId, itemId, locked, quantity} = entry;
        const name = petForm(unboundPetSpecies(itemId)!, 1).formName;
        const n = counts[instanceId] ?? 0;
        const max = Math.min(quantity, PET_BATCH_LIMIT - total + n);
        const change = (value: number) => {
          if (Number.isSafeInteger(value)) setCounts({ ...counts, [instanceId]: Math.min(max, Math.max(0, value)) });
        };
        return <div key={instanceId} className="ring-pet-row" data-chosen={n > 0}>
          <button type="button" className="ring-pet-pick" disabled={blocked || locked || !max}
            aria-pressed={n > 0} onClick={() => change(n ? 0 : max)}>
            <img src={getItemConfig(itemId)!.icon} alt="" width="54" height="54" />
            <span>{name} × {quantity}<small>{locked ? '已锁定' : n ? range(n) : '未认主'}</small></span>
          </button>
          <div className="ring-pet-count">
            <GameButton skin="secondary" fit aria-label={'减少' + name} disabled={blocked || locked || !n} onClick={() => change(n - 1)}>−</GameButton>
            <GameInput type="number" aria-label={name + '解灵数量'} min={0} max={max} inputMode="numeric"
              disabled={blocked || locked || !max} placeholder="0" value={n || ''} onChange={event => change(Number(event.target.value))}/>
            <GameButton skin="secondary" fit aria-label={'增加' + name} disabled={blocked || locked || n >= max} onClick={() => change(n + 1)}>＋</GameButton>
          </div>
        </div>;
      })}
    </div>
  </ScrollModal>;
}
