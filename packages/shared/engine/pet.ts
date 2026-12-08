import { qiV2MinArray } from './qiV2Config';
import type { BattleResult, BattleSeed } from '../types/combat';
import { createPlayerCombatUnit } from './stats';
import { runTeamBattle } from './combatEngine';
import { BATTLE_FORMATIONS, createEnemyUnit, formationRoll, groupScaleBp, pickGroupSize } from './battleFormations';
import { getSecretRealmConfig } from './mapConfig';
import { pickMapEscorts } from './mapBestiary';
import { getMonster } from './bestiary';
import { recordBestiaryBattle } from './bestiaryProgress';
import { consumeStamina } from './stamina';
import type { PetAction, PetCommand } from '../types/petAction';
import { petActionSchema } from '../types/petAction';
import { PET_APTITUDES, PET_REALMS, PET_SPECIES, type PetCollection, type PetInstance, type PetRealm, type PetSpecies } from '../types/pet';
import type { PlayerState } from '../types/player';
import { rejectAction } from './action';
import { addItem, countUnlockedItem, removeItem } from './inventory';
import { unitsToMicros } from './precision';
import { minimumQiArrayLevel } from './qiConfig';
import { getSpiritArrayLevel, SPIRIT_ARRAY_LEVELS } from './spiritRoot';
import { PET_CONFIG as config, PET_PRICE_VERSION, PET_QI_V2_PRICE_VERSION, PET_SYSTEM_VERSION, petCapacity, petForm, petNode, petQiPrices, petRealm, petRealmIndex, petStonePrices } from './petConfig';
import { copyPetCollection, freshPets, getLegacyPetAccess, hasPetPotential, legacyPetArchive, normalizePets, petPermission } from './petState';
import { getPetAttributeSources, getPetAura, getPetPanel } from './petStats';

type Cost = {qi: number; stones: number; items: Record<string, number>};
type Grant = Record<string, number>;
type Context = {battlePetIds?: ReadonlySet<number>};
const noCost = (): Cost => ({qi: 0, stones: 0, items: {}});
const feedItem = (realm: PetRealm) => `pet_feed_${realm}`;
const breakItem = (realm: PetRealm) => `pet_break_${realm}`;
const starterSpecies = PET_SPECIES.slice(0, 3);
const quota = {pet_coupon: 4, pet_essence: 2, pet_marrow: 2};
const mainCapacity = (state: PlayerState) => getSpiritArrayLevel(state.spiritArrayLevel, state.qiEconomyRulesVersion).poolCapacity;
const dayClaim = (state: PlayerState, kind: string) => `${kind}:${state.stamina.lastResetDayKey}`;
const hasQuestAccess = (state: PlayerState) => state.sect.currentSectId !== null;
const everJoined = (state: PlayerState) => hasQuestAccess(state) || state.sect.welcomeGiftClaimed.length > 0;
const newPet = (speciesId: PetSpecies, petId: number): PetInstance => ({
  petId, speciesId, nickname: '', bloodStage: 1, periodIndex: 0, progress: 0, blood: 0,
  paidEssence: 0, aptitudes: {attack: 0, health: 0, accuracy: 0, crit: 0, physicalResist: 0, magicResist: 0},
  king: false, emperor: false, locked: false,
});

