import {
  applyDailyStaminaReset, createInitialPlayerState, createPetAction, executePetAction,
  getMapDayKey, getRealmConfig, joinSect, type PetCommand, type PlayerState,
} from '@xianxia/shared';

/** Explicit isolated sample. Callers decide when to display it, and never publish it as a player save. */
export function createPetDevExample(): PlayerState {
  if (!import.meta.env.DEV) throw new Error('灵兽样例仅供开发预览');
  const fresh = applyDailyStaminaReset(createInitialPlayerState(), getMapDayKey(1_800_000_000));
  const state: PlayerState = {...fresh,
    spiritQi: 600,
    realm: {...fresh.realm, realmId:'qi'},
    lifespan: {...fresh.lifespan, base:getRealmConfig('qi').baseLifespan},
  };
  let next = joinSect(state,'qingyun').nextState;
  const setup: PetCommand[] = [
    {type:'starter',speciesId:'wolf'}, {type:'active',petId:1}, {type:'exchangeFeed',realmId:'qi',quantity:2},
  ];
  for (const command of setup) {
    const result = executePetAction(next, createPetAction(next,command));
    if (!result.ok) throw new Error(result.reason);
    next = result.nextState;
  }
  return next;
}
