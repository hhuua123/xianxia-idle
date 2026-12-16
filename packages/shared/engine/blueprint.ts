import type { PlayerState } from '../types/player';
import {plans} from '../config/foundry';
import {foundryState} from './foundry';
import { puppetRules, puppetCapacity } from '../config/puppet';
import { BAG_RECIPES, getForging, knowsBlueprint } from './forging';
import { getPuppet } from './puppet';
import { getEstate } from './estate';
import { removeItem } from './inventory';
import { canViewRealmGoods } from './shopVisibility';
import { rejectAction, succeedAction } from './action';

export function isBlueprint(itemId: string) {
  return plans.includes(itemId) || itemId === puppetRules.drawing.itemId || BAG_RECIPES.some((r) => r.planId === itemId);
}

// The inventory instance determines what is learned. Never accept a client-selected recipe.
export function learnBlueprint(p: PlayerState, instanceId: number) {
  const itemId = p.inventory.find((i) => i.instanceId === instanceId)?.itemId;
  if (!itemId || !isBlueprint(itemId)) return rejectAction(p, 'item_missing');
  if(plans.includes(itemId)){
    const s=foundryState(p);
    if(!s.gates.includes(itemId)||s.learned.includes(itemId))return rejectAction(p,'blueprint_known');
    const r=removeItem(p,instanceId);
    if(!r.ok)return r;
    r.nextState.foundry!.learned.push(itemId);
    return succeedAction(r.nextState,{itemId});
  }
  const recipe = BAG_RECIPES.find((r) => r.planId === itemId);
  if (recipe ? !canViewRealmGoods(p, recipe.realmId) : !puppetCapacity(p.realm.realmId))
    return rejectAction(p, 'forging_realm_required');
  if (recipe ? knowsBlueprint(p, recipe.id) : getPuppet(p).drawing === 'learned')
    return rejectAction(p, 'blueprint_known');
  const consumed = removeItem(p, instanceId);
  if (!consumed.ok) return consumed;
  const next = consumed.nextState;
  if (recipe) {
    const forge = getForging(next);
    next.forging = { ...forge, blueprints: [...(forge.blueprints ?? []), recipe.id] };
  } else {
    const estate = getEstate(next);
    next.estate = {
      ...estate,
      revision: estate.revision + 1,
      puppet: { ...getPuppet(next), drawing: 'learned' },
    };
  }
  return succeedAction(next, { itemId });
}
