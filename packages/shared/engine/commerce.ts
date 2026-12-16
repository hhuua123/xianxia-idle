import { RENOWN, RENOWN_RANKS } from '../config/renown';
import { fateOffer, validFateLedger } from './qixianConfig';
import { caveV2Capacity } from './qiV2';
import { validPurchaseQuantity } from './purchase';
import { CULTIVATION_SOURCE_PAUSED, isInsightPillPaused } from './cultivationPolicy';
import type { CommerceState, PlayerState } from '../types/player';
import type { BattleSeed, BattleResult } from '../types/combat';
import { COMMERCE_CONFIG } from './commerceConfig';
import { unitsToMicros } from './precision';
import { clonePlayerState } from './state';
import { isValidRngKeyPart } from './prng';
import { validLoadoutState } from './skill';
import { createPlayerTeam } from './stats';
import { runTeamBattle } from './combatEngine';
import { BATTLE_FORMATIONS, createEnemyUnit } from './battleFormations';
import { addItem } from './inventory';
import { rejectAction, succeedAction, type GameActionResult } from './action';

export function validCommerceState(value: unknown): value is CommerceState {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const { unlockedFloor, bribedGate, defeatedGolems } = value as CommerceState;
  if (
    !validFateLedger((value as CommerceState).qixian) ||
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
  const report = runTeamBattle({ allies: createPlayerTeam(state), enemies }, seed);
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
  const price=state.reputation>=RENOWN_RANKS[1].at
    ? Math.max(1,Math.ceil(good.price*RENOWN.discountPercent/100)) : good.price;
  return {
    ...good, price, originalPrice:good.price,
    unlocked,
    paused,
    affordable: !paused && unlocked && state.resources.spiritStone >= unitsToMicros(price),
  };
}

export function buyCommerceItem(
  state: PlayerState,
  locationOrFloorId: string,
  itemId: string,
  quantity = 1,
) {
  if (!validCommerceState(state.commerce) || !validWallet(state))
    return rejectAction(state, 'invalid_commerce_state');
  if(locationOrFloorId==='qixian')return buyFateGood(state,itemId,quantity);
  const offer = getCommerceOffer(state, locationOrFloorId, itemId);
  if (!offer) return rejectAction(state, 'unknown_goods');
  if (offer.paused) return rejectAction(state, CULTIVATION_SOURCE_PAUSED);
  if (!offer.unlocked) return rejectAction(state, 'commerce_floor_locked');
  if (!validPurchaseQuantity(quantity)) return rejectAction(state, 'invalid_quantity');
  const total = unitsToMicros(offer.price) * quantity;
  const balance = state.resources.spiritStone;
  if (!offer.affordable || !Number.isSafeInteger(total) || balance < total) return rejectAction(state, 'insufficient_currency');
  const added = addItem(state, itemId, quantity);
  if (!added.ok) return added;
  added.nextState.resources.spiritStone -= total;
  return succeedAction(added.nextState, { itemId, price: offer.price * quantity });
}

function buyFateGood(p:PlayerState,id:string,quantity:number) {
  const offer=fateOffer(p,id);
  if(!offer)return rejectAction(p,'unknown_goods');
  if(!validPurchaseQuantity(quantity))return rejectAction(p,'invalid_quantity');
  if(!offer.available)return rejectAction(p,'qixian_locked');
  if(quantity>offer.remaining)return rejectAction(p,'qixian_limit');
  if(!Number.isSafeInteger(p.immortalFate)||quantity>offer.maximum)return rejectAction(p,'qixian_fate');
  const {good}=offer, price=good.price*quantity, units=good.units*quantity;
  let next=clonePlayerState(p);
  if(good.item){
    const grant=addItem(next,good.item,units);
    if(!grant.ok)return rejectAction(p,grant.reason);
    next=grant.nextState;
  }
  const key=good.resource;
  if(key){
    const amount=unitsToMicros(units);
    let deposit=amount;
    if(key!=='spiritStone' && next.qiV2){
      deposit=Math.min(amount,Math.max(0,caveV2Capacity(next,key)-next.resources[key]));
      const storage=next.qiV2.warehouseEscrow;
      storage[key]+=amount-deposit;
      if(!Number.isSafeInteger(storage[key]))return rejectAction(p,'resource_overflow');
    }
    next.resources[key]+=deposit;
    if(!Number.isSafeInteger(next.resources[key]))return rejectAction(p,'resource_overflow');
  }
  const day=p.stamina.lastResetDayKey;
  const ledger=next.commerce.qixian??{day,daily:{},lifetime:{}};
  if(ledger.day!==day){ledger.day=day;ledger.daily={};}
  const counts=good.lifetime?ledger.lifetime:ledger.daily;
  counts[id]=(counts[id]??0)+quantity;
  next.commerce.qixian=ledger;
  next.immortalFate-=price;
  return succeedAction(next,{itemId:id,price,quantity,units,currency:'immortalFate'});
}
