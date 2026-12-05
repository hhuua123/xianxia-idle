import { recordPetHuntWin } from './pet';
import type { PlayerState, SectId } from '../types/player';
import type { SecretRealmId, MapReward, SecretEncounterInstance } from '../types/map';
import type { BattleResult, BattleSeed, CombatUnit } from '../types/combat';
import { RESOURCE_MICROS_PER_UNIT } from './precision';
import {
  MAP_CONFIG,
  SECRET_REALMS,
  getMapNodeConfig,
  getSecretRealmConfig,
  getMudRoomConfig,
  MAX_MAP_ACTION_NONCE,
  type SecretRealmConfig,
  type MapEnemy,
} from './mapConfig';
import { validMapState } from './mapState';
import { validLoadoutState } from './skill';
import { validSectState, realmMeets } from './sect';
import { SECTS } from './sectConfig';
import { clonePlayerState } from './state';
import { consumeStamina } from './stamina';
import { keyedHash32, keyedUniform, isValidRngKeyPart } from './prng';
import { runTeamBattle } from './combatEngine';
import { BATTLE_FORMATIONS, createEnemyUnit, groupScaleBp, pickGroupSize } from './battleFormations';
import { createPlayerCombatUnit } from './stats';
import { battlePortraitPath } from './portraits';
import { grantMapReward } from './mapRewards';
import { rejectAction, succeedAction, type GameActionResult } from './action';
export interface ExploreBattle {
  kind: 'battle' | 'boss' | 'ambush';
  title: string;
  report: BattleResult;
  sectId?: SectId;
  /** 战斗发生的秘境，用于选择战斗场景；旧记录缺省。 */
  realmId?: SecretRealmId;
}
export interface ExploreDetail {
  kind:
    | 'battle'
    | 'boss'
    | 'ambush'
    | 'encounter'
    | 'gather'
    | 'sweep'
    | 'choice'
    | 'chest';
  text: string;
  reward: MapReward;
  staminaSpent: number;
  battles: ExploreBattle[];
  lostSpiritStonesMicro: number;
  reputationGained: number;
  pending?: SecretEncounterInstance;
}
const emptyReward = (): MapReward => ({ spiritStones: 0, items: [] });
function detail(kind: ExploreDetail['kind'], text: string): ExploreDetail {
  return {
    kind,
    text,
    reward: emptyReward(),
    staminaSpent: 0,
    battles: [],
    lostSpiritStonesMicro: 0,
    reputationGained: 0,
  };
}
export type RealmNodeStatus = 'unlocked' | 'preview_locked' | 'hidden';

export function isRealmNodeCleared(state: PlayerState, nodeId: SecretRealmId) {
  const progress = state.mapProgress.realms[nodeId];
  return progress?.exploration === MAP_CONFIG.explorationMax && progress.bossDefeated;
}

export function meetsRealmNodeRequirement(state: PlayerState, cfg: SecretRealmConfig) {
  return realmMeets(state, cfg.requiredRealm, cfg.requiredPeriod);
}

export function getVisibleRealmNodes(state: PlayerState) {
  const visible: (SecretRealmConfig & { status: Exclude<RealmNodeStatus, 'hidden'> })[] =
    [];
  for (const [index, cfg] of SECRET_REALMS.entries()) {
    const previous = SECRET_REALMS[index - 1];
    const unlocked =
      meetsRealmNodeRequirement(state, cfg) &&
      (!previous || isRealmNodeCleared(state, previous.id));
    visible.push({ ...cfg, status: unlocked ? 'unlocked' : 'preview_locked' });
    if (!unlocked) break;
  }
  return visible;
}

export function getRealmNodeStatus(state: PlayerState, nodeId: string): RealmNodeStatus {
  const node = getMapNodeConfig(nodeId);
  if (!node) return 'hidden';
  if (node.kind !== 'secret') return 'unlocked';
  return getVisibleRealmNodes(state).find(({ id }) => id === nodeId)?.status ?? 'hidden';
}

