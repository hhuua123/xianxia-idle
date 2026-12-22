import file from '../config/map.json';
import { expandMapBestiary } from './mapBestiary';
import { deepFreeze } from './configValidate';
import { getMonster, isMonsterId } from './bestiary';
import { getRealmGradeById } from './realmGrade';
import { REALMS } from './config';
import { getItemConfig } from './itemConfig';
import { getGongfaSource } from './gongfaConfig';
import { getSkillConfig } from './skillConfig';
import { SECT_IDS, type RealmId } from '../types/player';
import {
  SECRET_REALM_IDS,
  MUD_ROOM_IDS,
  MAP_START_NODE_ID,
  type SecretRealmId,
  type MudRoomId,
  type MapReward,
} from '../types/map';
import { COMBAT_STAT_IDS, type CombatStats } from '../types/combat';
import { RESOURCE_MICROS_PER_UNIT } from './precision';
export interface MapEnemy {
  id: string;
  name: string;
  /** 怪物库条目，决定头像与神通身份；基础数值仍以本配置为准。秘境小怪与首领必填，执法弟子不填。 */
  monsterId?: string;
  /** 新图鉴条目沿用的旧 beast/outlaw 模板编号（数值同源）。 */
  templateEnemyId?: string;
  stats: CombatStats;
  activeSkillIds: string[];
}
export interface SecretEncounterChoice {
  label: string;
  text: string;
  reward: MapReward;
  /** 代价型选项：扣当前气血（万分比，须留有余量）或灵石。 */
  cost?: { healthBp?: number; spiritStones?: number };
  /** 奇遇链节点：选此项则接续下一节，另一项则了结此链。 */
  advance?: true;
}
export interface SecretEncounterConfig {
  id: string;
  title: string;
  text: string;
  choices: SecretEncounterChoice[];
}
export interface SecretRealmConfig {
  id: SecretRealmId;
  name: string;
  requiredRealm: RealmId;
  requiredPeriod: number;
  order: number;
  text: string;
  enemies: MapEnemy[];
  boss: MapEnemy;
  /** 同档守关物种池；旧配置缺省时仅使用 boss。 */
  bossPool?: MapEnemy[];
  enforcer: MapEnemy;
  drops: {
    spiritStoneMin: number;
    spiritStoneMax: number;
    /** 每项独立判定：命中概率（万分比）与数量区间 */
    items: { itemId: string; chanceBp: number; min: number; max: number }[];
    /** 入门装备：命中后从本副本部位池等概率取一件 */
    equipment: { chanceBp: number; itemIds: string[] };
  };
  ambushBonus: { spiritStones: number; reputation: number };
  bossReward: MapReward;
  encounters: SecretEncounterConfig[];
  /** 奇遇链：三节依次出现在外围、腹地、深处；走完给 reward。 */
  chain: {
    id: string;
    title: string;
    reward: MapReward;
    nodes: SecretEncounterConfig[];
  };
  chests: { milestone: number; reward: MapReward }[];
}
/** 三段开荒路口规则。itemBp 按材料族（物品 ID 去掉 `_品级` 后缀）缩放命中率，未列出按 10000。 */
export type ExpeditionRewardPath = 'herbSlope' | 'stoneCreek' | 'beastDen' | 'lostCache' | 'mistMarsh' | 'sealedShrine' | 'perilous' | 'beastKing' | 'swordArray';
export interface ExpeditionPathRule {
  jackpotBp?: number;
  jackpotRolls?: number;
  battleBp: number;
  enemyScaleBp: number;
  rolls: number;
  stoneBp: number;
  gearBp: number;
  itemBp: Record<string, number>;
}
export interface MudRoom {
  id: MudRoomId;
  name: string;
  text: string;
  col: number;
  row: number;
  links: Partial<Record<'north' | 'south' | 'east' | 'west', MudRoomId>>;
  npcs: {
    name: string;
    text: string;
    action: 'appease' | 'shop' | 'inventory' | 'sect' | 'preview';
  }[];
}
export interface MapNode {
  id: string;
  name: string;
  kind: 'city' | 'sect' | 'secret' | 'trial' | 'leisure';
  x: number;
  y: number;
  badge?: string;
  preview?: string;
}
export type MapConfig = Omit<
  typeof file,
  'rooms' | 'realms' | 'nodes' | 'initialRoomId' | 'wanderers' | 'expedition'
