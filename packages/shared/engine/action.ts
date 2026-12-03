import { normalizePets } from './petState';
import { legacyCultivationAmount } from './cultivationMoney';
import { wholeCultivationMicro, wholeSpiritStoneMicro } from './numeric';
import type { PlayerState } from '../types/player';
export type GameActionResult<Detail> =
  | { ok: true; nextState: PlayerState; detail: Detail; reason?: never }
  | { ok: false; nextState: PlayerState; reason: string; detail?: never };
export function rejectAction(state: PlayerState, reason: string): GameActionResult<never> {
  return { ok: false, nextState: state, reason };
}
export function succeedAction<Detail>(
  nextState: PlayerState,
  detail: Detail,
): GameActionResult<Detail> {
  return {
    ok: true,
    nextState: normalizePets({
      ...nextState,
      realm: {
        ...nextState.realm,
        cultivationMicro: nextState.numericVersion === 3 ? nextState.realm.cultivationMicro :
          wholeCultivationMicro(legacyCultivationAmount(nextState.realm.cultivationMicro)),
      },
      resources: {
        ...nextState.resources,
        spiritStone: wholeSpiritStoneMicro(nextState.resources.spiritStone),
      },
    }, false),
    detail,
  };
}