export function travelToNode(state: PlayerState, nodeId: string) {
  if (!validMapState(state)) return rejectAction(state, 'invalid_map_state');
  if (!getMapNodeConfig(nodeId)) return rejectAction(state, 'unknown_map_node');
  if (getRealmNodeStatus(state, nodeId) !== 'unlocked')
    return rejectAction(state, 'secret_realm_locked');
  if (state.mapProgress.currentMapNodeId === nodeId)
    return succeedAction(state, { nodeId });
  const next = clonePlayerState(state);
  next.mapProgress.currentMapNodeId = nodeId;
  const realm = getSecretRealmConfig(nodeId);
  if (realm && !next.mapProgress.visitedRealmIds.includes(realm.id))
    next.mapProgress.visitedRealmIds.push(realm.id);
  return succeedAction(next, { nodeId });
}
function validSeed(seed: BattleSeed) {
  return !!seed && isValidRngKeyPart(seed.keyLow) && isValidRngKeyPart(seed.keyHigh);
}
function rng(seed: BattleSeed, nonce: number) {
  const base = nonce * MAP_CONFIG.randomStride;
  return {
    roll: (lane: number) => keyedUniform(seed.keyLow, seed.keyHigh, base + lane),
    battleSeed: {
      keyLow: keyedHash32(seed.keyLow, seed.keyHigh, base + 6),
      keyHigh: keyedHash32(seed.keyLow, seed.keyHigh, base + 7),
    },
  };
}
function rollDrops(cfg: SecretRealmConfig, random: ReturnType<typeof rng>): MapReward {
  const drops = cfg.drops,
    total = drops.items.reduce((s, i) => s + i.weight, 0);
  let pick = random.roll(3) * total;
  const item =
    drops.items.find((i) => {
      pick -= i.weight;
      return pick < 0;
    }) ?? drops.items[drops.items.length - 1];
  return {
    spiritStones:
      drops.spiritStoneMin +
      Math.floor(random.roll(4) * (drops.spiritStoneMax - drops.spiritStoneMin + 1)),
    items: [
      {
        itemId: item.itemId,
        quantity: item.min + Math.floor(random.roll(5) * (item.max - item.min + 1)),
      },
    ],
  };
}
function battle(
  next: PlayerState,
  cfg: SecretRealmConfig,
  enemy: MapEnemy,
  kind: ExploreBattle['kind'],
  random: ReturnType<typeof rng>,
  sectId?: SectId,
): GameActionResult<ExploreDetail> {
  const formation = BATTLE_FORMATIONS.map;
  const disciple = sectId ? `${SECTS.find((s) => s.id === sectId)!.name}执法弟子` : undefined;
  let foes: CombatUnit[];
  if (kind === 'ambush') {
    const size = formation.ambush.size, scale = groupScaleBp(size);
    foes = Array.from({ length: size }, (_, i) => createEnemyUnit(enemy, i, {
      name: disciple ? (size > 1 ? `${disciple}·${'甲乙丙'[i]}` : disciple) : enemy.name,
      kind: 'cultivator', scaleBp: scale,
      ...(sectId ? { portrait: battlePortraitPath(formation.ambush.enforcerPortraits[sectId]) } : {}),
    }));
  } else if (kind === 'boss') {
    const escorts = cfg.enemies.slice(0, formation.boss.escorts);
    foes = [createEnemyUnit(enemy, 0, { scaleBp: escorts.length ? formation.boss.leaderScaleBp : 10000 }),
      ...escorts.map((row, i) => createEnemyUnit(row, i + 1, { scaleBp: formation.boss.escortScaleBp }))];
  } else {
    // 随机通道 9 取人数，10/11 取随从；不影响既有通道 0–8。
    const size = pickGroupSize(formation.battleSizeWeights, random.roll(9)), scale = groupScaleBp(size);
    foes = [enemy, ...Array.from({ length: size - 1 }, (_, i) =>
      cfg.enemies[Math.floor(random.roll(10 + i) * cfg.enemies.length)])]
      .map((row, i) => createEnemyUnit(row, i, { scaleBp: scale }));
  }
  const report = runTeamBattle({ allies: [createPlayerCombatUnit(next)], enemies: foes }, random.battleSeed),
    d = detail(
      kind,
      report.winner === 'player' ? '战意收束，战利品归入纳戒。' : '暂避锋芒，负伤归来。',
    );
  d.battles.push({
    kind,
    title: kind === 'ambush' ? '执法弟子截杀' : kind === 'boss' ? '守关 Boss' : foes.length > 1 ? `${enemy.name}等 ${foes.length} 敌` : enemy.name,
    report,
    realmId: cfg.id,
    ...(sectId ? { sectId } : {}),
  });
  if (report.winner === 'player') {
    d.reward = kind === 'boss' ? cfg.bossReward : rollDrops(cfg, random);
    if (kind === 'ambush') {
      d.reward = {
        ...d.reward,
        spiritStones: d.reward.spiritStones + cfg.ambushBonus.spiritStones,
      };
      d.reputationGained = cfg.ambushBonus.reputation;
      if (
        !Number.isSafeInteger(next.sect.reputation + d.reputationGained) ||
        !Number.isSafeInteger(next.reputation + d.reputationGained)
      )
        return rejectAction(next, 'resource_overflow');
    }
    const granted = grantMapReward(next, d.reward);
    if (!granted.ok) return granted;
    next = kind === 'battle' ? recordPetHuntWin(granted.nextState, cfg.id, enemy.id) : granted.nextState;
    next.sect.reputation += d.reputationGained;
    next.reputation += d.reputationGained;
    if (kind === 'boss') next.mapProgress.realms[cfg.id].bossDefeated = true;
  } else {
    const lost = Number(
      (BigInt(next.resources.spiritStone) * BigInt(MAP_CONFIG.lossNumerator)) /
        (BigInt(MAP_CONFIG.lossDenominator) * BigInt(RESOURCE_MICROS_PER_UNIT)),
    );
    const wholeLoss = lost * RESOURCE_MICROS_PER_UNIT;
    next.resources.spiritStone -= wholeLoss;
    d.lostSpiritStonesMicro = wholeLoss;
    next.injury = {
      active: true,
      healAtAge: Math.max(
        next.injury.active ? next.injury.healAtAge : 0,
        next.age + MAP_CONFIG.injuryYears,
      ),
    };
  }
  return succeedAction(next, d);
}
function ambusher(state: PlayerState, random: ReturnType<typeof rng>) {
  const ids = SECTS.filter((s) => state.sect.sectRelations[s.id] === 'hostile').map(
    (s) => s.id,
  );
  return ids.length && random.roll(0) < MAP_CONFIG.ambushChance
    ? ids[Math.floor(random.roll(8) * ids.length)]
    : undefined;
}
function ready(state: PlayerState, seed?: BattleSeed) {
  return (
    validMapState(state) &&
    validLoadoutState(state) &&
    validSectState(state.sect) &&
    Number.isSafeInteger(state.resources.spiritStone) &&
    state.resources.spiritStone >= 0 &&
    (!seed || validSeed(seed))
  );
}
export function moveMudRoom(state: PlayerState, targetRoomId: string) {
  if (!validMapState(state)) return rejectAction(state, 'invalid_map_state');
  const room = getMudRoomConfig(state.mapProgress.currentRoomId);
  if (!room || !Object.values(room.links).includes(targetRoomId as typeof room.id))
    return rejectAction(state, 'room_not_connected');
  const next = clonePlayerState(state);
  next.mapProgress.currentRoomId = targetRoomId as typeof room.id;
  return succeedAction(next, { roomId: next.mapProgress.currentRoomId });
}
export function getRemainingRealmRuns(state: PlayerState, realmId: SecretRealmId) {
  return MAP_CONFIG.dailyRunLimit - (state.mapProgress.dailyRunsByRealm[realmId] ?? 0);
}

