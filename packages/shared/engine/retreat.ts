import { eyeValue } from './spiritEyeRules';
import { artifactCultivationBp } from './artifactLife';
import type { PlayerState } from '../types/player';
import { SECT_PROGRESSION } from './sectProgressionConfig';
import { getCultivationLayer, getCultivationPeriodCapPoints } from './cultivationCurve';
import { getBaseV3RateMicro, cultivationCostMicro, advanceCultivationLayersV3, getLegacyCultivationWeight } from './cultivationV3';
import { parseCultivationAmount } from './cultivationMoney';
import { clonePlayerState, createInitialEquipmentSlots } from './state';
import { createPlayerCombatUnit } from './stats';
import { runBattle } from './combatEngine';
import type { BattleSeed } from '../types/combat';
import { removeItem } from './inventory';
import { rejectAction, succeedAction } from './action';
import { TIME, REALMS } from './config';
import { validNumericState, CULTIVATION_WORK_SCALE, wholeCultivationMicro } from './numeric';
import { CULTIVATION_MICROS_PER_POINT } from './precision';
import { grantCultivation } from './cultivation';

export const HEART_BARRIERS = SECT_PROGRESSION.retreat.heartBarriers;

export function getTimedCultivationPlan(p: PlayerState, seconds: number, token = true) {
  const barrier = !token && HEART_BARRIERS.some(row => row.seconds === seconds);
  if (!validNumericState(p) || !Number.isSafeInteger(seconds) || seconds <= 0 || (seconds > 9000 && !barrier))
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

export function getDeepRetreatPlan(p: PlayerState) {
  const day = p.sect.dayIndex;
  const last = p.sect.deepRetreat?.day === day ? p.sect.deepRetreat : undefined;
  const cleared = last?.gains.length ?? 0;
  const failed = !!last && last.report.winner !== 'player';
  const reduction = eyeValue(p,'heart');
  const stages = HEART_BARRIERS.map(row=>({...row,strength:row.strength*(100-reduction)/100}));
  const stage = failed ? undefined : stages[cleared];
  const eligible = !!p.sect.currentSectId && (p.realm.realmId === 'jindan' || p.realm.realmId === 'yuanying');
  const reward = eligible && stage ? getTimedCultivationPlan(p, stage.seconds, false) : undefined;
  return {
    day, last, cleared, failed, eligible, stages, reduction, floor: cleared + 1, stage, gainMicro: reward?.gainMicro,
    reason: !eligible ? 'deep_retreat_unavailable' : !stage ? 'deep_retreat_changed' : reward?.reason,
  };
}

// 与渡劫心魔一致，仅气血、攻击按强度缩放。先卸下装备和助战，再从同一个快照复制功法和法宝。
export function heartBarrierDuel(p: PlayerState, strength: number) {
  const solo = clonePlayerState(p);
  solo.equipmentSlots = createInitialEquipmentSlots();
  solo.companions.activeIds = [];
  if (solo.pets) solo.pets.activePetId = null;
  const player = createPlayerCombatUnit(solo);
  const enemy = structuredClone(player);
  enemy.id = 'heart_barrier';
  enemy.name = '心障';
  enemy.health = enemy.stats.health = player.stats.health * (strength / 100);
  enemy.stats.attack = player.stats.attack * (strength / 100);
  return { player, enemy };
}

export function challengeHeartBarrier(p: PlayerState, day: number, floor: number, seed: BattleSeed) {
  const plan = getDeepRetreatPlan(p);
  if (day !== plan.day || floor !== plan.floor || !plan.stage) return rejectAction(p, 'deep_retreat_changed');
  if (plan.reason) return rejectAction(p, plan.reason);
  const { player, enemy } = heartBarrierDuel(p, plan.stage.strength);
  const report = runBattle(player, enemy, seed);
  const gains = [...(plan.last?.gains ?? [])];
  let next: PlayerState;
  if (report.winner === player.id) {
    const reward = grantTimedCultivation(p, plan.stage.seconds, false);
    if (!reward.ok) return reward;
    next = reward.nextState;
    gains.push(reward.detail.gainMicro);
  } else {
    next = clonePlayerState(p);
  }
  next.sect.deepRetreat = { day, floor, gains, report };
  return succeedAction(next, next.sect.deepRetreat);
}
