import { validPurchaseQuantity } from './purchase';
import { SECT_PROGRESSION } from './sectProgressionConfig';
import { completeProgressionBounty } from './sectProgression';
import {canViewItemGoods} from './shopVisibility';
import { cultivationRewardMicro } from './numeric';
import { validSectDutyState } from './sectDuty';
import { validSectTournaments } from './sectTournament';
import { learnSkillFromManual, validLoadoutState } from './skill';
import { grantCultivation } from './cultivation';
import { CULTIVATION_SOURCE_PAUSED, isInsightPillPaused } from './cultivationPolicy';
/** T2.1 纯宗门事务。日序号仅由调用边界通过 advanceSectDay 注入，跨叛门保留领取记录。
 * Phase 4 必须由服务端注入当前时间/种子并校验版本，不能采信客户端同名字段。 */
import type { PlayerState, SectId, ResourceId } from '../types/player';
import { SECT_IDS } from '../types/player';
import { GONGFA, getGongfa, getGongfaByBook } from './gongfaConfig';
import { bindGongfaEntitlements, GONGFA_STARTERS, grantGongfa } from './gongfaMigration';
import {
  SECTS,
  SECT_CONFIG,
  SECT_RANKS,
  getSectConfig,
  type SectShopEntry,
} from './sectConfig';
import { getItemConfig } from './itemConfig';
import { addItem, pruneLegacyBookAllowance } from './inventory';
import { clonePlayerState } from './state';
import { getRealmConfig, REALMS } from './config';
import {
  CULTIVATION_MICROS_PER_POINT,
  RESOURCE_MICROS_PER_UNIT,
  unitsToMicros,
  expPerLayerMicro,
} from './precision';
import { isValidRngKeyPart, keyedUniform } from './prng';
import { rejectAction, succeedAction, type GameActionResult } from './action';
export function realmMeets(state: PlayerState, realmId: string, periodIndex = 0): boolean {
  const current = REALMS.findIndex((r) => r.id === state.realm.realmId),
    required = REALMS.findIndex((r) => r.id === realmId);
  return (
    required >= 0 &&
    (current > required || (current === required && state.realm.periodIndex >= periodIndex))
  );
}
export function advanceSectDay(
  state: PlayerState,
  authoritativeEpochSeconds: number,
): PlayerState {
  if (!Number.isSafeInteger(authoritativeEpochSeconds) || authoritativeEpochSeconds < 0)
    throw new Error('宗门日历只接受非负整数权威秒');
  const day = Math.floor(
    (authoritativeEpochSeconds + SECT_CONFIG.dayUtcOffsetSeconds) / SECT_CONFIG.dailySeconds,
  );
  if (!isValidRngKeyPart(day)) throw new Error('宗门日序号越界');
  if (day <= state.sect.dayIndex) return state;
  const next = clonePlayerState(state);
  next.sect.dayIndex = day;
  delete next.sect.deepRetreat;
  return next;
}
function validBalance(n: number) {
  return Number.isSafeInteger(n) && n >= 0;
}
export function joinSect(
  state: PlayerState,
  sectId: SectId,
): GameActionResult<{
  sectId: SectId;
  giftItemId: string;
  giftGranted: boolean;
  manualId: string;
}> {
  if (!validLoadoutState(state)) return rejectAction(state, 'invalid_sect_state');
  const cfg = getSectConfig(sectId);
  if (!cfg) return rejectAction(state, 'unknown_sect');
  if (!realmMeets(state, 'qi')) return rejectAction(state, 'realm_too_low');
  if (state.sect.currentSectId !== null) return rejectAction(state, 'already_in_sect');
  if (state.sect.sectRelations[sectId] === 'hostile')
    return rejectAction(state, 'sect_hostile');
  const giftGranted = !state.sect.welcomeGiftClaimed.includes(sectId);
  let next: PlayerState;
  if (giftGranted) {
    const gift = addItem(state, cfg.giftItemId, 1);
    if (!gift.ok) return gift;
    next = gift.nextState;
    // 仅在成功发放的同一个新状态中写领取标记；失败不消耗首次资格。
    next.sect.welcomeGiftClaimed.push(sectId);
  } else {
    // 重入只恢复师承，不要求赠礼背包空间，也不重新开启领取资格。
    next = clonePlayerState(state);
  }
  next.sect.currentSectId = sectId;
  next.sect.rank = 0;
  next.sect.contribution = 0;
  next.sect.sectRelations[sectId] = 'friendly';
  const [origin, attack, defense] = GONGFA_STARTERS.currentSectEnsureLearnedLevel1[sectId];
  for (const id of [origin, attack, defense]) grantGongfa(next, id, id === origin);
  bindGongfaEntitlements(next, sectId);
  if (!next.skills.learned[origin].legacyLocked && next.skills.originSkillId === 'gf_common_origin') next.skills.originSkillId = origin;
  next.skills.activeSkillIds = next.skills.activeSkillIds.map((id) => id === 'gf_common_attack' ? attack : id);
  next.skills.passiveSkillIds = next.skills.passiveSkillIds.map((id) => id === 'gf_common_defense' ? defense : id).sort();
  return succeedAction(next, {
    sectId,
    giftItemId: cfg.giftItemId,
    giftGranted,
    manualId: cfg.exclusiveManualId,
  });
}
export function getSectPromotionPlan(state: PlayerState) {
  const nextRank = state.sect.rank === null ? undefined : SECT_RANKS[state.sect.rank + 1];
  return {
    nextRank,
    eligible:
      !!state.sect.currentSectId &&
      !!nextRank &&
      realmMeets(state, nextRank.realmId, nextRank.periodIndex) &&
      state.sect.contribution >= nextRank.contributionRequired,
  };
}
export function promoteSectRank(
  state: PlayerState,
): GameActionResult<{ rank: number; name: string }> {
  if (!validSectState(state.sect)) return rejectAction(state, 'invalid_sect_state');
  const plan = getSectPromotionPlan(state);
  if (!plan.eligible || !plan.nextRank) return rejectAction(state, 'promotion_requirements');
  const next = clonePlayerState(state);
  next.sect.rank = plan.nextRank.id;
  return succeedAction(next, {
    rank: plan.nextRank.id,
    name: plan.nextRank.name,
  });
}
export function claimSectSalary(
  state: PlayerState,
): GameActionResult<{ spiritStones: number }> {
  if (!validSectState(state.sect)) return rejectAction(state, 'invalid_sect_state');
  if (!state.sect.currentSectId || state.sect.rank === null)
    return rejectAction(state, 'not_in_sect');
  if (state.sect.salaryDay >= state.sect.dayIndex)
    return rejectAction(state, 'salary_already_claimed');
  const salary = SECT_RANKS[state.sect.rank]?.dailySalary;
  if (!salary) return rejectAction(state, 'invalid_rank');
  const balance = state.resources.spiritStone + unitsToMicros(salary);
  if (!validBalance(balance)) return rejectAction(state, 'resource_overflow');
  const next = clonePlayerState(state);
  next.resources.spiritStone = balance;
  next.sect.salaryDay = next.sect.dayIndex;
  return succeedAction(next, { spiritStones: salary });
}
/** 私有种子使用两段uint32，与既有64位 keyed PRNG 契约一致；日序号只用于nonce。 */
export interface SectBountySeed {
  keyLow: number;
  keyHigh: number;
}
export function completeSectBounty(
  state: PlayerState,
  bountyId: string,
  seed: SectBountySeed,
): GameActionResult<{
  spiritStones: number;
  contribution: number;
  reputation: number;
  items?: readonly { itemId: string; quantity: number }[];
}> {
  if (!validSectState(state.sect)) return rejectAction(state, 'invalid_sect_state');
  const cfg = state.sect.currentSectId ? getSectConfig(state.sect.currentSectId) : undefined;
  if (!cfg) return rejectAction(state, 'not_in_sect');
  if (state.numericVersion === 3 || SECT_PROGRESSION.bounties.some((b) => b.id === bountyId))
    return completeProgressionBounty(state, bountyId);
  const index = SECT_CONFIG.bounties.findIndex((b) => b.id === bountyId),
    bounty = SECT_CONFIG.bounties[index];
  if (!bounty || !cfg.bountyIds.includes(bountyId))
    return rejectAction(state, 'unknown_bounty');
  const nonce = state.sect.dayIndex * SECT_CONFIG.bounties.length + index;
  if (
    !seed ||
    !isValidRngKeyPart(seed.keyLow) ||
    !isValidRngKeyPart(seed.keyHigh) ||
    !isValidRngKeyPart(nonce)
  )
    return rejectAction(state, 'invalid_seed');
  if (
    state.sect.bountyDay === state.sect.dayIndex &&
    state.sect.completedBountyIds.includes(bountyId)
  )
    return rejectAction(state, 'bounty_already_completed');
  for (const [key, n] of Object.entries(bounty.cost))
    if (state.resources[key as ResourceId] < unitsToMicros(n))
      return rejectAction(state, 'insufficient_materials');
  const stones =
    bounty.spiritStoneReward +
    Math.floor(keyedUniform(seed.keyLow, seed.keyHigh, nonce) * (bounty.bonusStoneMax + 1));
  const balance =
    state.resources.spiritStone +
    unitsToMicros(stones) -
    unitsToMicros(bounty.cost.spiritStone ?? 0);
  if (
    !validBalance(balance) ||
    !validBalance(state.sect.contribution + bounty.contributionReward) ||
    !validBalance(state.sect.reputation + bounty.reputationReward)
  )
    return rejectAction(state, 'resource_overflow');
  const next = clonePlayerState(state);
  for (const [key, n] of Object.entries(bounty.cost))
    next.resources[key as ResourceId] -= unitsToMicros(n);
  next.resources.spiritStone = balance;
  next.sect.contribution += bounty.contributionReward;
  next.sect.reputation += bounty.reputationReward;
  if (!Number.isSafeInteger(next.reputation + bounty.reputationReward))
    return rejectAction(state, 'resource_overflow');
  next.reputation += bounty.reputationReward;
  if (next.sect.bountyDay !== next.sect.dayIndex) next.sect.completedBountyIds = [];
  next.sect.bountyDay = next.sect.dayIndex;
  next.sect.completedBountyIds.push(bountyId);
  return succeedAction(next, {
    spiritStones: stones,
    contribution: bounty.contributionReward,
    reputation: bounty.reputationReward,
  });
}
export function doDailyPreach(state: PlayerState): GameActionResult<{
  cultivationGainedMicro: number;
  layersAdvanced: number;
}> {
  if (state.numericVersion === 3) return rejectAction(state, CULTIVATION_SOURCE_PAUSED);
  if (!validSectState(state.sect)) return rejectAction(state, 'invalid_sect_state');
  if (!state.sect.currentSectId || state.sect.rank === null)
    return rejectAction(state, 'not_in_sect');
  if (state.sect.rank < SECT_CONFIG.preachMinRank)
    return rejectAction(state, 'preach_rank_required');
  if (state.sect.preachDay >= state.sect.dayIndex)
    return rejectAction(state, 'preach_already_claimed');
  const granted = grantCultivation(
    state,
    cultivationRewardMicro(state, SECT_CONFIG.preachCultivationPoints),
  );
  const next = granted.nextState,
    gain = granted.cultivationGainedMicro,
    layers = granted.layersAdvanced;
  if (gain <= 0) return rejectAction(state, 'cultivation_full');
  next.sect.preachDay = next.sect.dayIndex;
  return succeedAction(next, {
    cultivationGainedMicro: gain,
    layersAdvanced: layers,
  });
}
export interface SectShopOffer {
  goods: SectShopEntry;
  currency: 'spiritStone' | 'contribution';
  price: number;
  priceMicro: number;
  hostile: boolean;
  forbidden: boolean;
  rankRequired: boolean;
  paused: boolean;
  realmRequired: boolean;
  memberOnly: boolean;
  affordable: boolean;
}
export function getSectShopOffer(
  state: PlayerState,
  targetSectId: SectId,
  itemId: string,
): SectShopOffer | undefined {
  const sect = getSectConfig(targetSectId),
    item = getItemConfig(itemId);
  if (!sect || !item) return undefined;
  const library = sect.library.find((g) => g.itemId === itemId),
    goods = library ?? sect.shop.find((g) => g.itemId === itemId);
  if (!goods) return undefined;
  const hostile = state.sect.sectRelations[targetSectId] === 'hostile',
    member = state.sect.currentSectId === targetSectId && !hostile;
  const currency = goods.currency ?? (member ? 'contribution' : 'spiritStone');
  const numerator =
    BigInt(unitsToMicros(goods.spiritStonePrice)) *
    BigInt(hostile ? SECT_CONFIG.hostilePriceNumerator : 1);
  const denominator = BigInt(hostile ? SECT_CONFIG.hostilePriceDenominator : 1),
    moneyMicro =
      Number(numerator / (denominator * BigInt(RESOURCE_MICROS_PER_UNIT))) *
      RESOURCE_MICROS_PER_UNIT;
  const priceMicro = currency === 'contribution' ? goods.contributionPrice : moneyMicro;
  if (!Number.isSafeInteger(priceMicro) || priceMicro < 0) return undefined;
  const forbidden = hostile && item.isSectCoreForbidden,
    memberOnly = !member;
  const rankRequired = member && (state.sect.rank === null || state.sect.rank < goods.minRank);
  const paused = isInsightPillPaused(state, itemId);
  const realmRequired = !canViewItemGoods(state,itemId);
  return {
    goods,
    currency,
    price: currency === 'contribution' ? priceMicro : priceMicro / RESOURCE_MICROS_PER_UNIT,
    priceMicro,
    hostile,
    forbidden,
    memberOnly,
    rankRequired,
    paused,
    realmRequired,
    affordable:
      !paused &&
      !forbidden &&
      !memberOnly &&
      !rankRequired &&
      !realmRequired &&
      (currency === 'contribution' ? state.sect.contribution : state.resources.spiritStone) >=
        priceMicro,
  };
}
export function buySectShopItem(
  state: PlayerState,
  targetSectId: SectId,
  itemId: string,
  quantity = 1,
): GameActionResult<{
  itemId: string;
  price: number;
  currency: 'spiritStone' | 'contribution';
  instanceId: number;
}> {
  if (!validSectState(state.sect)) return rejectAction(state, 'invalid_sect_state');
  const offer = getSectShopOffer(state, targetSectId, itemId);
  if (!offer) return rejectAction(state, 'unknown_goods');
  if (offer.paused) return rejectAction(state, CULTIVATION_SOURCE_PAUSED);
  if (offer.forbidden) return rejectAction(state, 'sect_core_forbidden');
  if (offer.memberOnly) return rejectAction(state, 'library_members_only');
  if (offer.realmRequired) return rejectAction(state, 'skill_realm_required');
  if (offer.rankRequired) return rejectAction(state, 'shop_rank_required');
  if (!validPurchaseQuantity(quantity)) return rejectAction(state, 'invalid_quantity');
  const total = offer.priceMicro * quantity;
  const balance = offer.currency === 'contribution' ? state.sect.contribution : state.resources.spiritStone;
  if (!Number.isSafeInteger(total) || !Number.isSafeInteger(balance) || balance < total)
    return rejectAction(state, 'insufficient_currency');
  const added = addItem(state, itemId, quantity);
  if (!added.ok) return added;
  if (offer.currency === 'contribution') added.nextState.sect.contribution -= total;
  else added.nextState.resources.spiritStone -= total;
  return succeedAction(added.nextState, {
    itemId,
    price: offer.price * quantity,
    currency: offer.currency,
    instanceId: added.detail.instanceIds[0],
  });
}
export function redeemSectManual(state: PlayerState, itemId: string) {
  const id = state.sect.currentSectId;
  if (!id) return rejectAction(state, 'not_in_sect');
  if (!getSectConfig(id)?.library.some((entry) => entry.itemId === itemId))
    return rejectAction(state, 'unknown_goods');
  if (!getGongfaByBook(itemId))
    return rejectAction(state, 'not_skill_manual');
  const purchase = buySectShopItem(state, id, itemId);
  if (!purchase.ok) return purchase;
  const learned = learnSkillFromManual(purchase.nextState, purchase.detail.instanceId);
  return learned.ok ? learned : rejectAction(state, learned.reason);
}