function quoteStep(state: PlayerState, cmd: PetCommand, context: Context) {
  const pets = state.pets ?? freshPets();
  const index = petRealmIndex(state.realm.realmId);
  const owner = PET_REALMS[index];
  const rows = owner && petStonePrices(owner);
  const pet = 'petId' in cmd ? pets.owned.find(p => p.petId === cmd.petId) : undefined;
  const next = pet && {...pet, aptitudes: {...pet.aptitudes}};
  const stage = pet ? pet.bloodStage - 1 : 0;
  const realm = PET_REALMS[stage];
  const capacity = petCapacity(state.realm.realmId);
  const cost = noCost(), grant: Grant = {}, missing: string[] = [];
  const quotaUsed = pets.day.purchases;
  const require = (valid: unknown, reason: string) => { if (!valid) missing.push(reason); };
  const claim = (id: string) => require(!pets.claims.includes(id), 'pet_already_claimed');
  const day = state.stamina.lastResetDayKey;
  const currentDay = pets.day.key === day && day >= 0;
  const requireDay = () => require(currentDay, 'pet_world_day_unavailable');
  const canAdopt = () => everJoined(state) || pets.claims.includes('join');
  const checkAdopt = (species: PetSpecies) => {
    require(canAdopt(), 'pet_join_sect_required');
    require(index >= (starterSpecies.includes(species) ? 0 : 1), 'pet_species_locked');
    require(pets.owned.length < capacity, 'pet_bag_full');
    require(pets.nextPetId < Number.MAX_SAFE_INTEGER, 'pet_id_overflow');
  };
  const isBusy = (id: number) => context.battlePetIds?.has(id) ?? false;
  const canConsume = (item: PetInstance) => !item.locked && pets.activePetId !== item.petId && !isBusy(item.petId);
  const hasInvestment = (item: PetInstance) => item.periodIndex !== 0 || item.progress !== 0 ||
    item.paidEssence !== 0 || item.king || item.emperor || PET_APTITUDES.some(stat => item.aptitudes[stat] !== 0);
  if (cmd.type !== 'migrate') {
    require(state.petSystemVersion === PET_SYSTEM_VERSION, 'pet_migration_required');
    require(index >= 0, 'pet_owner_realm_required');
  }
  if ('petId' in cmd && cmd.petId !== null) {
    require(pet, 'pet_unknown_instance');
    require(!isBusy(cmd.petId), 'pet_in_battle');
  }

  switch (cmd.type) {
    case 'migrate':
      require(state.petSystemVersion === undefined, 'pet_already_migrated');
      grant.pet_essence = legacyPetArchive(state).compensationEssence;
      break;
    case 'starter':
      claim('starter');
      require(pets.pendingStarter === null, 'pet_starter_pending');
      require(canAdopt(), 'pet_join_sect_required');
      require(starterSpecies.includes(cmd.speciesId), 'pet_starter_species');
      if (pets.owned.length < capacity) require(pets.nextPetId < Number.MAX_SAFE_INTEGER, 'pet_id_overflow');
      if (!pets.claims.includes('join') && pets.owned.length < capacity) {
        grant.pet_coupon = config.rewards.milestones.joinSect.coupons;
        grant.pet_essence = config.rewards.milestones.joinSect.essence;
      }
      break;
    case 'claimPending':
      require(pets.pendingStarter !== null, 'pet_no_pending');
      if (pets.pendingStarter) checkAdopt(pets.pendingStarter);
      if (!pets.claims.includes('join')) {
        grant.pet_coupon = config.rewards.milestones.joinSect.coupons;
        grant.pet_essence = config.rewards.milestones.joinSect.essence;
      }
      break;
    case 'active':
      require(pets.activePetId === null || !isBusy(pets.activePetId), 'pet_in_battle');
      if (pet) require(petPermission(state, stage, pet.periodIndex), 'pet_owner_realm_required');
      break;
    case 'lock': break;
    case 'train': {
      if (!next) break;
      const node = petNode(next);
      require(!node.terminal, 'pet_terminal');
      require(next.progress < node.feedRequiredToCompleteSegment, node.crossRealmAtFull ? 'pet_blood_bottleneck' : 'pet_owner_phase_blocked');
      cost.qi = petQiPrices(realm,state.qiEconomyRulesVersion).feedQi;
      cost.items[feedItem(realm)] = 1;
      if (next.progress < node.feedRequiredToCompleteSegment) next.progress++;
      if (!node.crossRealmAtFull && !node.terminal && next.progress === node.feedRequiredToCompleteSegment &&
          petPermission(state, stage, next.periodIndex + 1)) {
        next.progress = 0;
        next.periodIndex++;
      }
      break;
    }
    case 'absorb':
      if (!next) break;
      require(next.blood < 100, 'pet_blood_full');
      cost.items.pet_essence = 1;
      next.paidEssence++;
      next.blood = Math.min(100, next.blood + config.blood.progressPerEssence[stage]);
      break;
    case 'breakthrough': {
      if (!next) break;
      const node = petNode(next);
      const target = PET_REALMS[stage + 1];
      require(target, 'pet_terminal');
      if (!target) break;
      require(petPermission(state, stage + 1, 0), 'pet_owner_realm_required');
      require(node.crossRealmAtFull && next.progress === node.feedRequiredToCompleteSegment, 'pet_training_incomplete');
      require(next.blood === 100, 'pet_blood_incomplete');
      // Alchemy V1: real pills replace the old qi/stone breakthrough fee. Historical inventory IDs stay valid.
      const oldNeed=config.growth.breakthroughPills[stage];
      const oldUsed=Math.min(oldNeed,countUnlockedItem(state,breakItem(realm)));
      if(oldUsed)cost.items[breakItem(realm)]=oldUsed;
      const freshNeed=Math.ceil((oldNeed-oldUsed)*20/oldNeed);
      if(freshNeed)cost.items[`alchemy_${target}_pet`]=freshNeed;
      if (cmd.sacrifice.type === 'fragments') cost.items.pet_fragment = config.blood.sacrificeFragments[stage];
      else {
        const sacrificeId = cmd.sacrifice.petId;
        const item = pets.owned.find(p => p.petId === sacrificeId);
        require(item && item.petId !== next.petId && item.bloodStage === 1 && item.speciesId === next.speciesId &&
          canConsume(item) && !hasInvestment(item), 'pet_invalid_sacrifice');
      }
      next.bloodStage = (next.bloodStage + 1) as PetInstance['bloodStage'];
      next.periodIndex = next.progress = next.blood = next.paidEssence = 0;
      break;
    }
    case 'refine': {
      if (!next) break;
      const a = next.aptitudes[cmd.aptitude];
      require(a < 2, 'pet_aptitude_full');
      if (a === 2) break;
      require(index >= a + 1, 'pet_aptitude_realm_required');
      cost.items.pet_marrow = a + 1;
      cost.stones = a === 0 ? petStonePrices('foundation').coupon : petStonePrices('jindan').marrow;
      next.aptitudes[cmd.aptitude] = a === 0 ? 1 : 2;
      break;
    }
    case 'activatePotential':
      if (!next) break;
      require(!next[cmd.potential], 'pet_potential_active');
      require(hasPetPotential(state, next, cmd.potential), 'pet_potential_ineligible');
      cost.items.pet_orb = 1;
      next[cmd.potential] = true;
      break;
    case 'claimPotential':
      claim(cmd.potential);
      require(pets.rewardEligible[cmd.potential], 'pet_potential_ineligible');
      grant.pet_orb = 1;
      break;
    case 'claimSect':
      requireDay();
      require(hasQuestAccess(state), 'pet_join_sect_required');
      claim(dayClaim(state, 'sect'));
      grant.pet_coupon = config.rewards.daily.sectCoupons;
      if (petRealmIndex(pets.day.rewardRealm ?? owner) >= 1) grant.pet_marrow = config.rewards.daily.marrowPillsFromFoundation;
      break;
    case 'hunt':
      requireDay();
      require(pets.day.hunts < 2, 'pet_hunt_limit');
      require(state.stamina.current + state.stamina.reserve >= 1, 'pet_stamina_insufficient');
      break;
    case 'claimHunts': {
      const count = Math.min(64, pets.pendingHuntWins);
      require(count > 0, 'pet_hunt_reward_unavailable');
      const reward = config.rewards.daily.firstTwoQualifiedHuntsTotal;
      grant.pet_coupon = reward.coupons * count / 2;
      grant.pet_essence = reward.essence * count / 2;
      grant.pet_fragment = reward.fragments * count / 2;
      break;
    }
    case 'claimMilestone': {
      claim(cmd.milestone);
      if (cmd.milestone === 'join') {
        require(everJoined(state), 'pet_join_sect_required');
        grant.pet_coupon = config.rewards.milestones.joinSect.coupons;
        grant.pet_essence = config.rewards.milestones.joinSect.essence;
      } else {
        const target = petRealmIndex(cmd.milestone);
        require(index >= target, 'pet_owner_realm_required');
        const reward = config.rewards.milestones[cmd.milestone];
        grant.pet_coupon = reward.coupons;
        grant.pet_essence = reward.essence;
        grant.pet_fragment = reward.fragments;
        grant[breakItem(PET_REALMS[target - 1])] = reward.breakthroughPillsOfPriorRealm;
        if ('marrowPills' in reward) grant.pet_marrow = reward.marrowPills;
      }
      break;
    }
    case 'buyPet':
      requireDay();
      checkAdopt(cmd.speciesId);
      require(!quotaUsed[cmd.speciesId] &&
        PET_SPECIES.reduce((sum, species) => sum + (quotaUsed[species] ?? 0), 0) < 2, 'pet_shop_limit');
      cost.stones = rows?.pet ?? 0;
      break;
    case 'exchangePet':
      checkAdopt(cmd.speciesId);
      cost.items.pet_fragment = 10;
      break;
    case 'buyMaterial':
      requireDay();
      require(cmd.itemId !== 'pet_marrow' || index >= 1, 'pet_aptitude_realm_required');
      require((quotaUsed[cmd.itemId] ?? 0) + cmd.quantity <= quota[cmd.itemId], 'pet_shop_limit');
      cost.stones = cmd.quantity * (rows ? {pet_coupon: rows.coupon, pet_essence: rows.essence,
        pet_marrow: rows.marrow}[cmd.itemId] : 0);
      grant[cmd.itemId] = cmd.quantity;
      break;
    case 'exchangeFeed':
      require(index >= petRealmIndex(cmd.realmId), 'pet_owner_realm_required');
      cost.items.pet_coupon = cmd.quantity;
      grant[feedItem(cmd.realmId)] = cmd.quantity;
      break;
    case 'exchangeOrb':
      requireDay();
      require(index >= 1, 'pet_aptitude_realm_required');
      require(!quotaUsed.pet_orb, 'pet_shop_limit');
      cost.items.pet_fragment = config.potential.additionalOrbExchange.fragments;
      grant.pet_orb = config.potential.additionalOrbExchange.orbs;
      break;
    case 'dispose':
      if (!pet) break;
      require(canConsume(pet), 'pet_protected');
      if (cmd.mode === 'dissolve') grant.pet_essence = config.blood.dissolveBaseEssence[stage] +
        Math.floor(pet.paidEssence * config.blood.dissolveCurrentStagePaidEssenceRefundPercent / 100);
      break;
  }

  const inventory = Object.entries(cost.items).map(([itemId, required]) =>
    ({itemId, required, available: countUnlockedItem(state, itemId)}));
  require(mainCapacity(state) >= cost.qi, 'pet_qi_capacity');
  require(state.spiritQi >= cost.qi, 'pet_qi_insufficient');
  require(state.resources.spiritStone >= unitsToMicros(cost.stones), 'pet_stones_insufficient');
  require(inventory.every(item => item.available >= item.required), 'pet_materials_insufficient');
  return {
    cost, grant, missing, target: next,
    capacity: {used: pets.owned.length, maximum: capacity},
    qi: {cost: cost.qi, available: state.spiritQi, capacity: mainCapacity(state), minArrayLevel: cost.qi === 0 ? null : state.qiEconomyRulesVersion
      ? (state.qiV2 ? qiV2MinArray(cost.qi) : minimumQiArrayLevel(cost.qi)) : SPIRIT_ARRAY_LEVELS.find(row => row.poolCapacity >= cost.qi)?.level ?? null},
    stones: {cost: cost.stones, costMicro: unitsToMicros(cost.stones), availableMicro: state.resources.spiritStone},
    inventory,
    current: pet && {form: petForm(pet.speciesId, pet.bloodStage), stats: getPetPanel(pet)},
    preview: next && {form: petForm(next.speciesId, next.bloodStage), stats: getPetPanel(next)},
  };
}

