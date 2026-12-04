import data from '../config/tribulationRates.json';
import { getRealmConfig, getBreakthroughPill, TRIBULATION } from './config';
import { getCultivationLayer, getCultivationTutorial } from './cultivationCurve';
import { cultivationCostMicro, debitCultivationV3 } from './cultivationV3';
import { parseCultivationAmount } from './cultivationMoney';
import { clonePlayerState } from './state';
import { normalizePets } from './petState';
import { meetsGrowthRealm } from './growthState';
import { CRAFTING_CONFIG } from './craftingConfig';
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
export function getTribulationPlan(state: PlayerState, pill?: Pick<TribulationOptions,'pillId'|'pillQuality'>) {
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
  // Existing pills and accumulated major-realm pity stay major-only. Small failures cannot farm major pity.
  const pillConfig = gate === 'realm' && pill?.pillId ? getBreakthroughPill(pill.pillId) : undefined;
  const pillBonus = pillConfig?.targetRealmId === nextRealm ? (pill?.pillQuality === 'patterned' ? pillConfig.patternedBonus : pillConfig.bonus) : 0;
  const failBonus = gate === 'realm' ? Math.min(state.breakthroughFailCount,TRIBULATION.maxFailBonusStacks)*TRIBULATION.failBonusPerFail : 0;
  const cost = cultivationCostMicro(step.nextCostPoints);
  const loss = cost * BigInt(data.failureLoss.numerator) / BigInt(data.failureLoss.denominator);
  return {gate,target,thunderCount:data.thunderCounts[gate],baseRate:basePercent/100,failBonus,pillBonus,
    successRate:Math.min(1,basePercent/100+failBonus+pillBonus),costMicro:cost.toString(),failureLossMicro:loss.toString(),
    weaknessRemainingMs:state.tribulation.weaknessRemainingMs,
    ready:state.tribulation.weaknessRemainingMs === 0 && parseCultivationAmount(state.realm.cultivationMicro) >= cost};
}

/** Called by existing realmBreakthrough action: exactly one server-private roll per entire encounter. */
export function attemptManualTribulation(state: PlayerState, options?: TribulationOptions): BreakthroughActionResult {
  const plan = getTribulationPlan(state,options);
  const reject = (reason: BreakthroughActionResult['reason']): BreakthroughActionResult => ({ok:false,nextState:state,reason});
  if (!plan) return reject('terminal_realm');
  if (plan.weaknessRemainingMs > 0) return reject('tribulation_weakness');
  if (!plan.ready) return reject('cultivation_not_full');
  if (options?.authoritativeRoll === undefined) return reject('missing_rng_params');
  if (!isValidAuthoritativeRoll(options.authoritativeRoll)) return reject('invalid_rng_params');
  if ((options.pillId !== undefined || options.pillQuality !== undefined) &&
      (plan.gate !== 'realm' || !options.pillId || getBreakthroughPill(options.pillId)?.targetRealmId !== plan.target.realmId))
    return reject('invalid_pill_for_realm');
  const success = options.authoritativeRoll < plan.successRate;
  const next = clonePlayerState(state);
  const amount = BigInt(success ? plan.costMicro : plan.failureLossMicro);
  debitCultivationV3(next,amount,!success);
  if (success) {
    next.realm = {...plan.target,cultivationMicro:next.realm.cultivationMicro};
    if (plan.gate === 'realm') {
      next.lifespan = {...next.lifespan,base:getRealmConfig(plan.target.realmId).baseLifespan};
      next.breakthroughFailCount = 0;
      next.injury = {active:false,healAtAge:0};
      if (meetsGrowthRealm(next,CRAFTING_CONFIG.artifact.unlockRealm)) next.natalArtifact.unlocked = true;
    }
  } else {
    next.tribulation!.weaknessRemainingMs = data.weaknessMs;
    if (plan.gate === 'realm') next.breakthroughFailCount++;
  }
  return {ok:true,nextState:normalizePets(next,false),detail:{kind:'realm-tribulation',gate:plan.gate,
    thunderCount:plan.thunderCount,success,successRate:plan.successRate,roll:options.authoritativeRoll,
    failBonusApplied:plan.failBonus,pillBonusApplied:plan.pillBonus,fromRealmId:state.realm.realmId,
    toRealmId:plan.target.realmId,consumedCultivationMicro:amount.toString(),failCountAfter:next.breakthroughFailCount,
    ...(options.pillId ? {pillUsedId:options.pillId} : {})}};
}
