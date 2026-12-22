import {executeFoundry} from './foundry';
import {executeMifa} from './mifa';
import {readWorldLetter} from './worldLetters';
import {executeEstate} from './estate';
import {executeArtifact} from './artifacts';
import {executeTravel} from './cloudTravel';
import {buyProgressionSupply} from './progressionSupplies';
import {discardConsumable} from './inventory';
import {learnBlueprint} from './blueprint';
import {executeForging,useRingBag} from './forging';
import {sweepWendingTower} from './trial';
import {challengeXuanlu,sweepXuanlu} from './xuanlu';
import { learnModule } from './guide';
import {fightTianchuan, autoRunSecretRealm} from './explore';
import { doDailySectRetreat, challengeHeartBarrier } from './retreat';
import { buyWorkshopTool } from './sectProgression';
import { getServantRecruitPlan, recruitCaveServant } from './caveV2';
import { getQiPoolExchangePlan, exchangeQiPool } from './qiV2';
import { executePetAction } from './pet';
import { getQiWithdrawalPlan, withdrawQiEconomy } from './qiEconomy';
import { completeStory } from './story';
// index.ts 在本文件之后才导出以下模块；经 CJS 加载时 g.* 尚未就绪（循环引用），故直接引入。
import { equipTitle } from './title';
import { executeDailyRealm } from './secretRealms';
import {executeDisciples} from './disciples';
import { executeSpiritPool } from './spiritEyes';
import { injuryMs, MARKET_INJURY_MESSAGE } from './spiritEyeRules';
import { executeSumeru } from './sumeru';
import { executeFishing } from './fishing';
import { executeSystem } from './system';
import * as g from '../index';
import type { ClientAction } from '../types/sync';
export interface ReplayResult {
  ok: boolean;
  nextState: g.PlayerState;
  reason?: string;
  detail?: unknown;
}
/** The caller supplies a private per-action seed; this function never accepts a reported result. */
/** Bind the confirmed intent to the economy version and its exact target/price. */
export function qiActionQuote(state: g.PlayerState, action: ClientAction): string | null {
  if (!state.qiEconomyRulesVersion) return null;
  let fields: unknown[];
  switch (action.kind) {
    case 'upgradeRoot': {
      const plan = g.getSpiritRootUpgradePlan(state, action.element);
      fields = [action.element, plan.stage, plan.nextStage, plan.qiCost, plan.discountRate];
      break;
    }
    case 'upgradeArray': {
      const plan = g.getSpiritArrayUpgradePlan(state);
      fields = [plan.level, plan.next?.level, plan.cost];
      break;
    }
    case 'upgradeFacility': {
      const plan = g.getFacilityUpgradePlan(state, action.facility);
      fields = [action.facility, plan.level, plan.upgrade?.level, plan.upgrade?.cost, ...(state.qiV2?.warehouseRulesVersion ? [state.qiV2.warehouseRulesVersion] : [])];
      break;
    }
    case 'recruitServant': {
      const plan = getServantRecruitPlan(state,action.quantity);
      fields = [plan.paid,plan.cost,...(action.quantity === undefined ? [] : [action.quantity])];
      break;
    }
    case 'exchangeQiPool': {
      const plan = getQiPoolExchangePlan(state,action.itemId,action.quantity);
      fields = [plan.itemId,plan.quantity,plan.cost,plan.day,plan.remaining];
      break;
    }
    case 'withdrawQi': {
      const plan = getQiWithdrawalPlan(state, action.from, action.resource);
      fields = [action.from, action.resource, action.amount, plan.arrayLevel, plan.facilityLevel];
      break;
    }
    case 'skill': {
      const command = action.command;
      if (command.type !== 'upgrade' && command.type !== 'evolve') return null;
      const learned = g.getLearnedGongfa(state, command.skillId);
      const cost = command.type === 'upgrade' ? learned?.row.upgradeToNextQiCost : learned?.skill.evolution?.spiritQi;
      const payment = typeof cost === 'number' ? g.getGongfaPayment(state, cost, command.type === 'upgrade') : null;
      fields = [command.type, command.skillId, learned?.form.tier, learned?.row.level, payment?.cost, payment?.creditSpent];
      break;
    }
    default: return null;
  }
  return JSON.stringify([state.qiEconomyRulesVersion, action.kind, ...fields,
    ...(state.qiV2?.balanceVersion ? [{caveArrayBalance:state.qiV2.balanceVersion}] : [])]);
}

export function withQiActionQuote(state: g.PlayerState, action: ClientAction): ClientAction {
  const quote = qiActionQuote(state, action);
  if (!quote) return action;
  if (action.kind === 'skill' && (action.command.type === 'upgrade' || action.command.type === 'evolve'))
    return { ...action, command: { ...action.command, quote } };
  switch (action.kind) {
    case 'upgradeRoot': case 'upgradeArray': case 'upgradeFacility': case 'withdrawQi': case 'recruitServant': case 'exchangeQiPool':
      return { ...action, quote };
    default: return action;
  }
}