export function exploreSecretRealm(
  state: PlayerState,
  realmId: string,
  seed: BattleSeed,
): GameActionResult<ExploreDetail> {
  if (!ready(state) || !validSeed(seed)) return rejectAction(state, 'invalid_map_state');
  const cfg = getSecretRealmConfig(realmId);
  if (!cfg) return rejectAction(state, 'unknown_secret_realm');
  if (getRealmNodeStatus(state, cfg.id) !== 'unlocked')
    return rejectAction(state, 'secret_realm_locked');
  if (state.mapProgress.pendingSecretEncounter)
    return rejectAction(state, 'secret_encounter_pending');
  if (state.mapProgress.currentMapNodeId !== cfg.id)
    return rejectAction(state, 'map_travel_required');
  if (getRemainingRealmRuns(state, cfg.id) < 1)
    return rejectAction(state, 'realm_daily_limit');
  if (state.mapProgress.actionNonce >= MAX_MAP_ACTION_NONCE)
    return rejectAction(state, 'map_nonce_overflow');
  const spent = consumeStamina(state, MAP_CONFIG.exploreCost);
  if (!spent.ok) return spent;
  let next = spent.nextState;
  next.mapProgress.actionNonce++;
  next.mapProgress.dailyRunsByRealm[cfg.id] =
    (state.mapProgress.dailyRunsByRealm[cfg.id] ?? 0) + 1;
  const progress = next.mapProgress.realms[cfg.id];
  progress.exploration = Math.min(MAP_CONFIG.explorationMax, progress.exploration + 1);
  const random = rng(seed, next.mapProgress.actionNonce),
    hostile = ambusher(next, random);
  let result: GameActionResult<ExploreDetail>;
  if (hostile) result = battle(next, cfg, cfg.enforcer, 'ambush', random, hostile);
  else if (progress.exploration === MAP_CONFIG.explorationMax && !progress.bossDefeated)
    result = battle(next, cfg, cfg.boss, 'boss', random);
  else if (random.roll(2) < MAP_CONFIG.battleChance)
    result = battle(
      next,
      cfg,
      cfg.enemies[Math.floor(random.roll(1) * cfg.enemies.length)],
      'battle',
      random,
    );
  else if (random.roll(2) < MAP_CONFIG.battleChance + MAP_CONFIG.encounterChance) {
    const encounter = cfg.encounters[Math.floor(random.roll(1) * cfg.encounters.length)];
    next.mapProgress.pendingSecretEncounter = {
      instanceId: next.mapProgress.actionNonce,
      realmId: cfg.id,
      encounterId: encounter.id,
    };
    result = succeedAction(next, {
      ...detail('encounter', '山路有缘，静待抉择。'),
      pending: { ...next.mapProgress.pendingSecretEncounter },
    });
  } else {
    const reward = rollDrops(cfg, random),
      grant = grantMapReward(next, reward);
    result = grant.ok
      ? succeedAction(grant.nextState, {
          ...detail('gather', '循山色而行，拾得一份灵材与盘缠。'),
          reward,
        })
      : rejectAction(state, grant.reason);
  }
  if (!result.ok) return rejectAction(state, result.reason);
  return succeedAction(result.nextState, {
    ...result.detail,
    staminaSpent: MAP_CONFIG.exploreCost,
  });
}
export function resolveSecretEncounter(
  state: PlayerState,
  choiceIndex: number,
  seed: BattleSeed,
): GameActionResult<ExploreDetail> {
  if (!ready(state) || !validSeed(seed)) return rejectAction(state, 'invalid_map_state');
  const p = state.mapProgress.pendingSecretEncounter;
  if (!p) return rejectAction(state, 'no_secret_encounter');
  const encounter = getSecretRealmConfig(p.realmId)!.encounters.find(
    (e) => e.id === p.encounterId,
  )!;
  if (!Number.isSafeInteger(choiceIndex) || !encounter.choices[choiceIndex])
    return rejectAction(state, 'invalid_choice');
  const choice = encounter.choices[choiceIndex],
    grant = grantMapReward(state, choice.reward);
  if (!grant.ok) return grant;
  grant.nextState.mapProgress.pendingSecretEncounter = null;
  // 选择为配置固定奖励，消费既有待办即可防重领；不再占用新的随机序号。
  return succeedAction(grant.nextState, {
    ...detail('choice', choice.text),
    reward: choice.reward,
  });
}
export function claimMilestoneChest(
  state: PlayerState,
  realmId: string,
  milestone: number,
): GameActionResult<ExploreDetail> {
  if (!ready(state)) return rejectAction(state, 'invalid_map_state');
  const cfg = getSecretRealmConfig(realmId),
    chest = cfg?.chests.find((c) => c.milestone === milestone);
  if (!cfg || !chest) return rejectAction(state, 'invalid_milestone');
  if (getRealmNodeStatus(state, cfg.id) !== 'unlocked')
    return rejectAction(state, 'secret_realm_locked');
  const p = state.mapProgress.realms[cfg.id];
  if (
    p.exploration < milestone ||
    (milestone === MAP_CONFIG.explorationMax && !p.bossDefeated)
  )
    return rejectAction(state, 'milestone_locked');
  if (p.claimedMilestones.includes(milestone))
    return rejectAction(state, 'chest_already_claimed');
  const granted = grantMapReward(state, chest.reward);
  if (!granted.ok) return granted;
  granted.nextState.mapProgress.realms[cfg.id].claimedMilestones.push(milestone);
  return succeedAction(granted.nextState, {
    ...detail('chest', '宝箱已启，所获皆入纳戒。'),
    reward: chest.reward,
  });
}
export function sweepSecretRealm(
  state: PlayerState,
  realmId: string,
  times: number,
  seed: BattleSeed,
): GameActionResult<ExploreDetail> {
  if (!ready(state) || !validSeed(seed)) return rejectAction(state, 'invalid_map_state');
  const cfg = getSecretRealmConfig(realmId);
  if (!cfg) return rejectAction(state, 'unknown_secret_realm');
  if (getRealmNodeStatus(state, cfg.id) !== 'unlocked')
    return rejectAction(state, 'secret_realm_locked');
  if (!state.mapProgress.realms[cfg.id].bossDefeated)
    return rejectAction(state, 'sweep_not_unlocked');
  if (state.mapProgress.pendingSecretEncounter)
    return rejectAction(state, 'secret_encounter_pending');
  if (state.mapProgress.currentMapNodeId !== cfg.id)
    return rejectAction(state, 'map_travel_required');
  if (
    !Number.isSafeInteger(times) ||
    times < 1 ||
    times > MAP_CONFIG.stamina.dailyMax + MAP_CONFIG.stamina.reserveMax
  )
    return rejectAction(state, 'invalid_sweep_count');
  if (times > getRemainingRealmRuns(state, cfg.id))
    return rejectAction(state, 'realm_daily_limit');
  if (state.mapProgress.actionNonce + times > MAX_MAP_ACTION_NONCE)
    return rejectAction(state, 'map_nonce_overflow');
  const spent = consumeStamina(state, times * MAP_CONFIG.exploreCost);
  if (!spent.ok) return spent;
  let next = spent.nextState;
  next.mapProgress.dailyRunsByRealm[cfg.id] =
    (state.mapProgress.dailyRunsByRealm[cfg.id] ?? 0) + times;
  const d = detail('sweep', `历练 ${times} 次，山河已入行囊。`);
  d.staminaSpent = times * MAP_CONFIG.exploreCost;
  for (let i = 0; i < times; i++) {
    next.mapProgress.actionNonce++;
    const random = rng(seed, next.mapProgress.actionNonce),
      hostile = ambusher(next, random);
    if (hostile) {
      const result = battle(next, cfg, cfg.enforcer, 'ambush', random, hostile);
      if (!result.ok) return rejectAction(state, result.reason);
      next = result.nextState;
      d.battles.push(...result.detail.battles);
      d.reward.spiritStones += result.detail.reward.spiritStones;
      d.reward.items.push(...result.detail.reward.items);
      d.lostSpiritStonesMicro += result.detail.lostSpiritStonesMicro;
      d.reputationGained += result.detail.reputationGained;
    } else {
      const reward = rollDrops(cfg, random),
        grant = grantMapReward(next, reward);
      if (!grant.ok) return rejectAction(state, grant.reason);
      next = grant.nextState;
      d.reward.spiritStones += reward.spiritStones;
      d.reward.items.push(...reward.items);
    }
  }
  return succeedAction(next, d);
}
