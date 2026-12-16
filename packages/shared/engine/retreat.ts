import { artifactCultivationBp } from './artifactLife';
import type { PlayerState } from '../types/player';
import { SECT_PROGRESSION } from './sectProgressionConfig';
import { getCultivationLayer, getCultivationPeriodCapPoints } from './cultivationCurve';
import { getBaseV3RateMicro, cultivationCostMicro, advanceCultivationLayersV3, getLegacyCultivationWeight } from './cultivationV3';
import { parseCultivationAmount } from './cultivationMoney';
import { clonePlayerState } from './state';
import { removeItem } from './inventory';
import { rejectAction, succeedAction } from './action';
import { TIME, REALMS } from './config';
import { validNumericState, CULTIVATION_WORK_SCALE, wholeCultivationMicro } from './numeric';
import { CULTIVATION_MICROS_PER_POINT } from './precision';
import { grantCultivation } from './cultivation';

export function getTimedCultivationPlan(p: PlayerState, seconds: number, token = true) {
  if (!validNumericState(p) || !Number.isSafeInteger(seconds) || seconds <= 0 || seconds > 9000)
    return {seconds, gainMicro: '0', reason: 'retreat_rules_required' as string | null};
  if (!SECT_PROGRESSION.realms.some((r) => r === p.realm.realmId))
    return {seconds, gainMicro: '0', reason: 'retreat_realm_required'};
  if (p.numericVersion !== 3) {
    const injured = p.injury.active && p.age < p.injury.healAtAge;
    const decaying = p.age >= p.lifespan.base + p.lifespan.bonusYears;
    const weight = getLegacyCultivationWeight(p, injured, decaying, p.age, !!p.cultivationBuff?.remainingSeconds);
    const raw = BigInt(Math.floor(weight)) * BigInt(CULTIVATION_MICROS_PER_POINT) * BigInt(seconds) /
      (BigInt(CULTIVATION_WORK_SCALE) * BigInt(TIME.cultivationRoundSeconds));
    if (raw > BigInt(Number.MAX_SAFE_INTEGER)) return {seconds,gainMicro:'0',reason:'retreat_storage_full'};
    const gain = wholeCultivationMicro(Number(raw));
    const preview = grantCultivation(p, gain);
    return {seconds, gainMicro:String(gain), reason: gain <= 0 || preview.cultivationGainedMicro !== gain ? 'retreat_storage_full' : null};
  }
  const rate = getBaseV3RateMicro(p, getCultivationLayer(p.realm, p.cultivationRulesVersion).basePerRoundPoints);
  const base = rate * BigInt(seconds);
  const bonusBp = artifactCultivationBp(p, token ? seconds : undefined);
  const gain = base * BigInt(10000 + bonusBp) / (10000n * BigInt(TIME.cultivationRoundSeconds));
  const room = cultivationCostMicro(getCultivationPeriodCapPoints(p)) - parseCultivationAmount(p.realm.cultivationMicro);
  return {seconds, ...(bonusBp && {bonusMicro: String(gain - base / BigInt(TIME.cultivationRoundSeconds))}), gainMicro: gain.toString(), reason: gain <= 0n || gain > room ? 'retreat_storage_full' : null};
}
function grantTimedCultivation(p: PlayerState, seconds: number, token = true) {
  const plan = getTimedCultivationPlan(p, seconds, token);
  if (plan.reason) return rejectAction(p, plan.reason);
  if (p.numericVersion !== 3) {
    const legacy = grantCultivation(p, Number(plan.gainMicro));
    return succeedAction(legacy.nextState, {...plan, layersAdvanced:legacy.layersAdvanced});
  }
  const next = clonePlayerState(p), gain = BigInt(plan.gainMicro);
  next.realm.cultivationMicro = (parseCultivationAmount(p.realm.cultivationMicro) + gain).toString();
  const ledger = next.cultivationV3!.ledger;
  ledger.retreatMicro = (BigInt(ledger.retreatMicro ?? '0') + gain).toString();
  const layersAdvanced = advanceCultivationLayersV3(next);
  return succeedAction(next, {...plan, layersAdvanced});
}
export const SECT_RETREAT_TIERS = ['foundation','jindan','yuanying'] as const;
export type SectRetreatTier = typeof SECT_RETREAT_TIERS[number];
export function getSectRetreatPlan(p: PlayerState, tier?: SectRetreatTier) {
  const realm = tier ?? SECT_RETREAT_TIERS.find((r) => r === p.realm.realmId);
  const eligible=realm && REALMS.findIndex(r=>r.id===p.realm.realmId)>=REALMS.findIndex(r=>r.id===realm);
  const seconds = realm ? SECT_PROGRESSION.retreat.dailySeconds[realm] : 0;
  const plan = getTimedCultivationPlan(p, seconds, false);
  const done = (p.sect.retreatDay ?? -1) >= p.sect.dayIndex;
  return {...plan, roomName: realm ? SECT_PROGRESSION.retreat.roomNames[realm] : '听息静室', done,
    reason: !p.sect.currentSectId ? 'not_in_sect' : !eligible ? 'retreat_realm_required' : done ? 'retreat_already_claimed' : plan.reason};
}
export function doDailySectRetreat(p: PlayerState, tier?: SectRetreatTier) {
  const plan = getSectRetreatPlan(p,tier);
  if (plan.reason) return rejectAction(p, plan.reason);
  const granted = grantTimedCultivation(p, plan.seconds, false);
  if (!granted.ok) return granted;
  granted.nextState.sect.retreatDay = p.sect.dayIndex;
  granted.nextState.sect.retreatReceipt = {day:p.sect.dayIndex,tier:tier ?? p.realm.realmId as SectRetreatTier,gainMicro:granted.detail.gainMicro};
  return succeedAction(granted.nextState, {...granted.detail, roomName: plan.roomName});
}
export function retreatTokensLeft(p: PlayerState) {
  const record = p.sect.retreatTokens;
  return SECT_PROGRESSION.retreat.dailyTokenLimit - (record?.day === p.sect.dayIndex ? record.used : 0);
}

