import { useState } from 'react';
import {
  getPetYard,
  PET_PAVILION,
  PET_SPECIES,
  pavilionPetPurchases,
  queryPetOffer,
  type PetSpecies,
  type PlayerState,
} from '@xianxia/shared';
import { petReason } from '../../lib/petPresentation';
import { GameButton, ScrollModal } from '../game';
import { PetPortrait } from './PetBits';
import { usePetSubmit } from './usePetSubmit';
import './pavilion-pets.css';

export function PavilionPets({ player }: { player: PlayerState }) {
  const [open, setOpen] = useState(false);
  const [selected, select] = useState<PetSpecies>('wolf');
  const h = usePetSubmit();
  const left = PET_PAVILION.limit - (player.pets ? pavilionPetPurchases(player.pets.day) : 0);
  const price = PET_PAVILION.stones.toLocaleString('zh-CN');
  const yard = getPetYard(player);
  const offer = queryPetOffer(player, { type: 'buyPet', speciesId: selected });
  const name = yard.species.find((s) => s.speciesId === selected)!.formName;
  const receipt = h.state.phase === 'done' && h.state.command === 'buyPet' ? h.state.receipt : null;
  const result =
    h.state.phase === 'unconfirmed'
      ? '正在自动确认购买结果…'
      : h.busy
        ? '正在结算…'
        : h.message ||
          (receipt ? (receipt.stopReason ? petReason(receipt.stopReason) : name + '已收入灵兽袋') : '');
  return (
    <>
      <button className="pavilion-beasts" onClick={() => setOpen(true)} type="button">
        <PetPortrait speciesId="wolf" bloodStage={1} size="thumb" alt="" />
        <span>
          <b>绿品灵兽</b>
          <small>{price} 灵石 / 只</small>
        </span>
        <span>
          今日可购 {left}/{PET_PAVILION.limit}　›
        </span>
      </button>
      <ScrollModal open={open} onClose={() => setOpen(false)} title="万宝主阁一层 · 绿品灵兽" focusTitle>
        <div className="pavilion-pen">
          <p>
            灵兽袋 {yard.owned.length}/{yard.capacity}　 今日可购 {left}/{PET_PAVILION.limit} 只
          </p>
          <div className="pavilion-flock">
            {PET_SPECIES.map((id, i) => (
              <button
                key={id}
                type="button"
                disabled={h.busy}
                aria-pressed={selected === id}
                onClick={() => {
                  select(id);
                  h.dismiss();
                }}
              >
                <PetPortrait speciesId={id} bloodStage={1} size="thumb" alt="" />
                {yard.species[i].formName}
              </button>
            ))}
          </div>
          <p role="status">
            {result || (!offer.count ? petReason(offer.stopReason) : '初生绿品 · 可重复选购')}
          </p>
          <GameButton
            skin="primary"
            fit
            type="button"
            disabled={h.busy || !offer.count}
            onClick={() => h.submit(offer.action)}
          >
            购买{name} · {price} 灵石
          </GameButton>
        </div>
      </ScrollModal>
    </>
  );
}
