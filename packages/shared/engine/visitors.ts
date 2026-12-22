import {gardenRewardTree} from './garden';
import type { PlayerState } from '../types/player';
import type { BattleResult, BattleSeed } from '../types/combat';
import type { GuestId, VisitIntent, VisitorBook } from '../types/visitors';
import { VISITORS, VISIT_RULES as rules } from '../config/visitors';
import { RENOWN_RANKS, renownRank } from '../config/renown';
import { grantRenown } from './renown';
import { keyedUniform } from './prng';
import { unitsToMicros } from './precision';
import { addItem, occupiedSlots, inventoryCapacity, inventoryRoom, removeItem } from './inventory';
import { createEnemyUnit } from './battleFormations';
import { getRealmBaseAttributes } from './attributeConfig';
import { createPlayerCombatUnit } from './stats';
import { runBattle } from './combatEngine';

export function guestLimit(p: PlayerState) {
  return RENOWN_RANKS[renownRank(p.reputation)].visits;
}
export function todayGuests(p: PlayerState) {
  const book = p.estate?.visitors;
  return book?.day === p.sect.dayIndex ? book : undefined;
}
export function waitingGuests(p: PlayerState) {
  const book = todayGuests(p);
  return (book ? book.entries.filter((e) => !e.receipt).length : guestLimit(p)) + (p.disciples?.visitor ? 1 : 0);
}
export function visitOffer(id: GuestId, grade: number) {
  const cost = id === 'healer' ? 'lingcao_' + grade : id === 'smith' ? 'jingpo_' + grade : undefined;
  const gift = (
    {
      wanderer: 'lingcao_' + grade,
      healer: 'healing_pill',
      smith: 'forge_weapon_core',
      trader: 'jingpo_' + grade,
      hermit: 'pojing_pill_' + grade,
    } as Partial<Record<GuestId, string>>
  )[id];
  const qty = id in rules.gifts ? rules.gifts[id as keyof typeof rules.gifts] : 0;
  const stones =
    id in rules.prices
      ? rules.prices[id as keyof typeof rules.prices] * grade * (id === 'challenger' ? 1 : -1)
      : 0;
  return { cost, gift, qty, stones, fame: rules.gains[id] };
}
export function visitBlock(p: PlayerState, id: GuestId, grade: number) {
  const { cost, stones, gift, qty } = visitOffer(id, grade);
  const payment = cost && p.inventory.find((i) => !i.locked && i.itemId === cost);
  if (cost && !payment) return 'insufficient_materials';
  if (stones < 0 && p.resources.spiritStone < unitsToMicros(-stones)) return 'insufficient_spirit_stone';
  // A trade can use the slot freed by the last item in the paid stack.
  if (
    gift &&
    inventoryRoom(p, gift) < qty &&
    !(payment && payment.quantity === 1 && occupiedSlots(p) <= inventoryCapacity(p))
  )
    return 'inventory_full';
}
type Result = string | { state: PlayerState; guestReport?: BattleResult };
export function runVisit(next: PlayerState, intent: VisitIntent, seed: BattleSeed): Result {
  const { day, action } = intent,
    book = todayGuests(next),
    count = guestLimit(next);
  if (!count || day !== next.sect.dayIndex) return 'visit_closed';
  if (action.op === 'open') {
    if (book) return 'visit_changed';
    const grade = Math.max(1, rules.grades.findIndex((id) => id === next.realm.realmId) + 1);
    const pool = (Object.keys(VISITORS) as GuestId[]).filter((id) => grade > 1 || id !== 'smith');
    const entries: VisitorBook['entries'] = [];
    for (let i = 0; i < count; i++) {
      const roll = keyedUniform(seed.keyLow, seed.keyHigh, i);
      entries.push({ id: pool.splice(Math.floor(roll * pool.length), 1)[0] });
    }
    next.estate!.visitors = { day, grade, entries };
    return { state: next };
  }
  const entry = book?.entries.find((e) => e.id === action.id);
  if (!entry || entry.receipt || !book) return 'visit_changed';
  const id = entry.id;
  const offer = visitOffer(id, book.grade);
  const accept = action.op === 'accept';
  let guestReport: BattleResult | undefined;
  if (accept) {
    const block = visitBlock(next, id, book.grade);
    if (block) return block;
    if (id === 'challenger') {
      const visitor = VISITORS[id];
      const rival = createEnemyUnit(
        { name: visitor.name, stats: { ...getRealmBaseAttributes(next.realm) }, activeSkillIds: [] },
        0,
        {
          kind: 'cultivator',
          scaleBp: rules.duelBp,
          portrait: '/assets/npc/npc_' + visitor.face + '.webp',
        },
      );
      guestReport = runBattle(createPlayerCombatUnit(next), rival, seed);
    }
  }
  const won = guestReport?.winner === 'player';
  const success = accept && (!guestReport || won);
  const fame = success ? offer.fame : guestReport ? rules.duelLoss : action.op === 'tea' ? rules.tea : 0;
  const stones = success ? offer.stones : 0;
  const balance = next.resources.spiritStone + unitsToMicros(stones);
  if (!Number.isSafeInteger(balance) || balance < 0 || !grantRenown(next, fame))
    return 'resource_overflow';
  next.resources.spiritStone = balance;
  entry.receipt = {
    choice: action.op,
    fame,
    stones,
    qty: success ? offer.qty : 0,
    ...(success && offer.gift ? { gift: offer.gift } : {}),
    ...(guestReport ? { won } : {}),
  };
  if(success && gardenRewardTree(next,'vine')) entry.receipt.seed=true;
  if (success && offer.cost) {
    const stack = next.inventory.find((i) => !i.locked && i.itemId === offer.cost);
    if (!stack) return 'insufficient_materials';
    const paid = removeItem(next, stack.instanceId, 1);
    if (!paid.ok) return paid.reason ?? 'insufficient_materials';
    next = paid.nextState;
  }
  if (success && offer.gift) {
    const awarded = addItem(next, offer.gift, offer.qty);
    if (!awarded.ok) return awarded.reason ?? 'inventory_full';
    next = awarded.nextState;
  }
  return { state: next, ...(guestReport ? { guestReport } : {}) };
}