export function replayAction(
  p: g.PlayerState,
  a: ClientAction,
  seed: g.BattleSeed,
  authoritativeNowMs?: number,
): ReplayResult {
  const reject = (reason: string): ReplayResult => ({
    ok: false,
    nextState: p,
    reason,
  });
  if (injuryMs(p) && (a.kind==='commerce' || a.kind==='spiritPool' ||
      a.kind==='sumeru' && a.command.type==='start' ||
      a.kind==='world' && a.command.type==='mifaBuy' ||
      a.kind==='pet' && a.command.type==='buyPet' ||
      a.kind==='growth' && a.command.type==='buySupply' && a.command.street ||
      a.kind==='growth' && a.command.type==='estate' && a.command.intent.type==='auction'))
    return reject(MARKET_INJURY_MESSAGE);
  const expectedQuote = qiActionQuote(p, a);
  const receivedQuote = a.kind === 'skill'
    ? ('quote' in a.command ? a.command.quote : undefined)
    : ('quote' in a ? a.quote : undefined);
  if (expectedQuote !== (receivedQuote ?? null)) return reject('stale_qi_quote');
  switch (a.kind) {
    case 'travel': return executeTravel(p,a.seq,a.command,seed,authoritativeNowMs);
    case 'artifact': return executeArtifact(p,a.serial,a.intent,seed,authoritativeNowMs);
    case 'dailyRealm': return executeDailyRealm(p,a.command,seed);
    case 'disciples': return executeDisciples(p,a.command,a.serial,a.day,seed,authoritativeNowMs);
    case 'spiritPool': return executeSpiritPool(p,a,seed);
    case 'sumeru': return executeSumeru(p,a.command,seed,authoritativeNowMs);
    case 'fishing': return executeFishing(p,a.command,seed,authoritativeNowMs);
    case 'system': return executeSystem(p,a.command,seed);
    case 'pet': return executePetAction(p, a, {}, seed);
    case 'sellGongfaBook': return g.sellGongfaBook(p, a.instanceId, a.quantity);
    case 'equipTitle': return equipTitle(p, a.titleId);
    case 'story': return completeStory(p, a.command.storyId, a.command.endingId);
    case 'sect': {
      const c = a.command;
      switch (c.type) {
        case 'join':
          return g.joinSect(p, c.sectId);
        case 'promote':
          return g.promoteSectRank(p);
        case 'salary':
          return g.claimSectSalary(p);
        case 'bounty':
          return g.completeSectBounty(p, c.bountyId, seed);
        case 'deepRetreat': return challengeHeartBarrier(p, c.day, c.floor, seed);
        case 'retreat': return doDailySectRetreat(p,c.tier);
        case 'buyWorkshopTool': return buyWorkshopTool(p, c.profession, c.itemId);
        case 'preach':
          return g.doDailyPreach(p);
        case 'buy':
          return g.buySectShopItem(p, c.sectId, c.itemId, c.quantity);
        case 'study':
          return g.redeemSectManual(p, c.itemId);
        case 'dutyStart':
          return g.startSectDuty(p, c.dutyId);
        case 'dutyChange':
          return g.scheduleDutyChange(p, c.change, c.when);
        case 'dutyCancel':
          return g.cancelDutyChange(p);
        case 'betray':
          return g.betraySect(p);
        case 'appease':
          return g.appeaseSectHostility(p, c.sectId, c.method);
        case 'tournament':
          return g.enterSectTournament(p, c.scope, c.track, seed);
      }
    }
    case 'skill': {
      const c = a.command;
      switch (c.type) {
        case 'learn':
          return g.learnSkillFromManual(p, c.instanceId);
        case 'gear':
          return g.equipGear(p, c.instanceId);
        case 'upgrade':
          return g.upgradeSkill(p, c.skillId);
        case 'evolve':
          return g.evolveGongfa(p, c.skillId);
        case 'passive':
          return g.togglePassiveSkill(p, c.skillId);
        case 'origin':
          return g.equipOriginSkill(p, c.skillId);
        case 'order':
          return g.setActiveSkillOrder(p, c.ids);
        case 'unequip':
          return g.unequipGear(p, c.slot);
      }
    }
    case 'growth': {
      const c = a.command;
      switch (c.type) {
        case 'buySupply': return buyProgressionSupply(p,c.itemId,c.quantity,c.street);
        case 'forging': return executeForging(p,c,seed);
        case 'readWorldLetter': return readWorldLetter(p,c.id);
        case 'estate': return executeEstate(p,c.intent,c.revision,seed);
        case 'alchemy': return g.executeAlchemy(p,c,seed);
        case 'craft':
          return {ok:false,nextState:p,reason:'use_alchemy_workshop'};
        case 'enhance':
          return g.enhanceEquipment(p, c.slot, seed, c.quote);
        case 'refine':
          return reject('use_cave_workshop');
        case 'donate':
          return g.rejectAction(p, 'sect_donation_removed');
        case 'contract':
          // 旧版灵兽契约已下架，旧客户端残留的契约请求一律拒绝。
          return g.rejectAction(p, 'legacy_pet_retired');
        case 'learnBlueprint': return learnBlueprint(p,c.instanceId);
        case 'useRingBag': return useRingBag(p,c.instanceId,c.quantity);
        case 'discardConsumable': return discardConsumable(p,c.instanceId,c.itemId,c.quantity);
        case 'usePill':
          return g.useCraftedPill(p, c.instanceId,c.quantity);
        case 'companions':
          return g.setActiveCompanions(p, c.ids);
        case 'feedCompanion':
          return g.feedPillToCompanion(p, c.companionId, c.pillInstanceId);
      }
    }
    case 'map': {
      const c = a.command;
      switch (c.type) {
        case 'lesson': return learnModule(p, c.module);
        case 'streetFight': return fightTianchuan(p, c.stage, seed);
        case 'travel':
          return g.travelToNode(p, c.nodeId);
        case 'move':
          return g.moveMudRoom(p, c.roomId);
        case 'explore':
          return g.exploreSecretRealm(p, c.realmId, seed, c.path);
        case 'retreat':
          return g.retreatExpedition(p, c.realmId);
        case 'choice':
          return g.resolveSecretEncounter(p, c.choiceIndex, seed);
        case 'chest':
          return g.claimMilestoneChest(p, c.realmId, c.milestone);
        case 'autoRun': return autoRunSecretRealm(p,c.realmId,seed);
        case 'sweep':
          return g.sweepSecretRealm(p, c.realmId, c.times, seed, c.autoSellEquipment);
        case 'cityBuy':
          return g.buyCityItem(p, c.itemId, c.inheritance, c.quantity);
        case 'appease':
          return g.appeaseCitySect(p, c.sectId, c.method);
      }
    }
    case 'commerce': {
      const c = a.command;
      switch (c.type) {
        case 'bribe':
          return g.bribeGatekeeper(p);
        case 'challenge':
          return g.challengeCommerceGolem(p, c.golemId, seed);
        case 'buy':
          return g.buyCommerceItem(p, c.locationId, c.itemId, c.quantity);
      }
    }
    case 'world': {
      const c = a.command;
      switch (c.type) {
        case 'foundry':return executeFoundry(p,c,seed);
        case 'mifaBuy':case 'mifaStudy':case 'mifaGuard':case 'mifaSolve':case 'mifaLearn':return executeMifa(p,c,seed);
        case 'forbidden':
          return g.challengeSectForbidden(p, c.floor, seed, c.inheritance);
        case 'xuanluChallenge':return challengeXuanlu(p,c.floor,c.actionId,seed);
        case 'xuanluSweep':return sweepXuanlu(p,c.floors,c.dayKey,c.actionId,seed);
        case 'tower':
          return g.challengeWendingTower(p, c.floor, seed);
        case 'arena':
          return g.challengeSwordArena(p, c.sectId, seed, c.realmId);
        case 'arenaLadder':
          return g.challengeArenaLadder(p, c.realmId, c.streak, seed);
        case 'towerSweep': return sweepWendingTower(p,c.floors);
        case 'towerSalary':
          return g.claimWendingDailyReward(p, p.stamina.lastResetDayKey);
        case 'portal':
          return g.prepareDajinPortal(p);
      }
    }
    case 'testRoots':
      return g.testSpiritRoots(p, seed.keyLow, seed.keyHigh);
    case 'midBreakthrough':
      return g.attemptMidStageBreakthrough(p);
    case 'realmBreakthrough': {
      // 破境丹的校验与扣除都在渡劫引擎内完成。
      return g.attemptRealmBreakthrough(p, {
        pillCount: a.pillCount, demonPillCount:a.demonPillCount, battleSeed:seed,
        authoritativeRoll: g.keyedUniform(seed.keyLow, seed.keyHigh, 0),
      });
    }
    case 'upgradeRoot':
      return g.upgradeSpiritRoot(p, a.element);
    case 'upgradeArray':
      return g.upgradeSpiritArray(p);
    case 'assign':
      return g.assignServants(p, a.facility, a.amount);
    case 'balance':
      return g.autoBalanceFood(p);
    case 'preset':
      return g.applyCavePreset(p, a.id);
    case 'upgradeFacility':
      return g.upgradeCaveFacility(p, a.facility);
    case 'recruitServant': return recruitCaveServant(p,a.quantity);
    case 'exchangeQiPool': return exchangeQiPool(p,a.itemId,a.quantity);
    case 'withdrawQi':
      return withdrawQiEconomy(p, a.from, a.resource, a.amount);
    case 'refineOre':
      return g.refineRawOre(p, a.amount, seed.keyLow, seed.keyHigh, 0);
    case 'encounter':
      return g.resolveEncounterChoice(p, a.instanceId, a.choiceIndex, seed.keyLow);
    case 'dismissEncounter':
      return g.dismissEncounter(p, a.instanceId);
    case 'lockItem':
      return g.toggleItemLock(p, a.instanceId);
    case 'sell':
      return g.batchSellByQuality(p, a.quality);
    case 'sellEquipmentInstances':
      return g.sellEquipmentInstances(p, a.instanceIds);
  }
}