// Apply one token at a time so crossing a layer uses the new rate on the next token.
export function useRetreatToken(p: PlayerState, instanceId: number, quantity = 1) {
  const entry = p.inventory.find(i => i.instanceId === instanceId);
  const seconds = entry && SECT_PROGRESSION.retreat.tokens[entry.itemId];
  if (!entry || !seconds) return rejectAction(p, 'item_missing');
  if (entry.locked) return rejectAction(p, 'item_locked');
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > entry.quantity)
    return rejectAction(p, 'invalid_quantity');
  const left = retreatTokensLeft(p);
  if (quantity > left) return rejectAction(p, 'retreat_token_limit');
  let next = p, gain = 0n, bonus = 0n, layersAdvanced = 0;
  for (let i = 0; i < quantity; i++) {
    const granted = grantTimedCultivation(next, seconds);
    if (!granted.ok) return rejectAction(p, granted.reason);
    next = granted.nextState;
    gain += BigInt(granted.detail.gainMicro);
    bonus += BigInt(granted.detail.bonusMicro ?? 0);
    layersAdvanced += granted.detail.layersAdvanced;
  }
  const removed = removeItem(next, instanceId, quantity);
  if (!removed.ok) return rejectAction(p, removed.reason);
  removed.nextState.sect.retreatTokens = {day:p.sect.dayIndex, used:SECT_PROGRESSION.retreat.dailyTokenLimit-left+quantity};
  return succeedAction(removed.nextState, {quantity, seconds:seconds*quantity, gainMicro:String(gain),
    ...(bonus && {bonusMicro:String(bonus)}), layersAdvanced, reason:null, itemId:entry.itemId, patterned:false, multiplier:1});
}
