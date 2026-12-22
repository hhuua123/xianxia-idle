import { PET_SPECIES, PET_V3, countUnlockedItem, getItemConfig, petBloodBought, petBloodWisp, queryPetOffer, type PetCommand, type PetInstance, type PlayerState } from '@xianxia/shared';
import { GameButton } from '../game/GameButton';
import { PurchaseControl } from '../game/PurchaseControl';
import { itemName, petReason } from '../../lib/petPresentation';
import type { PetOffer } from './PetBits';

const BATCH = 64;
const icon = (id: string) => <img className="pv-icon" src={getItemConfig(id)!.icon} alt="" width="64" height="64" />;

/** 吸纳、合成、转化与求购同类精血，一处办完。 */
export function PetBlood({ player, pet, busy, submit }: {
  player: PlayerState; pet: PetInstance; busy: boolean; submit: (offer: PetOffer) => void;
}) {
  const species = pet.speciesId, wisp = petBloodWisp(species), drop = `pet_blood_${species}_drop`;
  const drops = countUnlockedItem(player, drop), wisps = countUnlockedItem(player, wisp);
  const room = pet.bloodStage * 10 - pet.v3!.blood, { price, limit } = PET_V3.bloodShop;
  const absorb = Math.min(BATCH, room, drops), combine = Math.min(BATCH, Math.floor(wisps / 10));
  const send = (command: PetCommand) => submit(queryPetOffer(player, command));
  const buy = queryPetOffer(player, { type: 'v3Buy', itemId: wisp, quantity: 1 });
  const others = PET_SPECIES.filter(s => s !== species && countUnlockedItem(player, petBloodWisp(s)) > 0);
  return <div className="pv-blood">
    <div className="pv-blood-row">{icon(drop)}<span>{itemName(drop)}<small>持有 {drops} 滴{room === 0 ? ' · 当前血脉已满' : ` · 还需 ${room} 滴`}</small></span>
      <GameButton skin="primary" fit type="button" className="pet-btn pet-btn--primary" disabled={busy || absorb < 1}
        onClick={() => send({ type: 'v3Absorb', petId: pet.petId, quantity: absorb })}>{absorb > 1 ? `吸纳 ${absorb} 滴` : '吸纳一滴'}</GameButton></div>
    <div className="pv-blood-row">{icon(wisp)}<span>{itemName(wisp)}<small>持有 {wisps} 缕 · 10 缕合一滴</small></span>
      <GameButton skin="secondary" fit type="button" className="pet-btn" disabled={busy || combine < 1}
        onClick={() => send({ type: 'v3Combine', speciesId: species, quantity: combine })}>{combine > 1 ? `合成 ${combine} 滴` : '合成一滴'}</GameButton></div>
    <div className="pv-blood-row"><span>求购同类精血<small>{price} 灵石一缕 · 今日还可购 {limit - petBloodBought(player.pets)} 缕{!buy.count && ` · ${petReason(buy.stopReason ?? buy.plan.missing[0])}`}</small></span>
      <PurchaseControl source={{ type: 'pet' }} price={price} itemId={wisp} remaining={limit - petBloodBought(player.pets)} disabled={busy || !buy.count}
        submit={quantity => send({ type: 'v3Buy', itemId: wisp, quantity })} /></div>
    {others.length > 0 && <><h3>转化别种精血 <small>{PET_V3.bloodTransmute} 缕换 1 缕，不可换回原数</small></h3>
      {others.map(from => {
        const held = countUnlockedItem(player, petBloodWisp(from)), gain = Math.min(BATCH, Math.floor(held / PET_V3.bloodTransmute));
        return <div className="pv-blood-row" key={from}>{icon(petBloodWisp(from))}<span>{itemName(petBloodWisp(from))}<small>持有 {held} 缕</small></span>
          <GameButton skin="secondary" fit type="button" className="pet-btn" disabled={busy || gain < 1}
            onClick={() => send({ type: 'v3Transmute', from, speciesId: species, quantity: gain })}>{gain ? `${gain * PET_V3.bloodTransmute} 缕换 ${gain} 缕` : '不足 2 缕'}</GameButton></div>;
      })}</>}
    <p className="pet-footnote">历练取胜时有机会得精血，其中一半应和出战灵兽。锁定的精血不会动用。</p>
  </div>;
}