function executeStep(state: PlayerState, cmd: PetCommand, context: Context) {
  const plan = quoteStep(state, cmd, context);
  if (plan.missing.length) return rejectAction(state, plan.missing[0]);
  let wallet = {...state, spiritQi: state.spiritQi - plan.cost.qi,
    resources: {...state.resources, spiritStone: state.resources.spiritStone - unitsToMicros(plan.cost.stones)}};
  for (const cost of plan.inventory) {
    let remaining = cost.required;
    for (const entry of wallet.inventory) {
      if (entry.locked || entry.itemId !== cost.itemId || remaining === 0) continue;
      const size = Math.min(remaining, entry.quantity);
      const result = removeItem(wallet, entry.instanceId, size);
      if (!result.ok) return rejectAction(state, result.reason);
      wallet = result.nextState;
      remaining -= size;
    }
  }
  let deferStarter = false;
  const afterPayment = wallet;
  for (const [itemId, quantity] of Object.entries(plan.grant)) {
    if (quantity === 0) continue;
    const result = addItem(wallet, itemId, quantity);
    if (!result.ok) {
      if (cmd.type !== 'starter' || result.reason !== 'inventory_full')
        return rejectAction(state, result.reason);
      wallet = afterPayment;
      plan.grant = {};
      deferStarter = true;
      break;
    }
    wallet = result.nextState;
  }
  const original = wallet.pets ?? freshPets();
  const pets: PetCollection = {...original, owned: [...original.owned], claims: [...original.claims],
    codex: [...original.codex], day: {...original.day, purchases: {...original.day.purchases}}};
  const record = (pet: PetInstance) => {
    const key = `${pet.speciesId}:${pet.bloodStage}`;
    if (!pets.codex.includes(key)) pets.codex.push(key);
  };
  const adopt = (species: PetSpecies) => {
    const pet = newPet(species, pets.nextPetId++);
    pets.owned.push(pet);
    record(pet);
  };
  const remove = (petId: number) => { pets.owned = pets.owned.filter(pet => pet.petId !== petId); };
  if (plan.target) {
    const target = plan.target;
    pets.owned = pets.owned.map(pet => pet.petId === target.petId ? target : pet);
  }
  switch (cmd.type) {
    case 'migrate':
      pets.legacy = legacyPetArchive(state);
      wallet = {...wallet, petSystemVersion: PET_SYSTEM_VERSION, companions: {owned: [], activeIds: []}};
      break;
    case 'starter':
      pets.claims.push('starter');
      if (deferStarter || pets.owned.length >= plan.capacity.maximum) pets.pendingStarter = cmd.speciesId;
      else {
        if (!pets.claims.includes('join')) pets.claims.push('join');
        adopt(cmd.speciesId);
      }
      break;
    case 'claimPending':
      adopt(pets.pendingStarter!);
      if (!pets.claims.includes('join')) pets.claims.push('join');
      pets.pendingStarter = null;
      break;
    case 'buyPet':
      pets.day.purchases[cmd.speciesId] = 1;
      adopt(cmd.speciesId);
      break;
    case 'exchangePet': adopt(cmd.speciesId); break;
    case 'active': pets.activePetId = cmd.petId; break;
    case 'lock': plan.target!.locked = cmd.locked; break;
    case 'breakthrough':
      record(plan.target!);
      if (cmd.sacrifice.type === 'pet') remove(cmd.sacrifice.petId);
      break;
    case 'dispose': remove(cmd.petId); break;
    case 'claimPotential': pets.claims.push(cmd.potential); break;
    case 'claimMilestone': pets.claims.push(cmd.milestone); break;
    case 'claimSect':
      pets.claims = pets.claims.filter(id => !id.startsWith('sect:'));
      pets.claims.push(dayClaim(state, 'sect'));
      pets.day.rewardRealm ??= state.realm.realmId as PetRealm;
      break;
    case 'claimHunts': pets.pendingHuntWins -= Math.min(64, pets.pendingHuntWins); break;
    case 'exchangeOrb': pets.day.purchases.pet_orb = 1; break;
    case 'buyMaterial': pets.day.purchases[cmd.itemId] = (pets.day.purchases[cmd.itemId] ?? 0) + cmd.quantity; break;
  }
  return {ok: true as const, nextState: normalizePets({...wallet, pets}), detail: plan};
}