> & {
  expedition: {
    encounterLimitPerStage: number;
    note?: string;
    rewardScale: { numerator: number; denominator: number };
    pathGroups: ExpeditionRewardPath[][];
    pathWeights: Record<ExpeditionRewardPath, number>;
    paths: Record<ExpeditionRewardPath, ExpeditionPathRule>;
    encounterChanceBp: number;
    healthWarningBp: number;
    restRecoverBp: number;
    /** 段末精英胜利时按中性掉落表掷几次。 */
    eliteRolls: number;
  };
  rooms: MudRoom[];
  realms: SecretRealmConfig[];
  nodes: MapNode[];
  initialRoomId: MudRoomId;
  wanderers: {
    id: string;
    name: string;
    roomId: MudRoomId;
    text: string;
    reward: MapReward;
    trade: { itemId: string; price: number };
  }[];
};
export function validateMapFile(raw: unknown): Readonly<MapConfig> {
  const c = raw as MapConfig;
  const fail: (label: string) => never = (label) => {
    throw new Error(`[map.json] invalid ${label}`);
  };
  const int = (n: unknown, min = 0): n is number =>
    typeof n === 'number' && Number.isSafeInteger(n) && n >= min && n <= 0xffffffff;
  const text = (s: unknown) => typeof s === 'string' && s.trim().length > 0;
  const reward = (r: MapReward) =>
    r &&
    int(r.spiritStones) &&
    Number.isSafeInteger(r.spiritStones * RESOURCE_MICROS_PER_UNIT) &&
    Array.isArray(r.items) &&
    r.items.every((i) => getItemConfig(i.itemId) && int(i.quantity, 1));
  const enemy = (e: MapEnemy, bestiary = true) =>
    e &&
    text(e.id) &&
    text(e.name) &&
    (bestiary ? isMonsterId(e.monsterId) && getMonster(e.monsterId)!.name === e.name : e.monsterId === undefined) &&
    e.stats &&
    COMBAT_STAT_IDS.every(
      (k) =>
        typeof e.stats[k] === 'number' &&
        Number.isFinite(e.stats[k]) &&
        e.stats[k] >= 0 &&
        e.stats[k] <= 1e9,
    ) &&
    e.stats.health > 0 &&
    e.stats.spirit > 0 &&
    Array.isArray(e.activeSkillIds) &&
    e.activeSkillIds.length <= 6 &&
    e.activeSkillIds.every((id) => getSkillConfig(id)?.track === 'active');
  if (
    !c ||
    !c.stamina ||
    !c.stamina.dailyMaxByRealm ||
    Object.keys(c.stamina.dailyMaxByRealm).join('/') !== REALMS.map((r) => r.id).join('/') ||
    !REALMS.every(
      (r, i) =>
        int(c.stamina.dailyMaxByRealm[r.id], 1) &&
        (i === 0 || c.stamina.dailyMaxByRealm[r.id] >= c.stamina.dailyMaxByRealm[REALMS[i - 1].id]),
    ) ||
    !int(c.stamina.reserveDays, 1) ||
    c.stamina.carryNumerator !== 7 ||
    c.stamina.carryDenominator !== 10
  )
    fail('stamina');
  if (
    c.explorationMax !== 30 ||
    c.dailyRunLimit !== 50 ||
    c.exploreCost !== 1 ||
    c.ambushChance !== 0.12 ||
    !int(c.randomStride, 16) ||
    c.randomStride > 256 ||
    typeof c.injuryYears !== 'number' ||
    c.injuryYears <= 0 ||
    !Array.isArray(c.sweepPresets) ||
    !c.sweepPresets.every((n) => int(n, 1) && n <= c.dailyRunLimit) ||
    c.milestones?.join('/') !== '10/20/30'
  )
    fail('rules');
  const ex = c.expedition, bp = (n: unknown, max = 10000) => int(n) && (n as number) <= max;
  const pathIds = Object.keys(ex?.pathWeights ?? {});
  if (
    !ex || ex.encounterLimitPerStage !== 2 || ex.rewardScale?.numerator !== 47 || ex.rewardScale?.denominator !== 27 ||
    !Array.isArray(ex.pathGroups) || ex.pathGroups.length !== 3 ||
    !ex.pathGroups.every(g => Array.isArray(g) && g.length === 3) ||
    new Set(ex.pathGroups.flat()).size !== 9 ||
    !ex.pathGroups.flat().every(id => Object.hasOwn(ex.paths ?? {}, id)) ||
    pathIds.join('/') !== 'herbSlope/stoneCreek/beastDen/lostCache/mistMarsh/sealedShrine/perilous/beastKing/swordArray' ||
    !pathIds.every((id) => int(ex.pathWeights[id as keyof typeof ex.pathWeights], 1)) ||
    Object.keys(ex.paths ?? {}).join('/') !== 'herbSlope/stoneCreek/beastDen/lostCache/mistMarsh/sealedShrine/perilous/beastKing/swordArray' ||
    !Object.values(ex.paths).every(
      (r: ExpeditionPathRule) =>
        r.battleBp === 10000 &&
        (r.jackpotBp === undefined || (bp(r.jackpotBp) && int(r.jackpotRolls, 1) && r.jackpotRolls! <= 3)) &&
        bp(r.enemyScaleBp, 30000) && r.enemyScaleBp > 0 &&
        int(r.rolls, 1) && r.rolls <= 3 &&
        bp(r.stoneBp, 30000) &&
        bp(r.gearBp, 30000) &&
        r.itemBp && typeof r.itemBp === 'object' &&
        Object.values(r.itemBp).every((n) => bp(n, 30000)),
    ) ||
    !bp(ex.encounterChanceBp) || !bp(ex.healthWarningBp) || ex.healthWarningBp < 1 ||
    !bp(ex.restRecoverBp) || ex.restRecoverBp < 1 ||
    !int(ex.eliteRolls, 1) || ex.eliteRolls > 5
  )
    fail('expedition');
  if (
    !Array.isArray(c.rooms) ||
    c.rooms.map((r) => r.id).join('/') !== MUD_ROOM_IDS.join('/') ||
    !MUD_ROOM_IDS.includes(c.initialRoomId)
  )
    fail('rooms');
  const opposites = { north: 'south', south: 'north', east: 'west', west: 'east' } as const;
  for (const r of c.rooms) {
    if (
      !text(r.name) ||
      !text(r.text) ||
      !int(r.col) ||
      r.col > 2 ||
      !int(r.row) ||
      r.row > 2 ||
      !r.links ||
      !Array.isArray(r.npcs) ||
      !r.npcs.every(
        (n) =>
          text(n.name) &&
          text(n.text) &&
          ['appease', 'shop', 'inventory', 'sect', 'preview'].includes(n.action),
      )
    )
      fail('room');
    for (const [direction, id] of Object.entries(r.links)) {
      const reverse = opposites[direction as keyof typeof opposites];
      const target = c.rooms.find((x) => x.id === id);
      if (!reverse || !target || target.links[reverse] !== r.id) fail('room links');
      const deltas = {
        north: [0, -1],
        south: [0, 1],
        west: [-1, 0],
        east: [1, 0],
      } as const;
      const delta = deltas[direction as keyof typeof deltas];
      if (target.col - r.col !== delta[0] || target.row - r.row !== delta[1])
        fail('room adjacency');
    }
  }
  // 不能只验证已声明的边：删除一对双向边后，两端仍自洽但会留下孤岛。
  const visited = new Set<MudRoomId>(),
    pending: MudRoomId[] = [c.initialRoomId];
  while (pending.length) {
    const id = pending.pop()!;
    if (visited.has(id)) continue;
    visited.add(id);
    const room = c.rooms.find((r) => r.id === id)!;
    for (const target of Object.values(room.links))
      if (target && !visited.has(target)) pending.push(target);
  }
  if (visited.size !== MUD_ROOM_IDS.length) fail('room reachability');
  const center = c.rooms.find((r) => r.id === c.initialRoomId)!;
  const directions = Object.keys(opposites) as (keyof typeof opposites)[];
  if (
    center.col !== 1 ||
    center.row !== 1 ||
    Object.keys(center.links).length !== directions.length ||
    directions.some((d) => !center.links[d])
  )
    fail('room cross center');
  // 四个外围只能各有一条回到中心的反向出口；方向/坐标由上方相邻性检查兜底。
  for (const direction of directions) {
    const outer = c.rooms.find((r) => r.id === center.links[direction])!;
    if (
      Object.keys(outer.links).length !== 1 ||
      outer.links[opposites[direction]] !== center.id
    )
      fail('room cross perimeter');
  }
  const scroll = c.scroll;
  if (
    !scroll ||
    scroll.width !== 6016 ||
    scroll.height !== 1152 ||
    scroll.segmentWidth !== 2048 ||
    scroll.overlap !== 64 ||
    !Array.isArray(scroll.segments) ||
    scroll.segments.join('/') !==
      [1, 2, 3].map((i) => `/assets/ui/map_scroll_${i}.webp`).join('/') ||
    scroll.fog !== '/assets/ui/map_fog_cloud.png'
  )
    fail('scroll geometry');
  if (
    new Set(c.rooms.map((r) => `${r.col}/${r.row}`)).size !== c.rooms.length ||
    !Array.isArray(c.nodes) ||
    new Set(c.nodes.map((n) => n.id)).size !== c.nodes.length ||
    !c.nodes.every(
      (n) =>
        text(n.name) &&
        ['city', 'sect', 'secret', 'trial', 'leisure'].includes(n.kind) &&
        Number.isFinite(n.x) &&
        n.x > 0 &&
        n.x < scroll.width &&
        Number.isFinite(n.y) &&
        n.y > 0 &&
        n.y < scroll.height,
    )
  )
    fail('nodes');
  if (
    c.nodes
      .filter((n) => n.kind === 'city')
      .map((n) => n.id)
      .join('/') !== MAP_START_NODE_ID ||
    c.nodes
      .filter((n) => n.kind === 'sect')
      .map((n) => n.id)
      .join('/') !== SECT_IDS.join('/') ||
    c.nodes
      .filter((n) => n.kind === 'secret')
      .map((n) => n.id)
      .join('/') !== SECRET_REALM_IDS.join('/') ||
    c.nodes
      .filter((n) => n.kind === 'trial')
      .map((n) => n.id)
      .join('/') !== 'wending/lunjian/xuanlu' ||
    c.nodes
      .filter((n) => n.kind === 'leisure')
      .map((n) => n.id)
      .join('/') !== 'lingxi'
  )
    fail('node set');
  if (
    !Array.isArray(c.realms) ||
    c.realms.map((r) => r.id).join('/') !== SECRET_REALM_IDS.join('/')
  )
    fail('realms');
  const startingX = c.nodes.find((n) => n.id === MAP_START_NODE_ID)!.x;
  let previousX = startingX;
  let previousRank = -1;
  let previousPeriod = -1;
  for (const [i, r] of c.realms.entries()) {
    const rank = REALMS.findIndex(({ id }) => id === r.requiredRealm);
    const period = r.requiredPeriod;
    const node = c.nodes.find((n) => n.id === r.id)!;
    const previous = c.realms[i - 1];
    if (
      r.order !== i + 1 ||
      !int(period) ||
      !REALMS[rank]?.periodNames[period] ||
      rank < previousRank ||
      (rank === previousRank && period <= previousPeriod) ||
      node.name !== r.name ||
      node.x <= previousX ||
      !text(r.name) ||
      !text(r.text) ||
      !r.enemies.length ||
      !r.enemies.every((e) => enemy(e)) ||
      new Set(r.enemies.map(e => e.id)).size !== r.enemies.length ||
      (r.bossPool !== undefined && (!r.bossPool.length || !r.bossPool.every(e => enemy(e)))) ||
      !enemy(r.boss) ||
      !enemy(r.enforcer, false) ||
      !reward(r.bossReward) ||
      !int(r.ambushBonus.reputation) ||
      !int(r.ambushBonus.spiritStones)
    )
      fail('realm/enemy');
    previousX = node.x;
    previousRank = rank;
    previousPeriod = period;
    if (
      previous &&
      (r.boss.stats.health <= previous.boss.stats.health ||
        r.bossReward.spiritStones <= previous.bossReward.spiritStones)
    )
      fail('realm progression');
    const d = r.drops;
    if (
      !d ||
      !int(d.spiritStoneMin, 1) ||
      !int(d.spiritStoneMax, d.spiritStoneMin) ||
      (previous && d.spiritStoneMin <= previous.drops.spiritStoneMin) ||
      !Array.isArray(d.items) ||
      !d.items.length ||
      new Set(d.items.map((x) => x.itemId)).size !== d.items.length ||
      !d.items.every(
        (x) =>
          getItemConfig(x.itemId) && int(x.min, 1) && int(x.max, x.min) && int(x.chanceBp, 1) && x.chanceBp <= 10000,
      ) ||
      !d.equipment ||
      !int(d.equipment.chanceBp) ||
      d.equipment.chanceBp > 10000 ||
      !Array.isArray(d.equipment.itemIds) ||
      !d.equipment.itemIds.length ||
      !d.equipment.itemIds.every((id) => getItemConfig(id)?.category === 'equipment')
    )
      fail('drops');
    const cost = (ch: SecretEncounterChoice) =>
      ch.cost === undefined ||
      (Object.keys(ch.cost).length > 0 &&
        Object.keys(ch.cost).every((k) => k === 'healthBp' || k === 'spiritStones') &&
        (ch.cost.healthBp === undefined || (int(ch.cost.healthBp, 1) && ch.cost.healthBp <= 5000)) &&
        (ch.cost.spiritStones === undefined || int(ch.cost.spiritStones, 1)));
    const encounterOk = (e: SecretEncounterConfig, chainNode: boolean) =>
      text(e.id) &&
      text(e.title) &&
      text(e.text) &&
      e.choices?.length === 2 &&
      e.choices.every((ch) => text(ch.label) && text(ch.text) && reward(ch.reward) && cost(ch)) &&
      // 链节点恰有一项接续；普通奇遇不得接续。
      e.choices.filter((ch) => ch.advance !== undefined).length === (chainNode ? 1 : 0) &&
      e.choices.every((ch) => ch.advance === undefined || ch.advance === true);
    const chain = r.chain;
    const encounterIds = [...r.encounters.map((e) => e.id), ...(chain?.nodes ?? []).map((e) => e.id)];
    if (
      !Array.isArray(r.encounters) ||
      r.encounters.length < 4 ||
      !r.encounters.every((e) => encounterOk(e, false)) ||
      !chain ||
      !text(chain.id) ||
      !text(chain.title) ||
      !reward(chain.reward) ||
      !Array.isArray(chain.nodes) ||
      chain.nodes.length !== 3 ||
      !chain.nodes.every((e) => encounterOk(e, true)) ||
      new Set(encounterIds).size !== encounterIds.length
    )
      fail('encounters');
    if (
      !Array.isArray(r.chests) ||
      r.chests.map((x) => x.milestone).join('/') !== c.milestones.join('/') ||
      !r.chests.every((x) => reward(x.reward))
    )
      fail('chests');
    const grade = getRealmGradeById(r.requiredRealm)!.grade;
    const equipmentIds = [
      ...d.equipment.itemIds, ...d.items.map(item => item.itemId),
      ...[r.bossReward, chain.reward, ...r.chests.map(chest => chest.reward),
        ...[...r.encounters, ...chain.nodes].flatMap(encounter => encounter.choices.map(choice => choice.reward))]
        .flatMap(reward => reward.items.map(item => item.itemId)),
    ];
    if (equipmentIds.some(id => {
      const item = getItemConfig(id)!;
      return item.category === 'equipment' && (item.realmGrade === null || item.realmGrade > grade);
    })) fail('equipment exceeds realm grade');

  }
  if (
    !Array.isArray(c.cityShop) ||
    new Set(c.cityShop.map((x) => x.itemId)).size !== c.cityShop.length ||
    !c.cityShop.every(
      (x) =>
        (getItemConfig(x.itemId) || getGongfaSource(x.itemId)?.pointer.startsWith('/cityShop/')) &&
        int(x.price, 1) &&
        x.price >= (getItemConfig(x.itemId)?.sellPrice ?? 0),
    )
  )
    fail('city shop');
  if (
    !Array.isArray(c.wanderers) ||
    !c.wanderers.length ||
    new Set(c.wanderers.map((w) => w.id)).size !== c.wanderers.length ||
    !c.wanderers.every(
      (w) =>
        text(w.id) &&
        text(w.name) &&
        text(w.text) &&
        MUD_ROOM_IDS.includes(w.roomId) &&
        reward(w.reward) &&
        (getItemConfig(w.trade.itemId) || getGongfaSource(w.trade.itemId)?.pointer.startsWith('/wanderers/')) &&
        int(w.trade.price, 1) &&
        w.trade.price >= (getItemConfig(w.trade.itemId)?.sellPrice ?? 0),
    )
  )
    fail('wanderers');
  return deepFreeze(c);
}
export const MAP_CONFIG = validateMapFile(expandMapBestiary(validateMapFile({
  ...file,
  cityShop: [] as typeof file.cityShop, // 百宝商盟已撤销，旧购买请求不再匹配货架。
})));
export const SECRET_REALMS = MAP_CONFIG.realms;
export const MAX_MAP_ACTION_NONCE = Math.floor(
  (0xffffffff - (MAP_CONFIG.randomStride - 1)) / MAP_CONFIG.randomStride,
);
/** 秘境奇遇（含奇遇链节点）；chainIndex 为链节序号，普通奇遇缺省。 */
export function getSecretEncounter(realmId: string, encounterId: string):
  { encounter: SecretEncounterConfig; chainIndex?: number } | undefined {
  const cfg = getSecretRealmConfig(realmId);
  if (!cfg) return undefined;
  const plain = cfg.encounters.find((e) => e.id === encounterId);
  if (plain) return { encounter: plain };
  const chainIndex = cfg.chain.nodes.findIndex((e) => e.id === encounterId);
  return chainIndex < 0 ? undefined : { encounter: cfg.chain.nodes[chainIndex], chainIndex };
}
export function getSecretRealmConfig(id: string) {
  return SECRET_REALMS.find((r) => r.id === id);
}
export function getMudRoomConfig(id: string) {
  return MAP_CONFIG.rooms.find((r) => r.id === id);
}

export function getMapNodeConfig(id: string) {
  return MAP_CONFIG.nodes.find((node) => node.id === id);
}
