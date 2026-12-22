import { rollSand } from './soulSand';
import { grantRenown } from './renown';
import { RENOWN } from '../config/renown';
import { isStoryCompleted } from './story';
import { TIANCHUAN, moduleUnlocked } from './guide';
import { MAP_START_NODE_ID } from '../types/map';
import {PET_V3} from './petV3';
import {PET_SPECIES,PET_REALMS} from '../types/pet';
import { consumeProgressionItem, PROGRESSION } from './progressionSupplies';
import { getItemConfig } from './itemConfig';
import { REALMS } from './config';
import { BESTIARY_PROGRESS_RULES, bestiarySightings, getBattleMonsterIds, recordBestiarySightings, type BestiarySightings } from './bestiaryProgress';
import { getMapEncounterPool, pickMapEscorts } from './mapBestiary';
import type { PlayerState, SectId } from '../types/player';
import type { SecretRealmId, MapReward, SecretEncounterInstance, ExpeditionCondition } from '../types/map';
import type { BattleResult, BattleSeed, CombatUnit } from '../types/combat';
import {
  MAP_CONFIG,
  SECRET_REALMS,
  getMapNodeConfig,
  getSecretRealmConfig,
  getSecretEncounter,
  getMudRoomConfig,
  MAX_MAP_ACTION_NONCE,
  type SecretRealmConfig,
  type MapEnemy,
  type ExpeditionPathRule,
  type ExpeditionRewardPath,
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
import { createPlayerCombatUnit,createPlayerTeam } from './stats';
import { battlePortraitPath } from './portraits';
import { grantMapReward } from './mapRewards';
import { rejectAction, succeedAction, type GameActionResult } from './action';
import { unitsToMicros } from './precision';
export interface ExploreBattle {
  kind: 'battle' | 'boss' | 'ambush' | 'elite';
  title: string;
  report: BattleResult;
  sectId?: SectId;
  /** 战斗发生的秘境，用于选择战斗场景；旧记录缺省。 */
  realmId?: SecretRealmId;
  cityId?: 'tianchuan_city';
}
export interface ExploreDetail {
  bestiarySightings?:BestiarySightings;
  domination?: true;
  kind:
    | 'battle'
    | 'boss'
    | 'ambush'
    | 'encounter'
    | 'gather'
    | 'sweep'
    | 'autoRun'
    | 'choice'
    | 'chest'
    | 'elite'
    | 'rest'
    | 'retreat';
  text: string;
  reward: MapReward;
  staminaSpent: number;
  battles: ExploreBattle[];
  reputationGained: number;
  pending?: SecretEncounterInstance;
  /** 本步所选路口；段末战缺省。 */
  path?: ExpeditionPath;
  /** 战败或回城后退回的段首探索度。 */
  setback?: { toExploration: number };
  /** 奇遇链：本次接续到第几节；completed 表示走完并领取了链奖励。 */
  chain?: { step: number; completed?: true; closed?: true };
  /** 每次扫荡消耗一枚地图扫荡令和一轮精力。 */
  times?: number;
}
const emptyReward = (): MapReward => ({ spiritStones: 0, items: [] });
function detail(kind: ExploreDetail['kind'], text: string): ExploreDetail {
  return {
    kind,
    text,
    reward: emptyReward(),
    staminaSpent: 0,
    battles: [],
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
    // 掉落子键：由通道 3/5 派生，掉落项再多也不占用其他通道。
    drop: (lane: number) =>
      keyedUniform(
        keyedHash32(seed.keyLow, seed.keyHigh, base + 3),
        keyedHash32(seed.keyLow, seed.keyHigh, base + 5),
        lane,
      ),
  };
}
export function petBloodMapReward(state:PlayerState,cfg:SecretRealmConfig,random:ReturnType<typeof rng>,reward:MapReward,boss=false):MapReward {
 if(state.pets?.rulesVersion!==3)return reward;
 const realm=PET_REALMS.findIndex(id=>id===cfg.requiredRealm);
 if(random.drop(5000)*10000>=PET_V3.dropBp[Math.max(0,realm)]*(boss?2:1))return reward;
 const major=PET_V3.bloodMapSpecies[cfg.id as keyof typeof PET_V3.bloodMapSpecies];
 const roll=random.drop(5001),others=PET_SPECIES.filter(id=>!major.includes(id));
 // 一半机会应和出战灵兽，其余按地图血脉分布，专养一只时不至于六系分散。
 const active=state.pets.owned.find(p=>p.petId===state.pets!.activePetId);
 const species=active&&random.drop(5003)*10000<PET_V3.bloodActiveBp?active.speciesId:roll<0.4?major[0]:roll<0.8?major[1]:others[Math.min(3,Math.floor((roll-0.8)/0.05))];
 return {...reward,items:[...reward.items,{itemId:'pet_blood_'+species+'_wisp',quantity:random.drop(5002)<0.8?1:2}]};
}
const NEUTRAL_RULE: ExpeditionPathRule = {
  battleBp: 10000, enemyScaleBp: 10000, rolls: 1, stoneBp: 10000, gearBp: 10000, itemBp: {},
};
const itemFamily = (itemId: string) => itemId.replace(/_\d+$/, '');
/** 掉落表：灵石必得；每种材料独立判定；入门装备单独判定后从部位池取一件。
 * 开荒路口按 rule 缩放命中率与灵石并可多掷；扫荡的额外材料单独结算，不占随机通道。 */
function rollDrops(
  cfg: SecretRealmConfig,
  random: ReturnType<typeof rng>,
  rule: ExpeditionPathRule = NEUTRAL_RULE,
): MapReward {
  const drops = cfg.drops,
    items: MapReward['items'] = [],
    add = (itemId: string, quantity: number) => {
      const row = items.find((x) => x.itemId === itemId);
      if (row) row.quantity += quantity;
      else items.push({ itemId, quantity });
    };
  let spiritStones = 0;
  for (let pass = 0; pass < rule.rolls; pass++) {
    // 每一掷占 64 条掉落子通道；首掷灵石用随机通道 4，其后第 n 掷用 11+n（最多 5 掷，占到 15）。
    const off = pass * 64;
    drops.items.forEach((entry, i) => {
      const chance = (entry.chanceBp * (rule.itemBp[itemFamily(entry.itemId)] ?? 10000)) / 10000;
      if (random.drop(off + i * 2) * 10000 < chance)
        add(entry.itemId, entry.min + Math.floor(random.drop(off + i * 2 + 1) * (entry.max - entry.min + 1)));
    });
    const gear = drops.equipment, lane = off + drops.items.length * 2;
    if (random.drop(lane) * 10000 < (gear.chanceBp * rule.gearBp) / 10000)
      add(gear.itemIds[Math.floor(random.drop(lane + 1) * gear.itemIds.length)], 1);
    const base =
      drops.spiritStoneMin +
      Math.floor(random.roll(pass ? 11 + pass : 4) * (drops.spiritStoneMax - drops.spiritStoneMin + 1));
    spiritStones += Math.floor((base * rule.stoneBp) / 10000);
  }
  return { spiritStones, items };
}
/** Preserve the expected rewards of 47 ordinary steps in 27; fixed bosses/chests stay intact. */
function expeditionDrops(cfg: SecretRealmConfig, random: ReturnType<typeof rng>, rule: ExpeditionPathRule) {
  const reward = rollDrops(cfg, random, rule), {numerator,denominator} = MAP_CONFIG.expedition.rewardScale;
  const scale = (n: number, lane: number) => Math.floor(n * numerator / denominator) +
    (random.drop(2048 + lane) < (n * numerator % denominator) / denominator ? 1 : 0);
  return {spiritStones:scale(reward.spiritStones,0),items:reward.items.map((row,i)=>({...row,quantity:scale(row.quantity,i+1)}))};
}
/** A full major realm advantage at the corresponding period suppresses wild monsters. */
export function canDominateExpedition(state: PlayerState, cfg: SecretRealmConfig) {
  const difference = REALMS.findIndex(r=>r.id===state.realm.realmId) - REALMS.findIndex(r=>r.id===cfg.requiredRealm);
  return difference > 1 || difference === 1 && state.realm.periodIndex >= cfg.requiredPeriod;
}
/** 战后残余状态（万分比）；满状态返回 undefined。 */
function conditionAfter(report: BattleResult): ExpeditionCondition | undefined {
  const end = report.logs.at(-1)?.player;
  if (!end || end.maxHealth <= 0) return undefined;
  const healthBp = Math.min(10000, Math.max(1, Math.floor((end.health * 10000) / end.maxHealth))),
    spiritBp = end.maxSpirit > 0
      ? Math.min(10000, Math.max(0, Math.floor((end.spirit * 10000) / end.maxSpirit)))
      : 10000;
  return healthBp === 10000 && spiritBp === 10000 ? undefined : { healthBp, spiritBp };
}
interface ExpeditionBattle {
  /** 战败时退回的段首探索度。 */
  checkpoint: number;
  rule?: ExpeditionPathRule;
  pool?: readonly MapEnemy[];
}
function battle(
  next: PlayerState,
  cfg: SecretRealmConfig,
  enemy: MapEnemy,
  kind: ExploreBattle['kind'],
  random: ReturnType<typeof rng>,
  expedition: ExpeditionBattle,
  sectId?: SectId,
): GameActionResult<ExploreDetail> {
  const formation = BATTLE_FORMATIONS.map;
  const disciple = sectId ? `${SECTS.find((s) => s.id === sectId)!.name}执法弟子` : undefined;
  const rule = expedition.rule ?? NEUTRAL_RULE;
  let foes: CombatUnit[];
  if (kind === 'ambush') {
    const size = formation.ambush.size, scale = groupScaleBp(size);
    foes = Array.from({ length: size }, (_, i) => createEnemyUnit(enemy, i, {
      name: disciple ? (size > 1 ? `${disciple}·${'甲乙丙'[i]}` : disciple) : enemy.name,
      kind: 'cultivator', scaleBp: scale,
      ...(sectId ? { portrait: battlePortraitPath(formation.ambush.enforcerPortraits[sectId]) } : {}),
    }));
  } else if (kind === 'boss') {
    const escorts = pickMapEscorts(cfg, enemy, formation.boss.escorts, i => random.roll(10 + i));
    foes = [createEnemyUnit(enemy, 0, { scaleBp: escorts.length ? formation.boss.leaderScaleBp : 10000, monsterTier: 'boss' }),
      ...escorts.map((row, i) => createEnemyUnit(row, i + 1, { scaleBp: formation.boss.escortScaleBp }))];
  } else if (kind === 'elite') {
    // 段末精英：本秘境小怪加强为首领，另一只小怪随行。
    const escort = pickMapEscorts(cfg, enemy, 1, i => random.roll(10 + i))[0];
    foes = [
      createEnemyUnit(enemy, 0, { name: `${enemy.name}·精英`, scaleBp: formation.elite.leaderScaleBp, monsterTier: 'elite' }),
      createEnemyUnit(escort, 1, { scaleBp: formation.elite.escortScaleBp }),
    ];
  } else {
    // 随机通道 9 取人数，10/11 取随从；不影响既有通道 0–8。
    const size = pickGroupSize(formation.battleSizeWeights, random.roll(9)),
      scale = Math.max(1, Math.round((groupScaleBp(size) * rule.enemyScaleBp) / 10000));
    foes = [enemy, ...pickMapEscorts(cfg, enemy, size - 1, i => random.roll(10 + i), expedition.pool)]
      .map((row, i) => createEnemyUnit(row, i, { scaleBp: scale }));
  }
  const player = createPlayerCombatUnit(next),
    worn = next.mapProgress.realms[cfg.id].condition;
  if (worn) {
    player.health = Math.max(1, Math.floor((player.stats.health * worn.healthBp) / 10000));
    player.spirit = Math.floor((player.stats.spirit * worn.spiritBp) / 10000);
  }
  const domination = kind !== 'ambush' && canDominateExpedition(next,cfg);
  const report = domination ? null : runTeamBattle({ allies: createPlayerTeam(next,player), enemies: foes }, random.battleSeed);
  const d = detail(kind, domination ? '气势碾压，群妖俯首，战利品归入纳戒。'
    : report!.winner === 'player' ? '战意收束，战利品归入纳戒。' : '力有未逮，负伤退回段首。');
  if (domination) d.domination = true;
  if (report) d.battles.push({kind,
    title:kind==='ambush'?'执法弟子截杀':kind==='boss'?'守关 Boss':kind==='elite'?'段末精英':enemy.name,
    report,realmId:cfg.id,...(sectId?{sectId}:{})});
  if (domination || report!.winner === 'player') {
    d.reward = kind === 'boss' ? cfg.bossReward
      : kind === 'elite' ? rollDrops(cfg,random,{...NEUTRAL_RULE,rolls:MAP_CONFIG.expedition.eliteRolls})
      : expeditionDrops(cfg,random,rule);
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
    d.reward=petBloodMapReward(next,cfg,random,d.reward,kind==='boss');
    d.reward={...d.reward,items:[...d.reward.items,...rollSand(cfg.id,cfg.requiredRealm,kind,random.drop)]};
    const granted = grantMapReward(next, d.reward);
    if (!granted.ok) return granted;
    next = granted.nextState;
    if (kind==='boss' && !next.mapProgress.realms[cfg.id].bossDefeated)
      d.reputationGained=RENOWN.bosses[cfg.order-1]??0;
    if(!grantRenown(next,d.reputationGained)) return rejectAction(next,'resource_overflow');
    const progress = next.mapProgress.realms[cfg.id];
    // 胜过段末战即进入新的一段，状态回满；普通战斗把余量带到下一步。
    if (kind === 'boss' || kind === 'elite') resetStage(progress);
    else {
      const after = report ? conditionAfter(report) : progress.condition;
      if (after) progress.condition = after;
      else delete progress.condition;
    }
    if (kind === 'boss') progress.bossDefeated = true;
  } else {
    const progress = next.mapProgress.realms[cfg.id];
    progress.exploration = expedition.checkpoint;
    resetStage(progress);
    d.setback = { toExploration: expedition.checkpoint };
    next.injury = {
      active: true,
      healAtAge: Math.max(
        next.injury.active ? next.injury.healAtAge : 0,
        next.age + MAP_CONFIG.injuryYears,
      ),
    };
  }
  const sightings=bestiarySightings(next,report ? getBattleMonsterIds(report) : foes.flatMap(f=>f.monsterId?[f.monsterId]:[]));
  if(sightings.seenIds.length){next=recordBestiarySightings(next,sightings.seenIds);d.bestiarySightings=sightings;}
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

export type ExpeditionPath = ExpeditionRewardPath | 'encounter' | 'rest';
export type ExpeditionGuardian = 'elite' | 'boss';
const EXPEDITION = MAP_CONFIG.expedition;
const FULL_CONDITION: Readonly<ExpeditionCondition> = { healthBp: 10000, spiritBp: 10000 };
/** 公开路口键：只决定路口类型，不参与任何结果判定。 */
const PATH_KEY_LOW = 0x50415448;
/** 段首存档点：不超过当前探索度的最近段首（0 / 10 / 20）。 */
export function getExpeditionCheckpoint(exploration: number) {
  return [0, ...MAP_CONFIG.milestones.slice(0, -1)].filter((m) => m <= exploration).at(-1) ?? 0;
}
export function getExpeditionCondition(state: PlayerState, realmId: SecretRealmId): ExpeditionCondition {
  return state.mapProgress.realms[realmId].condition ?? FULL_CONDITION;
}
/** 第几段（0 外围、1 腹地、2 深处）。 */
export function getExpeditionStage(step: number) {
  const i = MAP_CONFIG.milestones.findIndex((m) => step <= m);
  return i < 0 ? MAP_CONFIG.milestones.length - 1 : i;
}
/** 老档只补当前段可确认的记录；普通待办已在 seen 中，链待办尚未接续也要计数。 */
function expeditionEncounterCounts(state: PlayerState, realmId: SecretRealmId): [number, number, number] {
  const progress = state.mapProgress.realms[realmId];
  if (progress.encountersByStage) return [...progress.encountersByStage];
  const pending = state.mapProgress.pendingSecretEncounter;
  const inThisRealm = pending?.realmId === realmId;
  const pendingEncounter = inThisRealm ? getSecretEncounter(realmId, pending.encounterId) : undefined;
  // 旧50轮档第16/31步会迁至10/20：链待办按节次归段，普通待办按下一步归段。
  const stage = pendingEncounter?.chainIndex ?? getExpeditionStage(progress.exploration + 1);
  const pendingChain = pendingEncounter?.chainIndex !== undefined;
  const pendingNormal = inThisRealm && pendingEncounter?.chainIndex === undefined &&
    !progress.seenEncounters?.includes(pending.encounterId);
  const chainSeen = pendingChain || (progress.chain?.step ?? 0) > stage ||
    (progress.chain?.closed && progress.chain.step === stage);
  const counts: [number, number, number] = [0, 0, 0];
  counts[stage] = Math.min(EXPEDITION.encounterLimitPerStage,
    (progress.seenEncounters?.length ?? 0) + (chainSeen ? 1 : 0) + (pendingNormal ? 1 : 0));
  return counts;
}
export function getExpeditionEncounterCount(state: PlayerState, realmId: SecretRealmId, step: number) {
  return expeditionEncounterCounts(state, realmId)[getExpeditionStage(step)];
}
/** 本段是否轮到奇遇链的下一节：上一节已接续、未了结、尚未走完。 */
export function isExpeditionChainDue(state: PlayerState, realmId: SecretRealmId, step: number) {
  const c = state.mapProgress.realms[realmId].chain ?? { step: 0 };
  return getExpeditionEncounterCount(state, realmId, step) < EXPEDITION.encounterLimitPerStage &&
    !c.closed && c.step < 3 && c.step === getExpeditionStage(step);
}
/** 换段（胜段末、战败、回城）时清掉段内记录。 */
function resetStage(progress: PlayerState['mapProgress']['realms'][SecretRealmId]) {
  delete progress.condition;
  delete progress.seenEncounters;
}
/** 下一步序号及是否段末战；已通关返回 null。旧档停在 30 未胜守关时，下一步仍是守关。 */
export function getExpeditionStep(
  state: PlayerState,
  realmId: SecretRealmId,
): { step: number; guardian: ExpeditionGuardian | null } | null {
  const p = state.mapProgress.realms[realmId];
  if (p.bossDefeated) return null;
  const step = Math.min(p.exploration + 1, MAP_CONFIG.explorationMax);
  return {
    step,
    guardian:
      step === MAP_CONFIG.explorationMax ? 'boss' : MAP_CONFIG.milestones.includes(step) ? 'elite' : null,
  };
}
/** 下一步段末对手。公开状态决定展示物种，刷新不换人；战力沿用本秘境档位。 */
export function getExpeditionGuardian(
  state: PlayerState,
  realmId: SecretRealmId,
): { kind: ExpeditionGuardian; step: number; leader: MapEnemy } | null {
  const cfg = getSecretRealmConfig(realmId), at = cfg && getExpeditionStep(state, cfg.id);
  if (!cfg || !at?.guardian) return null;
  const pool = at.guardian === 'boss' ? cfg.bossPool ?? [cfg.boss] : cfg.enemies;
  const index = Math.floor(keyedUniform(PATH_KEY_LOW ^ 0x424f5353, cfg.order, state.mapProgress.actionNonce) * pool.length);
  return {
    kind: at.guardian,
    step: at.step,
    leader: pool[index],
  };
}
/** 战斗路线加权不放回，歇脚点与奇遇不会挤掉彼此。展示与结算复用同一个公开抽取。 */
export function getExpeditionPaths(state: PlayerState, realmId: SecretRealmId): ExpeditionPath[] | null {
  const cfg = getSecretRealmConfig(realmId), at = cfg && getExpeditionStep(state, cfg.id);
  if (!cfg || !at || at.guardian) return null;
  const roll = (lane: number) => keyedUniform(PATH_KEY_LOW, cfg.order, state.mapProgress.actionNonce * 8 + lane);
  const pool = EXPEDITION.pathGroups.flat();
  const picked: ExpeditionPath[] = [];
  if (state.mapProgress.realms[realmId].restSteps?.includes(at.step)) picked.push('rest');
  const chainDue = isExpeditionChainDue(state, realmId, at.step);
  const lastFork = MAP_CONFIG.milestones.includes(at.step + 1);
  if (getExpeditionEncounterCount(state, realmId, at.step) < EXPEDITION.encounterLimitPerStage &&
      ((lastFork && chainDue) || roll(3) * 10000 < EXPEDITION.encounterChanceBp)) {
    picked.push('encounter');
  }
  while (picked.length < 3) {
    let draw = roll(picked.length) * pool.reduce((sum, id) => sum + EXPEDITION.pathWeights[id], 0);
    const index = pool.findIndex(id => (draw -= EXPEDITION.pathWeights[id]) < 0);
    picked.push(pool.splice(index, 1)[0]);
  }
  for (let i = picked.length - 1; i > 0; i--) {
    const j = Math.floor(roll(3 + i) * (i + 1));
    [picked[j], picked[i]] = [picked[i], picked[j]];
  }
  return picked;
}

export function exploreSecretRealm(
  state: PlayerState,
  realmId: string,
  seed: BattleSeed,
  pathIndex?: number,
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
  const at = getExpeditionStep(state, cfg.id);
  if (!at) return rejectAction(state, 'realm_cleared');
  const paths = getExpeditionPaths(state, cfg.id);
  let path: ExpeditionPath | undefined;
  if (!paths) {
    if (pathIndex !== undefined) return rejectAction(state, 'expedition_path_invalid');
  } else {
    if (pathIndex === undefined || !Number.isSafeInteger(pathIndex) || pathIndex < 0 || pathIndex >= paths.length)
      return rejectAction(state, 'expedition_path_required');
    path = paths[pathIndex];
  }
  if (getRemainingRealmRuns(state, cfg.id) < 1)
    return rejectAction(state, 'realm_daily_limit');
  if (state.mapProgress.actionNonce >= MAX_MAP_ACTION_NONCE)
    return rejectAction(state, 'map_nonce_overflow');
  const spent = consumeStamina(state, MAP_CONFIG.exploreCost);
  if (!spent.ok) return spent;
  const next = spent.nextState;
  next.mapProgress.actionNonce++;
  next.mapProgress.dailyRunsByRealm[cfg.id] =
    (state.mapProgress.dailyRunsByRealm[cfg.id] ?? 0) + 1;
  const progress = next.mapProgress.realms[cfg.id],
    expedition: ExpeditionBattle = { checkpoint: getExpeditionCheckpoint(progress.exploration) };
  progress.encountersByStage = expeditionEncounterCounts(state, cfg.id);
  // 首次结算用独立随机域排定各段歇脚点，跳过段首满血步和守关步。
  const schedule = progress.restSteps ?? MAP_CONFIG.milestones.map((end, stage) => {
    const first = (MAP_CONFIG.milestones[stage - 1] ?? 0) + 2;
    const draw = keyedUniform((seed.keyLow ^ 0x52455354) >>> 0, seed.keyHigh, next.mapProgress.actionNonce * 4 + stage);
    return first + Math.floor(draw * (end - first));
  });
  progress.restSteps = schedule.filter(step => step > at.step);
  progress.exploration = at.step;
  const random = rng(seed, next.mapProgress.actionNonce);
  let result: GameActionResult<ExploreDetail>, hostile: SectId | undefined;
  const guardian = getExpeditionGuardian(state, cfg.id);
  if (guardian) result = battle(next, cfg, guardian.leader, guardian.kind, random, expedition);
  else if ((hostile = ambusher(next, random)))
    result = battle(next, cfg, cfg.enforcer, 'ambush', random, expedition, hostile);
  else if (path === 'rest') {
    // 调息是额外行动，不占开荒轮数，不能靠歇脚跨过必战轮。
    progress.exploration = state.mapProgress.realms[cfg.id].exploration;
    const worn = progress.condition ?? FULL_CONDITION,
      healed = {
        healthBp: Math.min(10000, worn.healthBp + EXPEDITION.restRecoverBp),
        spiritBp: Math.min(10000, worn.spiritBp + EXPEDITION.restRecoverBp),
      };
    if (healed.healthBp === 10000 && healed.spiritBp === 10000) delete progress.condition;
    else progress.condition = healed;
    result = succeedAction(next, detail('rest', '寻一处石檐歇脚，调息片刻。'));
  } else if (path === 'encounter') {
    progress.encountersByStage[getExpeditionStage(at.step)]++;
    let encounterId: string;
    if (isExpeditionChainDue(state, cfg.id, at.step)) encounterId = cfg.chain.nodes[getExpeditionStage(at.step)].id;
    else {
      // 同段不重复；四个都遇过后重新轮一遍。
      const seen = progress.seenEncounters ?? [],
        fresh = cfg.encounters.filter((e) => !seen.includes(e.id)),
        pool = fresh.length ? fresh : cfg.encounters;
      encounterId = pool[Math.floor(random.roll(1) * pool.length)].id;
      progress.seenEncounters = fresh.length ? [...seen, encounterId] : [encounterId];
    }
    next.mapProgress.pendingSecretEncounter = {
      instanceId: next.mapProgress.actionNonce,
      realmId: cfg.id,
      encounterId,
    };
    result = succeedAction(next, {
      ...detail('encounter', '山路有缘，静待抉择。'),
      pending: { ...next.mapProgress.pendingSecretEncounter },
    });
  } else {
    const baseRule = EXPEDITION.paths[path!];
    const jackpot = baseRule.jackpotBp !== undefined && random.roll(3) * 10000 < baseRule.jackpotBp;
    const rule = jackpot ? { ...baseRule, rolls: baseRule.jackpotRolls!, stoneBp: 10000 } : baseRule;
    expedition.rule = rule;
    const pool = getMapEncounterPool(cfg, path as ExpeditionRewardPath);
    expedition.pool = pool;
    // 所有非机缘的前进路线都必须结算战斗，丰收只提高胜利奖励。
    result = battle(
        next,
        cfg,
        pool[Math.floor(random.roll(1) * pool.length)],
        'battle',
        random,
        expedition,
      );
  }
  if (!result.ok) return rejectAction(state, result.reason);
  return succeedAction(result.nextState, {
    ...result.detail,
    ...(path ? { path } : {}),
    staminaSpent: MAP_CONFIG.exploreCost,
  });
}
/** 重新开始本段：进度退回段首、状态回满，不耗精力；界面确认后调用。 */
export function retreatExpedition(state: PlayerState, realmId: string): GameActionResult<ExploreDetail> {
  if (!ready(state)) return rejectAction(state, 'invalid_map_state');
  const cfg = getSecretRealmConfig(realmId);
  if (!cfg) return rejectAction(state, 'unknown_secret_realm');
  if (getRealmNodeStatus(state, cfg.id) !== 'unlocked')
    return rejectAction(state, 'secret_realm_locked');
  if (state.mapProgress.pendingSecretEncounter)
    return rejectAction(state, 'secret_encounter_pending');
  if (state.mapProgress.currentMapNodeId !== cfg.id)
    return rejectAction(state, 'map_travel_required');
  if (!getExpeditionStep(state, cfg.id)) return rejectAction(state, 'realm_cleared');
  const checkpoint = getExpeditionCheckpoint(state.mapProgress.realms[cfg.id].exploration);
  if (state.mapProgress.realms[cfg.id].exploration === checkpoint)
    return rejectAction(state, 'expedition_at_checkpoint');
  const next = clonePlayerState(state), progress = next.mapProgress.realms[cfg.id];
  progress.encountersByStage = expeditionEncounterCounts(state, cfg.id);
  progress.exploration = checkpoint;
  resetStage(progress);
  return succeedAction(next, {
    ...detail('retreat', `本段已重新开始，进度退回 ${checkpoint}/${MAP_CONFIG.explorationMax}，气血与灵力恢复全满。`),
    setback: { toExploration: checkpoint },
  });
}
const mergeRewards = (a: MapReward, b: MapReward): MapReward => {
  const items = a.items.map((x) => ({ ...x }));
  for (const x of b.items) {
    const row = items.find((y) => y.itemId === x.itemId);
    if (row) row.quantity += x.quantity;
    else items.push({ ...x });
  }
  return { spiritStones: a.spiritStones + b.spiritStones, items };
};
export function resolveSecretEncounter(
  state: PlayerState,
  choiceIndex: number,
  seed: BattleSeed,
): GameActionResult<ExploreDetail> {
  if (!ready(state) || !validSeed(seed)) return rejectAction(state, 'invalid_map_state');
  const p = state.mapProgress.pendingSecretEncounter;
  if (!p) return rejectAction(state, 'no_secret_encounter');
  const found = getSecretEncounter(p.realmId, p.encounterId)!,
    { encounter, chainIndex } = found;
  if (!Number.isSafeInteger(choiceIndex) || !encounter.choices[choiceIndex])
    return rejectAction(state, 'invalid_choice');
  const choice = encounter.choices[choiceIndex],
    worn = state.mapProgress.realms[p.realmId].condition ?? FULL_CONDITION,
    hpCost = choice.cost?.healthBp ?? 0,
    stoneCost = unitsToMicros(choice.cost?.spiritStones ?? 0);
  // 代价须付得起：气血至少留一分，灵石不得透支。
  if (hpCost && worn.healthBp <= hpCost) return rejectAction(state, 'insufficient_health');
  if (stoneCost > state.resources.spiritStone) return rejectAction(state, 'insufficient_currency');
  const paid = clonePlayerState(state),
    progress = paid.mapProgress.realms[p.realmId];
  progress.encountersByStage = expeditionEncounterCounts(state, p.realmId);
  paid.resources.spiritStone -= stoneCost;
  if (hpCost) progress.condition = { healthBp: worn.healthBp - hpCost, spiritBp: worn.spiritBp };
  let reward = choice.reward, chain: ExploreDetail['chain'];
  if (chainIndex !== undefined) {
    if (choice.advance) {
      progress.chain = { step: chainIndex + 1 };
      chain = { step: chainIndex + 1 };
      if (chainIndex + 1 === 3) {
        reward = mergeRewards(reward, getSecretRealmConfig(p.realmId)!.chain.reward);
        chain.completed = true;
      }
    } else {
      progress.chain = { step: chainIndex, closed: true };
      chain = { step: chainIndex, closed: true };
    }
  }
  const grant = grantMapReward(paid, reward);
  if (!grant.ok) return rejectAction(state, grant.reason);
  grant.nextState.mapProgress.pendingSecretEncounter = null;
  // 选择为配置固定奖励，消费既有待办即可防重领；不再占用新的随机序号。
  return succeedAction(grant.nextState, {
    ...detail('choice', choice.text),
    reward,
    ...(chain ? { chain } : {}),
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
/** 按副本自身品阶给材料，跨境界回刷也不会产出高阶材料。 */
export function getSweepBonus(cfg: SecretRealmConfig) {
  const tier = PROGRESSION.sweepBonuses.find(row => row.realmId === cfg.requiredRealm);
  if (!tier) return [];
  return cfg.drops.items.flatMap(({ itemId }) => {
    const family = itemFamily(itemId);
    const quantity = family === 'yaogu' ? tier.bone : family === 'yaodan' ? tier.core : 0;
    return quantity ? [{ itemId, quantity }] : [];
  });
}

/** 同一副本当天已用的第几次额度，从 1 开始。扫荡、自动历练和驻守共用。 */
function repeatDrops(
  state: PlayerState, cfg: SecretRealmConfig, random: ReturnType<typeof rng>, dailyRun: number,
) {
  const reward = petBloodMapReward(state, cfg, random, rollDrops(cfg, random));
  reward.items.push(...rollSand(cfg.id,cfg.requiredRealm,'normal',random.drop));
  if (dailyRun % PROGRESSION.sweepBonusInterval === 0) {
    for (const extra of getSweepBonus(cfg)) {
      const row = reward.items.find(item => item.itemId === extra.itemId);
      if (row) row.quantity += extra.quantity;
      else reward.items.push(extra);
    }
  }
  return reward;
}

export function sweepSecretRealm(
  state: PlayerState,
  realmId: string,
  times: number,
  seed: BattleSeed,
  autoSellEquipment = false,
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
    times > PROGRESSION.mapSweepDailyLimit
  )
    return rejectAction(state, 'invalid_sweep_count');
  if (times > getRemainingRealmSweeps(state, cfg.id))
    return rejectAction(state, 'realm_daily_limit');
  if (state.mapProgress.actionNonce + times > MAX_MAP_ACTION_NONCE)
    return rejectAction(state, 'map_nonce_overflow');
  const tokens = consumeProgressionItem(state, 'map_token', times);
  if (!tokens.ok) return tokens;
  const cost = times * MAP_CONFIG.exploreCost;
  const spent = consumeStamina(tokens.nextState, cost);
  if (!spent.ok) return rejectAction(state, spent.reason);
  let next = spent.nextState;
  const used = state.mapProgress.dailySweepsByRealm?.[cfg.id] ?? 0;
  spendRealmRuns(next,cfg.id,times);
  const d = detail('sweep', `扫荡 ${times} 次，山河已入行囊。`);
  const encountered:string[]=[];
  d.staminaSpent = cost;
  d.times = times;
  for (let i = 0; i < times; i++) {
    next.mapProgress.actionNonce++;
    // 劫修玩法待定：扫荡不触发伏击，每次都按妖兽掉落结算。
    const sweepRandom=rng(seed,next.mapProgress.actionNonce);
    const rolled = repeatDrops(next, cfg, sweepRandom, used + i + 1);
    const reward: MapReward = { spiritStones: rolled.spiritStones, items: [] };
    for (const drop of rolled.items) {
      const item = getItemConfig(drop.itemId);
      if (autoSellEquipment && item?.category === 'equipment' && item.sellPrice > 0) {
        reward.spiritStones += item.sellPrice * drop.quantity;
      } else reward.items.push(drop);
    }
    const grant = grantMapReward(next, reward);
    if (!grant.ok) return rejectAction(state, grant.reason);
    next = grant.nextState;
    const random=rng(seed,next.mapProgress.actionNonce);
    const pool=random.roll(8)*10000<BESTIARY_PROGRESS_RULES.sweepBossChanceBp?(cfg.bossPool??[cfg.boss]):cfg.enemies;
    encountered.push(pool[Math.floor(random.roll(9)*pool.length)].monsterId!);
    d.reward.spiritStones += reward.spiritStones;
    d.reward.items.push(...reward.items);
  }
  d.bestiarySightings=bestiarySightings(state,encountered);
  next=recordBestiarySightings(next,encountered);
  return succeedAction(next, d);
}

export function spendRealmRuns(p:PlayerState,id:string,n:number){
  const counts=p.mapProgress.dailySweepsByRealm??={};
  counts[id]=(counts[id]??0)+n;
}
export function getRemainingRealmSweeps(state:PlayerState,realmId:string) {
  return PROGRESSION.mapSweepDailyLimit-(state.mapProgress.dailySweepsByRealm?.[realmId]??0);
}
/** 道徒驻守与普通扫荡调用同一掉落表，结算后暂存在门下。 */
export function stationedDrops(
  state: PlayerState, cfg: SecretRealmConfig, seed: BattleSeed, nonce: number, dailyRun: number,
) {
  return repeatDrops(state, cfg, rng(seed, nonce), dailyRun);
}
export function autoRunSecretRealm(state:PlayerState,realmId:string,seed:BattleSeed):GameActionResult<ExploreDetail> {
  if(!ready(state)||!validSeed(seed))return rejectAction(state,'invalid_map_state');
  const cfg=getSecretRealmConfig(realmId);
  if(!cfg)return rejectAction(state,'unknown_secret_realm');
  if(getRealmNodeStatus(state,cfg.id)!=='unlocked')return rejectAction(state,'secret_realm_locked');
  if(!isRealmNodeCleared(state,cfg.id))return rejectAction(state,'sweep_not_unlocked');
  if(getRemainingRealmSweeps(state,realmId)<1)return rejectAction(state,'realm_daily_limit');
  if(state.mapProgress.currentMapNodeId!==cfg.id)return rejectAction(state,'map_travel_required');
  if(state.mapProgress.pendingSecretEncounter)return rejectAction(state,'secret_encounter_pending');
  if(state.mapProgress.actionNonce>=MAX_MAP_ACTION_NONCE)return rejectAction(state,'map_nonce_overflow');
  const spent=consumeStamina(state,MAP_CONFIG.exploreCost);if(!spent.ok)return spent;
  let next=spent.nextState;next.mapProgress.actionNonce++;
  spendRealmRuns(next,realmId,1);
  const random=rng(seed,next.mapProgress.actionNonce),enemy=cfg.enemies[Math.floor(random.roll(8)*cfg.enemies.length)];
  const report=runTeamBattle({allies:createPlayerTeam(next),enemies:[createEnemyUnit(enemy,0,{scaleBp:10000})]},random.battleSeed);
  const won=report.winner==='player',d=detail('autoRun',won?'自动历练获胜，战利品已入纳戒。':'自动历练失利，已停止。');
  d.staminaSpent=MAP_CONFIG.exploreCost;d.battles=[{kind:'battle',title:cfg.name+' · 自动历练',report,realmId:cfg.id}];
  if (won) {
    const dailyRun = PROGRESSION.mapSweepDailyLimit - getRemainingRealmSweeps(next, realmId);
    d.reward = repeatDrops(next, cfg, random, dailyRun);
    const grant = grantMapReward(next, d.reward);
    if (!grant.ok) return rejectAction(state, grant.reason);
    next = grant.nextState;
  }
  const ids=getBattleMonsterIds(report);d.bestiarySightings=bestiarySightings(next,ids);next=recordBestiarySightings(next,ids);
  return succeedAction(next,d);
}

/** 天川教学不耗精力。只接受下一关，战败可重试，已领取的奖励不可重复获取。 */
export function fightTianchuan(state: PlayerState, stage: number, seed: BattleSeed): GameActionResult<ExploreDetail> {
  const m = state.mapProgress;
  if (!ready(state) || !validSeed(seed)) return rejectAction(state, 'invalid_map_state');
  if (m.currentMapNodeId !== MAP_START_NODE_ID) return rejectAction(state, 'map_travel_required');
  if (m.pendingSecretEncounter) return rejectAction(state, 'secret_encounter_pending');
  if (m.actionNonce >= MAX_MAP_ACTION_NONCE) return rejectAction(state, 'map_nonce_overflow');
  if (!moduleUnlocked(state, 'map') || !isStoryCompleted(state, 'tianchuan'))
    return rejectAction(state, 'stage_locked');
  const level = TIANCHUAN.stages[stage - 1];
  if (!level || stage !== (m.tianchuanCleared ?? 0) + 1) return rejectAction(state, 'stage_locked');
  const foe = TIANCHUAN.foes[level.enemy];
  const next = clonePlayerState(state);
  const random = rng(seed, ++next.mapProgress.actionNonce);
  const enemy = createEnemyUnit({
    name: foe.name, activeSkillIds: [],
    stats: { ...TIANCHUAN.base, health: level.hp, attack: level.attack },
  }, 0, { kind: 'cultivator', portrait: foe.image });
  const report = runTeamBattle({ allies: createPlayerTeam(next), enemies: [enemy] }, random.battleSeed);
  const won = report.winner === 'player';
  const final = stage === TIANCHUAN.stages.length;
  const d = detail('battle', won ? (final ? '天川十关已破，结识道友苏若竹。' : '街巷平定，下一关已开启。') : '暂退一步，调整配招后再战。');
  d.battles.push({kind: final ? 'boss' : 'battle', title: '天川主城 · ' + level.name, cityId: 'tianchuan_city', report});
  if (!won) return succeedAction(next, d);
  next.mapProgress.tianchuanCleared = stage;
  d.reward.spiritStones = level.stones;
  const grant = grantMapReward(next, d.reward);
  return grant.ok ? succeedAction(grant.nextState, d) : rejectAction(state, grant.reason);
}