export function getPetOffer(state: PlayerState, command: PetCommand, context: Context = {}) {
  const current = normalizePets(state);
  const plan = quoteStep(current, command, context);
  const max = command.type === 'train' || command.type === 'absorb' ? command.quantity : 1;
  let next = current, count = 0, stopReason: string | null = null;
  const cost = noCost(), grant: Grant = {};
  for (; count < max; count++) {
    const result = executeStep(next, command, context);
    if (!result.ok) {
      stopReason = result.reason;
      break;
    }
    next = result.nextState;
    cost.qi += result.detail.cost.qi;
    cost.stones += result.detail.cost.stones;
    for (const [key, amount] of Object.entries(result.detail.cost.items))
      cost.items[key] = (cost.items[key] ?? 0) + amount;
    for (const [key, amount] of Object.entries(result.detail.grant))
      grant[key] = (grant[key] ?? 0) + amount;
  }
  const petId = 'petId' in command ? command.petId : null;
  const after = next.pets?.owned.find(pet => pet.petId === petId);
  return {plan, count, stopReason, cost, grant, next,
    preview: after && {pet: after, form: petForm(after.speciesId, after.bloodStage), stats: getPetPanel(after)}};
}

export function queryPetOffer(state: PlayerState, command: PetCommand, context: Context = {}) {
  const normalizedCommand = petActionSchema.shape.command.parse(command);
  const calculation = getPetOffer(state, normalizedCommand, context);
  const {next: _, ...offer} = calculation;
  return {...offer, action: actionForOffer(state, normalizedCommand, calculation)};
}

