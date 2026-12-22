import {soulCapacity,soulCapacityNeeded,soulBonus,soulDiscount} from './soulEffects';
import {pavilionPetPurchases} from './petState';
import {unboundPetItem, unboundPetSpecies} from './petConfig';
import { artifactTraining } from './artifactLife';
import {COMBAT_STAT_IDS} from '../types/combat';
import {petV3OwnerNode} from './petV3';
import { PET_V3, copyPetV3Progress, newPetV3Progress, refinePetV3, petV3RefineCost, evolvePetV3, trainPetV3, petV3PotentialCost, petV3PotentialGroupCost, petV3Qualified, petV3Node, petV3GoldCount, type PetV3Random } from './petV3';
import { qiV2MinArray } from './qiV2Config';
import type { BattleSeed } from '../types/combat';
import { formationRoll } from './battleFormations';
import type { PetAction, PetCommand } from '../types/petAction';
import { petActionSchema } from '../types/petAction';
import { PET_APTITUDES, PET_REALMS, PET_SPECIES, type PetCollection, type PetInstance, type PetRealm, type PetSpecies } from '../types/pet';
import type { PlayerState } from '../types/player';
import { rejectAction } from './action';
import { addItem, countUnlockedItem, removeItem } from './inventory';
import { unitsToMicros } from './precision';
import { minimumQiArrayLevel } from './qiConfig';
import { getSpiritArrayLevel, SPIRIT_ARRAY_LEVELS } from './spiritRoot';
import { PET_CONFIG as config, PET_PAVILION, PET_PRICE_VERSION, PET_QI_V2_PRICE_VERSION, PET_SYSTEM_VERSION, petCapacity, petForm, petNode, petQiPrices, petRealm, petRealmIndex, petStonePrices } from './petConfig';
import { copyPetCollection, freshPets, getLegacyPetAccess, hasPetPotential, legacyPetArchive, normalizePets, petPermission } from './petState';
import { getPetAttributeSources, getPetAura, getPetPanel } from './petStats';

type Cost = {qi: number; qiRefund?: number; qiSaved?: number; stones: number; items: Record<string, number>};
type Grant = Record<string, number>;
type Context = {battlePetIds?: ReadonlySet<number>};
const noCost = (): Cost => ({qi: 0, stones: 0, items: {}});
const feedItem = (realm: PetRealm) => `pet_feed_${realm}`;
const breakItem = (realm: PetRealm) => `pet_break_${realm}`;
const starterSpecies = PET_SPECIES.slice(0, 3);
export const petNeedsRandom = (command: PetCommand) =>
  ['v3Refine', 'v3Dissolve', 'v3DissolveUnbound', 'v3Bind', 'starter', 'claimPending', 'exchangePet'].includes(command.type);
export const petBloodWisp = (species: PetSpecies) => `pet_blood_${species}_wisp`;
/** 六系精血共用每日求购次数。 */
export const petBloodBought = (pets?: PetCollection) =>
  PET_SPECIES.reduce((n, s) => n + (pets?.shopV3?.[petBloodWisp(s)] ?? 0), 0);
const quota = {pet_coupon: 4, pet_essence: 2, pet_marrow: 2};
const mainCapacity = (state: PlayerState) => soulCapacity(state,getSpiritArrayLevel(state.spiritArrayLevel, state.qiEconomyRulesVersion).poolCapacity);
const dayClaim = (state: PlayerState, kind: string) => `${kind}:${state.stamina.lastResetDayKey}`;
const hasQuestAccess = (state: PlayerState) => state.sect.currentSectId !== null;
const everJoined = (state: PlayerState) => hasQuestAccess(state) || state.sect.welcomeGiftClaimed.length > 0;
const newPet = (speciesId: PetSpecies, petId: number): PetInstance => ({
  petId, speciesId, nickname: '', bloodStage: 1, periodIndex: 0, progress: 0, blood: 0,
  paidEssence: 0, aptitudes: {attack: 0, health: 0, accuracy: 0, crit: 0, physicalResist: 0, magicResist: 0},
  king: false, emperor: false, locked: false,
});