export function betraySect(
  state: PlayerState,
): GameActionResult<{ sectId: SectId; removedManuals: string[] }> {
  if (!validLoadoutState(state)) return rejectAction(state, 'invalid_sect_state');
  const old = state.sect.currentSectId;
  if (!old) return rejectAction(state, 'not_in_sect');
  const next = clonePlayerState(state),
    removedManuals = Object.keys(next.sect.manuals).filter(
      (id) => next.sect.manuals[id].sectId === old,
    );
  for (const id of removedManuals) delete next.sect.manuals[id];
  // 专属秘籍即使被锁定也依法收回，防止保留副本绕过断承；入门装备不收回。
  next.inventory = next.inventory.filter(
    (i) => getItemConfig(i.itemId)?.exclusiveSectId !== old,
  );
  pruneLegacyBookAllowance(next);
  for (const skill of GONGFA.filter((s) => s.sectId === old)) {
    delete next.skills.learned[skill.id];
    if (next.skills.originSkillId === skill.id)
      next.skills.originSkillId = next.skills.learned.gf_common_origin
        ? 'gf_common_origin'
        : null;
    next.skills.activeSkillIds = next.skills.activeSkillIds.filter((id) => id !== skill.id);
    next.skills.passiveSkillIds = next.skills.passiveSkillIds.filter((id) => id !== skill.id);
  }
  next.sect.activeDuty = null;
  next.sect.dutyHistory = [];
  next.sect.currentSectId = null;
  next.sect.rank = null;
  next.sect.contribution = 0;
  next.sect.sectRelations[old] = 'hostile';
  return succeedAction(next, { sectId: old, removedManuals });
}
export type AppeasementMethod = 'compensation' | 'intimidation';
export function appeaseSectHostility(
  state: PlayerState,
  sectId: SectId,
  method: AppeasementMethod,
): GameActionResult<{ sectId: SectId; costSpiritStones: number }> {
  if (!validSectState(state.sect)) return rejectAction(state, 'invalid_sect_state');
  if (!getSectConfig(sectId)) return rejectAction(state, 'unknown_sect');
  if (state.sect.sectRelations[sectId] !== 'hostile') return rejectAction(state, 'not_hostile');
  if (method !== 'compensation' && method !== 'intimidation')
    return rejectAction(state, 'unknown_method');
  const cost = method === 'compensation' ? SECT_CONFIG.appeasementSpiritStones : 0;
  if (method === 'intimidation' && !realmMeets(state, SECT_CONFIG.intimidationRealm))
    return rejectAction(state, 'intimidation_realm_required');
  if (state.resources.spiritStone < unitsToMicros(cost))
    return rejectAction(state, 'insufficient_currency');
  const next = clonePlayerState(state);
  next.resources.spiritStone -= unitsToMicros(cost);
  next.sect.sectRelations[sectId] = 'neutral';
  return succeedAction(next, { sectId, costSpiritStones: cost });
}
/** 持久化边界校验新增宗门状态，避免非法嵌套数据在clone时崩溃。 */
export function validSectState(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const s = value as PlayerState['sect'];
  if (!validSectDutyState(s)) return false;
  if (
    !Array.isArray(s.welcomeGiftClaimed) ||
    new Set(s.welcomeGiftClaimed).size !== s.welcomeGiftClaimed.length ||
    s.welcomeGiftClaimed.some((id) => !SECT_IDS.includes(id))
  )
    return false;
  if (s.currentSectId && !s.welcomeGiftClaimed.includes(s.currentSectId)) return false;
  if (
    (s.currentSectId !== null && !SECT_IDS.includes(s.currentSectId)) ||
    !validBalance(s.contribution) ||
    !validBalance(s.reputation) ||
    !isValidRngKeyPart(s.dayIndex)
  )
    return false;
  if (
    s.currentSectId === null
      ? s.rank !== null
      : !Number.isInteger(s.rank) ||
        s.rank === null ||
        s.rank < 0 ||
        s.rank >= SECT_RANKS.length
  )
    return false;
  if (
    !s.sectRelations ||
    !SECT_IDS.every((id) => ['neutral', 'friendly', 'hostile'].includes(s.sectRelations[id]))
  )
    return false;
  if (s.currentSectId && s.sectRelations[s.currentSectId] !== 'friendly') return false;
  if (
    ![s.salaryDay, s.preachDay, s.bountyDay].every(
      (v) => Number.isSafeInteger(v) && v >= -1 && v <= s.dayIndex,
    )
  )
    return false;
  if (
    !Array.isArray(s.completedBountyIds) ||
    new Set(s.completedBountyIds).size !== s.completedBountyIds.length ||
    s.completedBountyIds.some((id) => !SECT_CONFIG.bounties.some((b) => b.id === id) && !SECT_PROGRESSION.bounties.some((b) => b.id === id))
  )
    return false;
  if (s.deepRetreat !== undefined) {
    const r = s.deepRetreat;
    if (!r || r.day !== s.dayIndex || !Number.isSafeInteger(r.floor) ||
        r.floor < 1 || r.floor > SECT_PROGRESSION.retreat.heartBarriers.length ||
        !Array.isArray(r.gains) || !r.gains.every(n => typeof n === 'string' && /^[1-9][0-9]*$/.test(n)) ||
        !r.report || !Array.isArray(r.report.logs) || !r.report.logs.length ||
        !['player', 'heart_barrier', null].includes(r.report.winner) ||
        r.report.roster?.length !== 2 || r.report.roster[0].id !== 'player' ||
        r.report.roster[1].id !== 'heart_barrier' ||
        r.gains.length !== r.floor - Number(r.report.winner !== 'player')) return false;
  }
  if (s.retreatReceipt !== undefined && (!s.retreatReceipt || !Number.isSafeInteger(s.retreatReceipt.day) ||
    s.retreatReceipt.day !== s.retreatDay || !['foundation','jindan','yuanying'].includes(s.retreatReceipt.tier) ||
    typeof s.retreatReceipt.gainMicro !== 'string' || !/^[1-9][0-9]*$/.test(s.retreatReceipt.gainMicro))) return false;
  const tokens = s.retreatTokens;
  if (tokens !== undefined && (!tokens || !Number.isSafeInteger(tokens.day) || tokens.day < 0 ||
    tokens.day > s.dayIndex || !Number.isSafeInteger(tokens.used) || tokens.used < 1 ||
    tokens.used > SECT_PROGRESSION.retreat.dailyTokenLimit)) return false;
  if (s.retreatDay !== undefined && (!Number.isSafeInteger(s.retreatDay) || s.retreatDay < -1 || s.retreatDay > s.dayIndex)) return false;
  if (!validSectTournaments(s.tournaments)) return false;
  if (!s.manuals || typeof s.manuals !== 'object' || Array.isArray(s.manuals)) return false;
  return Object.entries(s.manuals).every(
    ([id, p]) =>
      p &&
      typeof p === 'object' &&
      (getGongfa(id)?.sectId ?? getItemConfig(id)?.exclusiveSectId) === p.sectId &&
      p.sectId === s.currentSectId &&
      Number.isSafeInteger(p.level) &&
      p.level >= 1 &&
      validBalance(p.cultivationMicro),
  );
}