const petPriceVersion = (state: PlayerState) => state.qiV2
  ? `${PET_PRICE_VERSION}+${PET_QI_V2_PRICE_VERSION}` : PET_PRICE_VERSION;

function quoteSignature(state: PlayerState, command: PetCommand, offer: ReturnType<typeof getPetOffer>) {
  const dayBound = ['hunt', 'claimSect', 'buyMaterial', 'buyPet', 'exchangeOrb'].includes(command.type);
  return JSON.stringify([petPriceVersion(state), state.petSystemVersion ?? 1,
    state.realm.realmId, state.realm.periodIndex, state.sect.currentSectId,
    dayBound ? state.stamina.lastResetDayKey : null, command, offer.count,
    offer.cost, offer.preview?.pet, offer.grant]);
}

function actionForOffer(state: PlayerState, command: PetCommand, offer: ReturnType<typeof getPetOffer>): PetAction {
  return {kind:'pet', actionId:(state.pets?.actionSerial ?? 0) + 1, priceVersion: petPriceVersion(state),
    petQuote: quoteSignature(state, command, offer), command};
}
export function createPetAction(state: PlayerState, command: PetCommand): PetAction {
  return queryPetOffer(state, command).action;
}

export function executePetAction(state: PlayerState, action: PetAction, context: Context = {}, seed?: BattleSeed) {
  const parsed = petActionSchema.safeParse(action);
  if (!parsed.success) return rejectAction(state, 'invalid_pet_action');
  action = parsed.data;
  if (action.priceVersion !== petPriceVersion(state)) return rejectAction(state, 'stale_pet_price');
  if (action.actionId !== (state.pets?.actionSerial ?? 0) + 1) return rejectAction(state, 'stale_pet_action');
  const offer = getPetOffer(state, action.command, context);
  if (offer.count === 0) return rejectAction(state, offer.stopReason ?? 'invalid_pet_action');
  if (action.petQuote !== quoteSignature(state, action.command, offer)) return rejectAction(state, 'stale_pet_quote');
  let next = offer.next, report: BattleResult | undefined;
  if (action.command.type === 'hunt') {
    if (!seed) return rejectAction(state, 'pet_hunt_seed_required');
    const tier = (next.pets!.day.rewardRealm ?? next.realm.realmId) as PetRealm;
    const [realmId, enemyId] = config.patrolEnemyByRealm[tier].split('/');
    const realm = getSecretRealmConfig(realmId)!;
    const template = realm.enemies.find(row => row.id === enemyId)!;
    const pool = realm.enemies.filter(row => getMonster(row.monsterId!)!.category !== 'cultivator');
    const enemy = pool[Math.floor(formationRoll(seed, 1) * pool.length)];
    const stamina = consumeStamina(next, 1);
    if (!stamina.ok) return rejectAction(state, stamina.reason);
    next = stamina.nextState;
    const size = pickGroupSize(BATTLE_FORMATIONS.petHunt.sizeWeights, formationRoll(seed, 0));
    const party = [enemy, ...pickMapEscorts(realm, enemy, size - 1, i => formationRoll(seed, 2 + i), pool)];
    report = runTeamBattle({ allies: [createPlayerCombatUnit(next)], enemies: party.map((row, i) =>
      createEnemyUnit({ ...template, name: row.name, monsterId: row.monsterId }, i, { scaleBp: groupScaleBp(size) })) }, seed);
    if (report.winner === 'player') next = recordPetHuntWin(next, realmId, enemyId);
  }
  const pets = {...next.pets!, actionSerial: action.actionId};
  const previous = state.pets;
  const claims = pets.claims.filter(id => !previous?.claims.includes(id));
  if (action.command.type === 'claimHunts' && previous) {
    const start = previous.totalHuntWins - previous.pendingHuntWins + 1;
    for (let index = 0; index < previous.pendingHuntWins - pets.pendingHuntWins; index++)
      claims.push(`hunt:${start + index}`);
  }
  if (action.command.type === 'migrate') claims.push('migration:pet-v2');
  if(report)next=recordBestiaryBattle(next,report);
  return {ok: true as const, nextState: {...next, pets}, reason: undefined,
    detail: {kind: 'pet-action' as const, actionId: action.actionId, priceVersion: petPriceVersion(state),
      command: action.command.type, petQuote: action.petQuote, count: offer.count, stopReason: offer.stopReason,
      cost: offer.cost, grant: offer.grant, claimIds: claims, activePetId: pets.activePetId, result: offer.preview,
      ...(report ? {report, staminaSpent: 1} : {})}};
}

