import {soulBonus} from './soulEffects';
import {vesselTier} from './workshopTools';
import { grantRenown } from './renown';
import { RENOWN } from '../config/renown';
import type { PlayerState, SectDutyId } from '../types/player';
import { SECT_PROGRESSION } from './sectProgressionConfig';
import { getItemConfig } from './itemConfig';
import { countUnlockedItem, addItem, removeItem, validInventoryState } from './inventory';
import { clonePlayerState } from './state';
import { unitsToMicros } from './precision';
import { rejectAction, succeedAction } from './action';
import { REALMS } from './config';

export const getCurrentSectDuties = (p: PlayerState) => SECT_PROGRESSION.duties
  .filter((d) => d.realmId === p.realm.realmId)
  .map((d) => ({...d, id: d.id as SectDutyId, eligible: !!p.sect.currentSectId &&
    (d.element === null || p.spiritRoots.stages[d.element] >= d.rootStage)}));
export function canPerformSectDuty(p: PlayerState, id: string) {
  return getCurrentSectDuties(p).some((d) => d.id === id && d.eligible);
}
export function getCurrentSectBounties(p: PlayerState) {
  return SECT_PROGRESSION.bounties.filter((b) => b.realmId === p.realm.realmId).map((b) => {
    const costs = b.costItems.map((c) => ({...c, held: countUnlockedItem(p, c.itemId)}));
    const done = p.sect.bountyDay === p.sect.dayIndex && p.sect.completedBountyIds.includes(b.id);
    return {...b, reputationReward: (RENOWN.bounties[b.realmId as keyof typeof RENOWN.bounties] ?? 0) + (p.sect.bountyDay!==p.sect.dayIndex||!p.sect.completedBountyIds.length?soulBonus(p,'bounty'):0), costs, done, eligible: !!p.sect.currentSectId && !done && costs.every((c) => c.held >= c.quantity)};
  });
}
/** Called after the common sect-state validation. Costs and every reward commit as one immutable action. */
export function completeProgressionBounty(p: PlayerState, id: string) {
  const plan = getCurrentSectBounties(p).find((b) => b.id === id);
  if (!plan || !p.sect.currentSectId) return rejectAction(p, 'bounty_realm_required');
  if (plan.done) return rejectAction(p, 'bounty_already_completed');
  if (!plan.eligible || !validInventoryState(p)) return rejectAction(p, 'insufficient_materials');
  const contribution = p.sect.contribution + plan.contributionReward;
  const stones = p.resources.spiritStone + unitsToMicros(plan.spiritStoneReward);
  if (![contribution, stones].every((n) => Number.isSafeInteger(n) && n >= 0)) return rejectAction(p, 'resource_overflow');
  let next = clonePlayerState(p);
  for (const cost of plan.costs) {
    let remaining = cost.quantity;
    for (const entry of next.inventory.filter((i) => i.itemId === cost.itemId && !i.locked)) {
      const quantity = Math.min(remaining, entry.quantity);
      if (quantity > 0) {
        const removed = removeItem(next, entry.instanceId, quantity);
        if (!removed.ok) return rejectAction(p, removed.reason);
        next = removed.nextState; remaining -= quantity;
      }
      if (!remaining) break;
    }
  }
  for (const reward of plan.itemRewards) {
    const added = addItem(next, reward.itemId, reward.quantity);
    if (!added.ok) return rejectAction(p, added.reason);
    next = added.nextState;
  }
  if(!grantRenown(next,plan.reputationReward)) return rejectAction(p,'resource_overflow');
  next.sect.contribution = contribution; next.resources.spiritStone = stones;
  next.sect.completedBountyIds = [...(p.sect.bountyDay === p.sect.dayIndex ? p.sect.completedBountyIds : []), id];
  next.sect.bountyDay = p.sect.dayIndex;
  return succeedAction(next, {contribution: plan.contributionReward, spiritStones: plan.spiritStoneReward,
    reputation: plan.reputationReward, items: plan.itemRewards});
}
export function getWorkshopToolOffers(p: PlayerState, profession: 'alchemy' | 'forging') {
  return SECT_PROGRESSION.tools.filter((t) => t.profession === profession).map((t) => {
    const owned = vesselTier(p,profession)>=2;
    const realmRequired = REALMS.findIndex((r) => r.id === p.realm.realmId) < REALMS.findIndex((r) => r.id === t.realmId);
    return {...t, owned, realmRequired, affordable: !!p.sect.currentSectId && !realmRequired && !owned && p.resources.spiritStone >= unitsToMicros(t.price)};
  });
}
export function buyWorkshopTool(p: PlayerState, profession: 'alchemy' | 'forging', itemId: string) {
  const offer = getWorkshopToolOffers(p, profession).find((t) => t.itemId === itemId);
  if (!offer || !getItemConfig(itemId)) return rejectAction(p, 'unknown_goods');
  if (!p.sect.currentSectId) return rejectAction(p, 'not_in_sect');
  if (offer.realmRequired) return rejectAction(p, 'workshop_realm_required');
  if (offer.owned) return rejectAction(p, 'workshop_tool_owned');
  if (!offer.affordable) return rejectAction(p, 'insufficient_currency');
  const added = addItem(p, itemId);
  if (!added.ok) return added;
  added.nextState.resources.spiritStone -= unitsToMicros(offer.price);
  return succeedAction(added.nextState, {itemId, price: offer.price});
}
