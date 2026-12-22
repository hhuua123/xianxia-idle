import {soulEscape} from './soulEffects';
import {gardenTribulationBonus} from './gardenEffects';
import { createPlayerCombatUnit } from './stats';
import { systemTribulationBonus } from './systemEffects';
import { runBattle } from './combatEngine';
import data from '../config/tribulationRates.json';
import { getRealmConfig, getPojingPillForRealm, POJING, TRIBULATION } from './config';
import { countUnlockedItem, removeItem } from './inventory';
import { getCultivationLayer, getCultivationTutorial } from './cultivationCurve';
import { cultivationCostMicro, debitCultivationV3 } from './cultivationV3';
import { parseCultivationAmount } from './cultivationMoney';
import { clonePlayerState } from './state';
import { normalizePets } from './petState';
import { meetsGrowthRealm } from './growthState';
import { artifactTribulationBonus } from './artifactLife';
import { isValidAuthoritativeRoll } from './prng';
import type { PlayerState } from '../types/player';
import type { BreakthroughActionResult, TribulationOptions } from './breakthrough';

export const TRIBULATION_RULES_VERSION = 1 as const;
export const TRIBULATION_RATES = data;
export type TribulationGate = 'layer' | 'period' | 'realm';
const formalRealm = (id: string): id is keyof typeof data.realms => Object.hasOwn(data.realms, id);
for (const [id, rates] of Object.entries(data.realms)) {
  const config = getRealmConfig(id as keyof typeof data.realms);
  if (rates.layerPercent.length !== config.periodNames.length || rates.periodPercent.length !== config.periodNames.length - 1 ||
      [...rates.layerPercent,...rates.periodPercent,rates.realmPercent].some(p => !Number.isInteger(p) || p < 10 || p > 100))
    throw new Error(`Invalid tribulation probabilities: ${id}`);
}

/** Preserve all assets and node progress; historical settlement remains explicitly unversioned. */
export function enableManualTribulation(state: PlayerState): PlayerState {
  if (state.numericVersion !== 3 || state.tribulation) return state;
  return {...state, tribulation: {version:TRIBULATION_RULES_VERSION,weaknessRemainingMs:0}};
}

/** A single shared quote for readiness, base probability and target; no UI formulas. */
export function getTribulationPlan(state: PlayerState, pillCount = 0, demonPillCount = 0) {
  if (state.tribulation?.version !== TRIBULATION_RULES_VERSION || state.numericVersion !== 3 || getCultivationTutorial(state) || !formalRealm(state.realm.realmId)) return null;
  const {realmId,periodIndex,layer} = state.realm;
  const config = getRealmConfig(realmId);
  const step = getCultivationLayer(state.realm,state.cultivationRulesVersion);
  if (step.nextCostPoints === null) return null; // Future rates do not unlock future realms.
  const gate: TribulationGate = layer < config.layersPerPeriod ? 'layer' : periodIndex < config.periodNames.length - 1 ? 'period' : 'realm';
  const nextRealm = gate === 'realm' ? config.nextRealmId : realmId;
  if (nextRealm === null) return null;
  const target = {realmId:nextRealm,periodIndex:gate === 'realm' ? 0 : periodIndex + (gate === 'period' ? 1 : 0),layer:gate === 'layer' ? layer+1 : 1};
  const rates = data.realms[realmId];
  const basePercent = gate === 'layer' ? rates.layerPercent[periodIndex] : gate === 'period' ? rates.periodPercent[periodIndex] : rates.realmPercent;
  // 破境丹：本境界品级，每颗固定加成；小层/中阶段与大境界各有单次上限。
  const pill = getPojingPillForRealm(realmId);
  const failBonus = Math.min(state.breakthroughFailCount,TRIBULATION.maxFailBonusStacks)*TRIBULATION.failBonusPerFail;
  const maxPills = pill ? Math.min(10,Math.max(0,Math.ceil((100-basePercent-Math.round(failBonus*100))/10))) : 0;
  // 心魔丹按当前境界使用；炼气尚无独立丹药，沿用最低品阶筑基心魔丹。
  const demonRealm = realmId === 'qi' ? 'foundation' : realmId;
  const demonPillId=gate==='realm' ? `alchemy_${demonRealm}_demon` : null;
  const demonPillsAvailable=demonPillId ? countUnlockedItem(state,demonPillId) : 0;
  const validDemonCount=Number.isSafeInteger(demonPillCount)&&demonPillCount>=0&&demonPillCount<=(gate==='realm'?10:0);
  const demonStrength=(120-5*demonPillCount)/100;
  const pillsAvailable = pill ? countUnlockedItem(state, pill.id) : 0;
  const validPillCount = Number.isSafeInteger(pillCount) && pillCount >= 0 && pillCount <= maxPills;
  const pillBonus = validPillCount ? pillCount * POJING.bonusPerPill : 0;
  // 系统·渡劫堪破：常驻成功率加成。
  const systemBonus = systemTribulationBonus(state);
  const cost = cultivationCostMicro(step.nextCostPoints);
  const loss = cost * BigInt(data.failureLoss.numerator) / BigInt(data.failureLoss.denominator);
  const protectedBySoul=soulEscape(state,gate);
  return {gate,protectedBySoul,target,demonPillId,demonPillsAvailable,demonStrength,validDemonCount,demonPillCount,thunderCount:data.thunderCounts[gate],baseRate:basePercent/100,failBonus,pillBonus,
    pillId:pill?.id ?? null,maxPills,pillsAvailable,pillCount:validPillCount ? pillCount : 0,validPillCount,
    systemBonus,gardenBonus:gardenTribulationBonus(state),artifactBonus:artifactTribulationBonus(state),successRate:Math.min(1,basePercent/100+failBonus+pillBonus+systemBonus+artifactTribulationBonus(state)+gardenTribulationBonus(state)),costMicro:cost.toString(),failureLossMicro:protectedBySoul?"0":loss.toString(),
    weaknessRemainingMs:Math.max(state.tribulation.weaknessRemainingMs, state.spiritEyes?.remainingMs ?? 0),
    ready:!state.spiritEyes?.remainingMs && state.tribulation.weaknessRemainingMs === 0 && parseCultivationAmount(state.realm.cultivationMicro) >= cost};
}