export function getPetYard(state: PlayerState) {
  const current = normalizePets(state);
  const pets = current.pets ? copyPetCollection(current.pets) : freshPets();
  const index = petRealmIndex(current.realm.realmId);
  return {
    version: current.petSystemVersion ?? 1, priceVersion: petPriceVersion(current),
    nextActionId: pets.actionSerial + 1, capacity: petCapacity(current.realm.realmId),
    activePetId: pets.activePetId, pendingStarter: pets.pendingStarter, codex: pets.codex,
    claims: pets.claims, rewardEligible: pets.rewardEligible, today: pets.day,
    pendingHuntWins: pets.pendingHuntWins, pendingMilestones: (['join', 'foundation', 'jindan', 'yuanying'] as const)
      .filter(id => !pets.claims.includes(id) && (id === 'join' ? everJoined(current) : index >= petRealmIndex(id))),
    legacyAccess: getLegacyPetAccess(current),
    legacy: pets.legacy ?? (current.petSystemVersion === undefined ? legacyPetArchive(current) : undefined),
    species: PET_SPECIES.map((speciesId, i) => {
      const realmEligible = index >= (i < 3 ? 0 : 1);
      return {...petForm(speciesId, 1), realmEligible,
        unlocked: realmEligible && (everJoined(current) || pets.claims.includes('join'))};
    }),
    owned: pets.owned.map(pet => ({pet, realmId: petRealm(pet), form: petForm(pet.speciesId, pet.bloodStage),
      panel: getPetPanel(pet), sources: getPetAttributeSources(pet), aura: getPetAura(pet), progress: petNode(pet),
      canActivate: {king: hasPetPotential(current, pet, 'king'), emperor: hasPetPotential(current, pet, 'emperor')}})),
  };
}

export function recordPetHuntWin(state: PlayerState, realmId: string, enemyId: string) {
  if (!state.pets || state.petSystemVersion !== PET_SYSTEM_VERSION || state.stamina.lastResetDayKey < 0) return state;
  const current = normalizePets(state), pets = current.pets!;
  const realm = pets.day.rewardRealm ?? current.realm.realmId;
  if (petRealmIndex(realm) < 0 || pets.day.hunts >= 2 ||
      !config.huntEnemyIds[realm as PetRealm].includes(`${realmId}/${enemyId}`)) return state;
  if (pets.totalHuntWins >= Number.MAX_SAFE_INTEGER) return state;
  return {...current, pets: {...pets, pendingHuntWins: pets.pendingHuntWins + 1, totalHuntWins: pets.totalHuntWins + 1,
    day: {...pets.day, rewardRealm: realm as PetRealm, hunts: pets.day.hunts + 1}}};
}