function quoteStep(state: PlayerState, cmd: PetCommand, context: Context, random?:PetV3Random) {
  const pets = state.pets ?? freshPets();
  const index = petRealmIndex(state.realm.realmId);
  const owner = PET_REALMS[index];
  const rows = owner && petStonePrices(owner);
  const pet = 'petId' in cmd ? pets.owned.find(p => p.petId === cmd.petId) : undefined;
  const next = pet && {...pet, aptitudes: {...pet.aptitudes}, ...(pet.v3?{v3:copyPetV3Progress(pet.v3)}:{})};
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
  const checkSpecies = (species: PetSpecies) => {
    require(canAdopt(), 'pet_join_sect_required');
    require(index >= (starterSpecies.includes(species) ? 0 : 1), 'pet_species_locked');
  };
  const checkAdopt = (species: PetSpecies) => {
    checkSpecies(species);
    require(pets.owned.length < capacity, 'pet_bag_full');
    require(pets.nextPetId < Number.MAX_SAFE_INTEGER, 'pet_id_overflow');
  };
  // 预览按最高产出检查纳戒余量，不抽取随机数，也不向客户端承诺具体数量。
  const reserve: Grant = {};
  const dissolve = (species: PetSpecies, grade: number, quantity: number) => {
    const [min, max] = PET_V3.dissolveRanges[grade - 1];
    const id = 'pet_blood_' + species + '_wisp';
    if (!random) {
      reserve[id] = (reserve[id] ?? 0) + max * quantity;
      return;
    }
    for (let i = 0; i < quantity; i++)
      grant[id] = (grant[id] ?? 0) + min + Math.floor(random() * (max - min + 1));
  };
  const stacks = cmd.type === 'v3Bind' ? [{instanceId: cmd.instanceId, quantity: 1}]
    : cmd.type === 'v3DissolveUnbound' ? cmd.stacks : undefined;
  let bindSpecies: PetSpecies | undefined;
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

  const v3 = pets.rulesVersion === 3;
  if(v3 && ['train','absorb','breakthrough','refine','activatePotential','claimPotential','dispose','buyMaterial','exchangeOrb','exchangeFeed'].includes(cmd.type))require(false,'pet_obsolete_command');
  if(cmd.type.startsWith('v3'))require(v3,'pet_v3_required');
  if('petId' in cmd && cmd.type.startsWith('v3'))require(next?.v3,'pet_v3_required');
  try { switch (cmd.type) {
    case 'v3Gift': claim('v3Gift');grant.pet_marrow=20;break;
    case 'v3Train': {
      if(!next?.v3)break;
      const ownerRealm=petRealmIndex(state.realm.realmId);
      const ownerNode=ownerRealm<0?-1:PET_V3.realmStarts[ownerRealm]+10*state.realm.periodIndex+state.realm.layer-1;
      const trained=trainPetV3(next.v3,next.bloodStage,ownerNode);const price=artifactTraining(state, trained.qi, !!trained.pill);
      cost.qi=trained.pill?price.paid:soulDiscount(price.paid,soulBonus(state,'petCost'));
      if (price.refund) cost.qiRefund=price.refund;
      if (price.saved||price.paid>cost.qi) cost.qiSaved=price.saved+price.paid-cost.qi;
      if(trained.pill)cost.items[trained.pill]=trained.pillCount;
      next.v3=trained.next;break;
    }
    case 'v3Absorb':
      if(!next?.v3)break;
      if(next.v3.blood>=next.bloodStage*10){require(false,'pet_blood_full');break;}
      cost.items['pet_blood_'+next.speciesId+'_drop']=1;next.v3.blood++;break;
    case 'v3Combine':cost.items['pet_blood_'+cmd.speciesId+'_wisp']=10*cmd.quantity;grant['pet_blood_'+cmd.speciesId+'_drop']=cmd.quantity;break;
    case 'v3Transmute':
      require(cmd.from!==cmd.speciesId,'pet_blood_same');
      cost.items[petBloodWisp(cmd.from)]=PET_V3.bloodTransmute*cmd.quantity;grant[petBloodWisp(cmd.speciesId)]=cmd.quantity;break;
    case 'v3Refine':
      if(!next?.v3)break;
      cost.stones=petV3RefineCost(next.v3,next.bloodStage).stones;cost.items.pet_marrow=1;
      if(random)next.v3=refinePetV3(next.v3,next.bloodStage,random);break;
    case 'v3Evolve':
      if(!next?.v3)break;
      next.v3=evolvePetV3(next.v3,next.bloodStage,cmd.protection,cmd.keep);
      next.bloodStage=(next.bloodStage+1) as PetInstance['bloodStage'];
      if(cmd.protection)cost.items['pet_protect_'+cmd.protection]=1;break;
    case 'v3AptitudeLock':
      if(!next?.v3)break;
      if(cmd.locked&&next.v3.multipliers[cmd.stat]!==13500){require(false,'pet_only_gold_lock');break;}
      next.v3.locks=next.v3.locks.filter(x=>x!==cmd.stat);if(cmd.locked)next.v3.locks.push(cmd.stat);break;
    case 'v3PotentialAll':
      if(!next?.v3)break;
      {const price=petV3PotentialGroupCost(next.v3);cost.stones=price.stones;cost.items.pet_potential=price.pills;for(const tier of price.tiers)next.v3.potentialRanks[tier]++;}break;
    case 'v3Potential':
      if(!next?.v3)break;
      {const price=petV3PotentialCost(next.v3,cmd.tier);cost.stones=price.stones;cost.items.pet_potential=price.pills;next.v3.potentialRanks[cmd.tier]++;}break;
    case 'v3Buy':{
      requireDay();
      const blood=PET_SPECIES.find(s=>petBloodWisp(s)===cmd.itemId);
      if(blood){
        require(pets.owned.some(p=>p.speciesId===blood),'pet_blood_owner');
        require(petBloodBought(pets)+cmd.quantity<=PET_V3.bloodShop.limit,'pet_shop_limit');
        cost.stones=PET_V3.bloodShop.price*cmd.quantity;grant[cmd.itemId]=cmd.quantity;break;
      }
      const row=PET_V3.shop.find(x=>x.id===cmd.itemId);
      require(row,'pet_unknown_shop_item');if(!row)break;
      require(index>=row.realm,'pet_owner_realm_required');require((pets.shopV3?.[row.id]??0)+cmd.quantity<=row.limit,'pet_shop_limit');
      cost.stones=row.price*cmd.quantity;grant[row.id]=cmd.quantity;break;
    }
    case 'v3LegacyExchange':{
      const conversions:Record<string,[string,number]>={pet_essence:['pet_blood_'+cmd.speciesId+'_wisp',5],pet_fragment:['pet_blood_'+cmd.speciesId+'_wisp',2],pet_orb:['pet_potential',1],pet_coupon:['pet_marrow',1],pet_feed_qi:['pet_marrow',1],pet_feed_foundation:['pet_marrow',1],pet_feed_jindan:['pet_marrow',1],pet_feed_yuanying:['pet_marrow',1],pet_break_qi:['alchemy_foundation_pet',5],pet_break_foundation:['alchemy_jindan_pet',4],pet_break_jindan:['alchemy_yuanying_pet',3]};
      const row=conversions[cmd.itemId];require(row,'pet_unknown_legacy_item');if(!row)break;cost.items[cmd.itemId]=cmd.quantity;grant[row[0]]=row[1]*cmd.quantity;break;
    }
    case 'v3Dissolve':
      if(!next?.v3)break;
      require(canConsume(next),'pet_protected');
      dissolve(next.speciesId, next.bloodStage, 1);
      break;
    case 'v3Bind':
    case 'v3DissolveUnbound':
      for (const {instanceId, quantity} of stacks!) {
        const entry = state.inventory.find(i => i.instanceId === instanceId);
        const species = entry && unboundPetSpecies(entry.itemId);
        if (!entry || !species || entry.quantity < quantity) {
          require(false, 'pet_unbound_missing');
          break;
        }
        require(!entry.locked, 'item_locked');
        cost.items[entry.itemId] = (cost.items[entry.itemId] ?? 0) + quantity;
        if (cmd.type === 'v3Bind') {
          checkAdopt(species);
          bindSpecies = species;
        } else dissolve(species, 1, quantity);
      }
      break;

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
      if (pet) require(pet.v3 ? pet.v3.node<=petV3OwnerNode(state.realm) : petPermission(state, stage, pet.periodIndex), 'pet_owner_realm_required');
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
      if(freshNeed)cost.items[`alchemy_${realm}_pet`]=freshNeed;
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
    case 'claimHunts':
      // 巡猎玩法已下线；协议仍能解析旧客户端排队的指令，一律拒绝。
      require(false, 'pet_hunt_removed');
      break;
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
      require(v3, 'pet_v3_required');
      checkSpecies(cmd.speciesId);
      require(state.commerce.unlockedFloor >= 1, 'pet_pavilion_locked');
      require(pavilionPetPurchases(pets.day) < PET_PAVILION.limit, 'pet_shop_limit');
      cost.stones = PET_PAVILION.stones;
      grant[unboundPetItem(cmd.speciesId)] = 1;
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

  } catch(error) { require(false,error instanceof Error?error.message:'pet_invalid_command'); }
  if(v3){
    if(cmd.type==='claimSect'){delete grant.pet_coupon;delete grant.pet_essence;grant.pet_marrow=2;}
    if(['starter','claimPending','claimMilestone'].includes(cmd.type)){delete grant.pet_coupon;delete grant.pet_essence;}
    if(next?.v3){next.king=petV3Qualified(next.v3,'king');next.emperor=petV3Qualified(next.v3,'emperor');}
  }
  const inventory = Object.entries(cost.items).map(([itemId, required]) =>
    ({itemId, required, available: countUnlockedItem(state, itemId)}));
  require(mainCapacity(state) >= cost.qi, 'pet_qi_capacity');
  require(state.spiritQi >= cost.qi, 'pet_qi_insufficient');
  require(state.resources.spiritStone >= unitsToMicros(cost.stones), 'pet_stones_insufficient');
  require(inventory.every(item => item.available >= item.required), 'pet_materials_insufficient');
  return {
    cost, grant, missing, target: next, stacks, bindSpecies, reserve,
    capacity: {used: pets.owned.length, maximum: capacity},
    qi: {cost: cost.qi, available: state.spiritQi, capacity: mainCapacity(state), minArrayLevel: cost.qi === 0 ? null : state.qiEconomyRulesVersion
      ? (state.qiV2 ? qiV2MinArray(soulCapacityNeeded(state,cost.qi)) : minimumQiArrayLevel(cost.qi)) : SPIRIT_ARRAY_LEVELS.find(row => row.poolCapacity >= cost.qi)?.level ?? null},
    stones: {cost: cost.stones, costMicro: unitsToMicros(cost.stones), availableMicro: state.resources.spiritStone},
    inventory,
    current: pet && {form: petForm(pet.speciesId, pet.bloodStage), stats: getPetPanel(pet)},
    preview: next && {form: petForm(next.speciesId, next.bloodStage), stats: getPetPanel(next)},
  };
}

function executeStep(state: PlayerState, cmd: PetCommand, context: Context, random?:PetV3Random) {
  const plan = quoteStep(state, cmd, context, random);
  if (plan.missing.length) return rejectAction(state, plan.missing[0]);
  let wallet = {...state, spiritQi: state.spiritQi - plan.cost.qi + (plan.cost.qiRefund ?? 0),
    resources: {...state.resources, spiritStone: state.resources.spiritStone - unitsToMicros(plan.cost.stones)}};
  // 纳戒认主和解灵只消费选中的实例。不能从其他同种堆叠补扣。
  for (const row of plan.stacks ?? []) {
    const result = removeItem(wallet, row.instanceId, row.quantity);
    if (!result.ok) return rejectAction(state, result.reason);
    wallet = result.nextState;
  }
  for (const cost of plan.stacks ? [] : plan.inventory) {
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
  let space = wallet;
  for (const [id, quantity] of Object.entries(plan.reserve)) {
    const result = addItem(space, id, quantity);
    if (!result.ok) return rejectAction(state, result.reason);
    space = result.nextState;
  }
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
    if(pets.rulesVersion===3)pet.v3=newPetV3Progress(1,random??(()=>0));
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
      pets.day.purchases[cmd.speciesId] = (pets.day.purchases[cmd.speciesId] ?? 0) + 1;
      break;
    case 'v3Bind': adopt(plan.bindSpecies!); break;
    case 'exchangePet': adopt(cmd.speciesId); break;
    case 'active': pets.activePetId = cmd.petId; break;
    case 'lock': plan.target!.locked = cmd.locked; break;
    case 'breakthrough':
      record(plan.target!);
      if (cmd.sacrifice.type === 'pet') remove(cmd.sacrifice.petId);
      break;
    case 'v3Evolve':record(plan.target!);break;
    case 'v3Dissolve':remove(cmd.petId);break;
    case 'v3Gift':pets.claims.push('v3Gift');break;
    case 'v3Buy':pets.shopV3={...pets.shopV3,[cmd.itemId]:(pets.shopV3?.[cmd.itemId]??0)+cmd.quantity};break;
    case 'dispose': remove(cmd.petId); break;
    case 'claimPotential': pets.claims.push(cmd.potential); break;
    case 'claimMilestone': pets.claims.push(cmd.milestone); break;
    case 'claimSect':
      pets.claims = pets.claims.filter(id => !id.startsWith('sect:'));
      pets.claims.push(dayClaim(state, 'sect'));
      pets.day.rewardRealm ??= state.realm.realmId as PetRealm;
      break;
    case 'exchangeOrb': pets.day.purchases.pet_orb = 1; break;
    case 'buyMaterial': pets.day.purchases[cmd.itemId] = (pets.day.purchases[cmd.itemId] ?? 0) + cmd.quantity; break;
  }
  return {ok: true as const, nextState: normalizePets({...wallet, pets}), detail: plan};
}

export function getPetOffer(state: PlayerState, command: PetCommand, context: Context = {}) {
  const current = normalizePets(state);
  const plan = quoteStep(current, command, context);
  const max = ['train','absorb','v3Train','v3Absorb'].includes(command.type) && 'quantity' in command ? command.quantity : 1;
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
    if (result.detail.cost.qiRefund) cost.qiRefund = (cost.qiRefund ?? 0) + result.detail.cost.qiRefund;
    if (result.detail.cost.qiSaved) cost.qiSaved = (cost.qiSaved ?? 0) + result.detail.cost.qiSaved;
    cost.stones += result.detail.cost.stones;
    for (const [key, amount] of Object.entries(result.detail.cost.items))
      cost.items[key] = (cost.items[key] ?? 0) + amount;
    for (const [key, amount] of Object.entries(result.detail.grant))
      grant[key] = (grant[key] ?? 0) + amount;
    if(command.type==='v3Train' && result.detail.target?.v3 && petV3Node(result.detail.target.v3.node).layer===10){count++;stopReason='pet_period_bottleneck';break;}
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

const petPriceVersion = (state: PlayerState) => state.pets?.rulesVersion===3?PET_V3.priceVersion:state.qiV2
  ? `${PET_PRICE_VERSION}+${PET_QI_V2_PRICE_VERSION}` : PET_PRICE_VERSION;

function quoteSignature(state: PlayerState, command: PetCommand, offer: ReturnType<typeof getPetOffer>) {
  const dayBound = ['claimSect', 'buyMaterial', 'buyPet', 'exchangeOrb','v3Buy'].includes(command.type);
  return JSON.stringify([petPriceVersion(state), state.petSystemVersion ?? 1,
    state.realm.realmId, state.realm.periodIndex, state.realm.layer, state.sect.currentSectId, state.pets?.rulesVersion, state.pets?.owned.map(p=>[p.petId,p.speciesId,p.bloodStage,p.v3,p.locked]),
    dayBound ? state.stamina.lastResetDayKey : null, command, offer.count,
    offer.cost, offer.preview?.pet, offer.grant], (_key, value) => {
      // PostgreSQL JSONB 读回后对象键序会变化。固定所有嵌套对象的键序，保留数组顺序和原值。
      if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
      return Object.fromEntries(Object.keys(value).sort().map(k => [k, value[k]]));
    });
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
  let offer = getPetOffer(state, action.command, context);
  if (offer.count === 0) return rejectAction(state, offer.stopReason ?? 'invalid_pet_action');
  if (action.petQuote !== quoteSignature(state, action.command, offer)) return rejectAction(state, 'stale_pet_quote');
  if(state.pets?.rulesVersion===3 && petNeedsRandom(action.command)){
    if(!seed)return rejectAction(state,'pet_random_seed_required');
    let cursor=0;const random=()=>formationRoll(seed,cursor++);
    let current=state,count=0,stopReason:string|null=null;const cost=noCost(),grant:Grant={};
    const max=action.command.type==='v3Refine'?action.command.quantity:1;
    for(let i=0;i<max;i++){
      const old=action.command.type==='v3Refine'?current.pets!.owned.find(p=>p.petId===('petId' in action.command?action.command.petId:0))?.v3:undefined;
      const result=executeStep(current,action.command,context,random);
      if(!result.ok){stopReason=result.reason;break;}
      current=result.nextState;count++;cost.qi+=result.detail.cost.qi;cost.stones+=result.detail.cost.stones;
      for(const [id,n]of Object.entries(result.detail.cost.items))cost.items[id]=(cost.items[id]??0)+n;
      for(const [id,n]of Object.entries(result.detail.grant))grant[id]=(grant[id]??0)+n;
      if(old&&result.detail.target?.v3&&COMBAT_STAT_IDS.some(id=>!old.locks.includes(id) && result.detail.target!.v3!.multipliers[id]===13500)){stopReason='pet_new_gold';break;}
    }
    if(!count)return rejectAction(state,stopReason??'pet_invalid_command');
    const targetId='petId' in action.command?action.command.petId:null;
    const target=current.pets?.owned.find(p=>p.petId===targetId);
    offer={...offer,next:current,count,stopReason,cost,grant,preview:target?{pet:target,form:petForm(target.speciesId,target.bloodStage),stats:getPetPanel(target)}:undefined};
  }
  const next = offer.next;
  const pets = {...next.pets!, actionSerial: action.actionId};
  const previous = state.pets;
  const claims = pets.claims.filter(id => !previous?.claims.includes(id));
  if (action.command.type === 'migrate') claims.push('migration:pet-v2');
  return {ok: true as const, nextState: {...next, pets}, reason: undefined,
    detail: {kind: 'pet-action' as const, actionId: action.actionId, priceVersion: petPriceVersion(state),
      command: action.command.type, petQuote: action.petQuote, count: offer.count, stopReason: offer.stopReason,
      cost: offer.cost, grant: offer.grant, claimIds: claims, activePetId: pets.activePetId, result: offer.preview}};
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