/** Called by existing realmBreakthrough action: exactly one server-private roll per entire encounter. */
export function attemptManualTribulation(state: PlayerState, options?: TribulationOptions): BreakthroughActionResult {
  const plan = getTribulationPlan(state,options?.pillCount ?? 0,options?.demonPillCount ?? 0);
  const reject = (reason: BreakthroughActionResult['reason']): BreakthroughActionResult => ({ok:false,nextState:state,reason});
  if (!plan) return reject('terminal_realm');
  if (plan.weaknessRemainingMs > 0) return reject('tribulation_weakness');
  if (!plan.ready) return reject('cultivation_not_full');
  if (options?.authoritativeRoll === undefined) return reject('missing_rng_params');
  if (!isValidAuthoritativeRoll(options.authoritativeRoll)) return reject('invalid_rng_params');
  if (!plan.validPillCount) return reject('invalid_pill_for_realm');
  if (plan.pillCount > plan.pillsAvailable) return reject('pill_missing');
  if(!plan.validDemonCount)return reject('invalid_pill_for_realm');
  if(plan.demonPillCount>plan.demonPillsAvailable)return reject('pill_missing');
  let demonBattle: import('../types/combat').BattleResult|undefined;
  if(plan.gate==='realm') {
    const solo=clonePlayerState(state);solo.companions.activeIds=[];if(solo.pets)solo.pets.activePetId=null;
    const player=createPlayerCombatUnit(solo);
    const enemy={...player,id:'inner_demon',name:'心魔化身',health:player.stats.health*plan.demonStrength,stats:{...player.stats,health:player.stats.health*plan.demonStrength,attack:player.stats.attack*plan.demonStrength}};
    demonBattle=runBattle(player,enemy,options.battleSeed??{keyLow:Math.floor(options.authoritativeRoll*4294967295),keyHigh:0x616c6368});
  }
  const success = (!demonBattle || demonBattle.winner==='player') && options.authoritativeRoll < plan.successRate;
  // 服下的破境丹无论成败都消耗；只扣未锁定的堆叠。
  let next = clonePlayerState(state);
  if(next.estate?.garden?.incense?.id==='heaven')next.estate.garden.incense=null;
  for (let left = plan.pillCount; left > 0;) {
    const stack = next.inventory.find((i) => i.itemId === plan.pillId && !i.locked)!;
    const n = Math.min(stack.quantity, left), removed = removeItem(next, stack.instanceId, n);
    if (!removed.ok) return reject(removed.reason as BreakthroughActionResult['reason']);
    next = removed.nextState;
    left -= n;
  }
  for(let left=plan.demonPillCount;left>0;) {
    const stack=next.inventory.find(i=>i.itemId===plan.demonPillId&&!i.locked)!;
    const n=Math.min(left,stack.quantity),removed=removeItem(next,stack.instanceId,n);
    if(!removed.ok)return reject('pill_missing');next=removed.nextState;left-=n;
  }
  if(demonBattle)next.tribulation={...next.tribulation!,demonBattle};
  const amount = BigInt(success ? plan.costMicro : plan.failureLossMicro);
  debitCultivationV3(next,amount,!success);
  if (success) {
    if(plan.gate!=="layer")delete next.tribulation!.escaped;
    next.breakthroughFailCount = 0;
    next.realm = {...plan.target,cultivationMicro:next.realm.cultivationMicro};
    if (plan.gate === 'realm') {
      next.lifespan = {...next.lifespan,base:getRealmConfig(plan.target.realmId).baseLifespan};
      next.breakthroughFailCount = 0;
      next.injury = {active:false,healAtAge:0};
    }
  } else {
    if(plan.protectedBySoul)next.tribulation!.escaped=true;
    else next.tribulation!.weaknessRemainingMs = data.weaknessMs;
    next.breakthroughFailCount++;
  }
  return {ok:true,nextState:normalizePets(next,false),detail:{kind:'realm-tribulation',gate:plan.gate,
    ...(demonBattle?{demonBattle,demonStrength:plan.demonStrength}:{}),thunderCount:plan.thunderCount,success,successRate:plan.successRate,roll:options.authoritativeRoll,
    failBonusApplied:plan.failBonus,pillBonusApplied:plan.pillBonus,fromRealmId:state.realm.realmId,
    toRealmId:plan.target.realmId,consumedCultivationMicro:amount.toString(),failCountAfter:next.breakthroughFailCount,...(!success&&plan.protectedBySoul?{escaped:true}:{}),
    ...(plan.pillCount ? {pillUsedId:plan.pillId!,pillsUsed:plan.pillCount} : {})}};
}
