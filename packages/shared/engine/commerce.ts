import { getLegacyPetContractAvailability } from './petState';
import { CULTIVATION_SOURCE_PAUSED, isInsightPillPaused } from './cultivationPolicy';
import type { CommerceState, PlayerState } from '../types/player';
import type { BattleSeed, BattleResult } from '../types/combat';
import { COMMERCE_CONFIG } from './commerceConfig';
import { unitsToMicros } from './precision';
import { clonePlayerState } from './state';
import { isValidRngKeyPart } from './prng';
import { validLoadoutState } from './skill';
import { createPlayerCombatUnit } from './stats';
import { runTeamBattle } from './combatEngine';
import { BATTLE_FORMATIONS, createEnemyUnit } from './battleFormations';
import { addItem } from './inventory';
import { rejectAction, succeedAction, type GameActionResult } from './action';

export function validCommerceState(value: unknown): value is CommerceState {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const { unlockedFloor, bribedGate, defeatedGolems } = value as CommerceState;
  if (
    !Number.isSafeInteger(unlockedFloor) ||
    unlockedFloor < 0 ||
    unlockedFloor > COMMERCE_CONFIG.floors.length ||
    typeof bribedGate !== 'boolean' ||
    (bribedGate && unlockedFloor === 0) ||
    !Array.isArray(defeatedGolems)
  )
    return false;
  const expected = COMMERCE_CONFIG.floors.slice(bribedGate ? 1 : 0, unlockedFloor);
  return (
    defeatedGolems.length === expected.length &&
    defeatedGolems.every((id, index) => id === expected[index].guard.id)
  );
}

function validWallet(state: PlayerState) {
  return (
    Number.isSafeInteger(state.resources.spiritStone) && state.resources.spiritStone >= 0
  );
}

export function bribeGatekeeper(state: PlayerState) {
  if (!validCommerceState(state.commerce) || !validWallet(state))
    return rejectAction(state, 'invalid_commerce_state');
  if (state.commerce.unlockedFloor !== 0) return rejectAction(state, 'commerce_gate_open');
  const price = COMMERCE_CONFIG.bribeSpiritStones;
  if (state.resources.spiritStone < unitsToMicros(price))
    return rejectAction(state, 'insufficient_currency');
  const next = clonePlayerState(state);
  next.resources.spiritStone -= unitsToMicros(price);
  next.commerce.unlockedFloor = 1;
  next.commerce.bribedGate = true;
  return succeedAction(next, { price, unlockedFloor: 1 });
}

export interface CommerceBattleDetail {
  kind: 'commerce_golem';
  golemId: string;
  won: boolean;
  report: BattleResult;
  unlockedFloor: number;
}

export function challengeCommerceGolem(
  state: PlayerState,
  golemId: string,
  seed: BattleSeed,
): GameActionResult<CommerceBattleDetail> {
  if (!validCommerceState(state.commerce) || !validLoadoutState(state))
    return rejectAction(state, 'invalid_commerce_state');
  if (!seed || !isValidRngKeyPart(seed.keyLow) || !isValidRngKeyPart(seed.keyHigh))
    return rejectAction(state, 'invalid_seed');
  const floor = COMMERCE_CONFIG.floors[state.commerce.unlockedFloor];
  if (!floor || floor.guard.id !== golemId)
    return rejectAction(state, 'commerce_floor_order');
  const { guard } = floor;
  const f = BATTLE_FORMATIONS.commerce;
  const legacyEnemyId = guard.id === 'iron' && floor.id === 'jindan' ? 'commerce/guard/iron' as const : undefined;
  const enemies = [
    createEnemyUnit(guard, 0, { kind: 'puppet', scaleBp: f.leaderScaleBp, legacyEnemyId, portrait: guard.avatar }),
    createEnemyUnit(guard, 1, { kind: 'puppet', scaleBp: f.escortScaleBp, name: `${guard.name}${f.escortSuffix}`, legacyEnemyId, portrait: guard.avatar }),
  ];
  const report = runTeamBattle({ allies: [createPlayerCombatUnit(state)], enemies }, seed);
  const won = report.winner === 'player';
  if (!won)
    return succeedAction(state, {
      kind: 'commerce_golem',
      golemId,
      won,
      report,
      unlockedFloor: state.commerce.unlockedFloor,
    });

  const next = clonePlayerState(state);
  next.commerce.unlockedFloor = floor.level;
  next.commerce.defeatedGolems.push(golemId);
  return succeedAction(next, {
    kind: 'commerce_golem',
    golemId,
    won,
    report,
    unlockedFloor: floor.level,
  });
}

export function getCommerceOffer(
  state: PlayerState,
  locationOrFloorId: string,
  itemId: string,
) {
  const floor = COMMERCE_CONFIG.floors.find(({ id }) => id === locationOrFloorId);
  const shop =
    floor ?? COMMERCE_CONFIG.locations.find(({ id }) => id === locationOrFloorId);
  const good = shop?.goods.find((g) => g.itemId === itemId);
  if (!good) return undefined;
  const unlocked = !floor || floor.level <= state.commerce.unlockedFloor;
  const paused = isInsightPillPaused(state, itemId);
  const legacyContract = getLegacyPetContractAvailability(state, itemId);
  return {
    ...good,
    unlocked,
    paused,
    legacyContract,
    affordable: !paused && legacyContract !== 'historical-only' && unlocked && state.resources.spiritStone >= unitsToMicros(good.price),
  };
}

export function buyCommerceItem(
  state: PlayerState,
  locationOrFloorId: string,
  itemId: string,
) {
  if (!validCommerceState(state.commerce) || !validWallet(state))
    return rejectAction(state, 'invalid_commerce_state');
  if (getLegacyPetContractAvailability(state, itemId) === 'historical-only')
    return rejectAction(state, 'legacy_pet_retired');
  const offer = getCommerceOffer(state, locationOrFloorId, itemId);
  if (!offer) return rejectAction(state, 'unknown_goods');
  if (offer.paused) return rejectAction(state, CULTIVATION_SOURCE_PAUSED);
  if (!offer.unlocked) return rejectAction(state, 'commerce_floor_locked');
  if (!offer.affordable) return rejectAction(state, 'insufficient_currency');
  const added = addItem(state, itemId);
  if (!added.ok) return added;
  added.nextState.resources.spiritStone -= unitsToMicros(offer.price);
  return succeedAction(added.nextState, { itemId, price: offer.price });
}
