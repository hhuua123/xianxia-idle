import { SECT_PROGRESSION } from './sectProgressionConfig';
import { isItemForSale } from './shopAvailability';
import { getRealmGradeById, type DisplayRealmId } from './realmGrade';
import file from '../config/sects.json';
import {
  SECT_IDS,
  LEGACY_SECT_DUTY_IDS,
  type SectId,
  type RealmId,
  type ResourceId,
  type SectDutyId,
} from '../types/player';
import { REALMS } from './config';
import { getItemConfig } from './itemConfig';
import { GONGFA } from './gongfaConfig';
import {
  deepFreeze,
  expectRecord,
  expectArray,
  expectString,
  makeFail,
} from './configValidate';
export interface SectRankConfig {
  id: number;
  name: string;
  realmId: RealmId;
  periodIndex: number;
  contributionRequired: number;
  dailySalary: number;
}
export interface SectShopEntry {
  itemId: string;
  spiritStonePrice: number;
  contributionPrice: number;
  minRank: number;
  currency?: 'spiritStone' | 'contribution';
  membersOnly?: boolean;
}
export interface SectBountyConfig {
  id: string;
  name: string;
  description: string;
  cost: Partial<Record<ResourceId, number>>;
  spiritStoneReward: number;
  bonusStoneMax: number;
  contributionReward: number;
  reputationReward: number;
}
export const SECT_SIGNATURE_ROLES = ['origin', 'attack', 'defense', 'secret'] as const;
export type SectSignatureRole = (typeof SECT_SIGNATURE_ROLES)[number];
interface SectSignatureSkill {
  skillId: string;
  name: string;
  summary: string;
}
export const SECT_BUILDING_IDS = [
  'hall',
  'enforce',
  'library',
  'market',
  'practice',
  'alchemy',
  'forge',
  'forbidden',
] as const;
export type SectBuildingId = (typeof SECT_BUILDING_IDS)[number];
export interface SectBuilding {
  id: SectBuildingId;
  name: string;
  summary: string;
  intro: string;
  icon: string;
}
export interface SectNpc {
  id: string;
  name: string;
  role: string;
  avatar: string;
  dialogue: string;
}
interface SectFigure {
  name: string;
  role: string;
  realm: string;
  realmId: DisplayRealmId;
  bio: string;
  avatar: string;
}
export interface SectConfig {
  id: SectId;
  name: string;
  description: string;
  style: string;
  motto: string;
  intro: string;
  signatureSkills: Readonly<Record<SectSignatureRole, SectSignatureSkill>>;
  starterGiftDetail: { name: string; attributes: string; origin: string };
  keyFigures: readonly SectFigure[];
  buildingNpcs: Readonly<Record<SectBuildingId, readonly SectNpc[]>>;
  badge: string;
  giftItemId: string;
  exclusiveManualId: string;
  starterStats: Readonly<Record<string, number>>;
  bountyIds: readonly string[];
  library: readonly SectShopEntry[];
  shop: readonly SectShopEntry[];
}
export function validateSectsFile(raw: unknown) {
  const fail = makeFail('sects.json'),
    root = expectRecord(raw, 'root', fail);
  const int = (v: unknown, name: string, min = 0): number => {
    if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < min) fail(`${name}非法`);
    return v as number;
  };
  const realm = (v: unknown): RealmId => {
    if (!REALMS.some((r) => r.id === v)) fail('境界不存在');
    return v as RealmId;
  };
  const dailySeconds = int(root.dailySeconds, 'dailySeconds', 1),
    dayUtcOffsetSeconds = int(root.dayUtcOffsetSeconds, 'offset');
  if (dailySeconds !== 86400 || dayUtcOffsetSeconds >= dailySeconds) fail('日历配置非法');
  const avatar = (value: unknown) => {
    const path = expectString(value, 'NPC头像', fail);
    if (
      !/^\/assets\/npc\/npc_(?:elder_(?:f[1-4]|m[1-8])|mid_[fm][1-8]|youth_[fm](?:[1-9]|1[0-6])|spirit_[1-4])\.webp$/.test(
        path,
      )
    )
      fail('NPC头像路径不合法');
    return path;
  };
  const buildings: SectBuilding[] = expectArray(root.buildings, 'buildings', fail).map(
    (value, index) => {
      const b = expectRecord(value, 'building', fail);
      const id = SECT_BUILDING_IDS[index];
      if (!id || b.id !== id || b.icon !== `/assets/sect_buildings/b_${id}.png`)
        fail('建筑序号或图标不符');
      return {
        id,
        icon: b.icon as string,
        name: expectString(b.name, 'building name', fail),
        summary: expectString(b.summary, 'building summary', fail),
        intro: expectString(b.intro, 'building intro', fail),
      };
    },
  );
  if (buildings.length !== SECT_BUILDING_IDS.length) fail('需要八栋建筑');
  const dutyRaw = expectRecord(root.duties, 'duties', fail);
  const offlineCapSeconds = int(dutyRaw.offlineCapSeconds, 'offlineCapSeconds', 1);
  if (offlineCapSeconds !== 28800) fail('差事离线封顶须为 8 小时');
  const logLimit = int(dutyRaw.logLimit, 'logLimit', 1);
  const entries = expectArray(dutyRaw.entries, 'duty entries', fail).map((value, index) => {
    const row = expectRecord(value, 'duty', fail);
    const id: SectDutyId = LEGACY_SECT_DUTY_IDS[index];
    if (!id || row.id !== id) fail('差事序号不符');
    const roundSeconds = int(row.roundSeconds, 'roundSeconds', 1);
    const contribution = int(row.contribution, 'contribution', 1);
    if (
      roundSeconds > offlineCapSeconds ||
      !Number.isSafeInteger(contribution * Math.ceil(offlineCapSeconds / roundSeconds))
    )
      fail('差事奖励越界');
    return {
      id,
      roundSeconds,
      contribution,
      name: expectString(row.name, 'duty name', fail),
      description: expectString(row.description, 'duty description', fail),
    };
  });
  if (entries.length !== LEGACY_SECT_DUTY_IDS.length) fail('差事配置缺失');
  const duties = { offlineCapSeconds, logLimit, entries };
  const weightsRaw = expectRecord(root.statWeights, 'statWeights', fail),
    namesRaw = expectRecord(root.statNames, 'statNames', fail);
  const statWeights: Record<string, number> = {},
    statNames: Record<string, string> = {};
  for (const key of Object.keys(weightsRaw)) {
    statWeights[key] = int(weightsRaw[key], key, 1);
    statNames[key] = expectString(namesRaw[key], key, fail);
  }
  const ranks: SectRankConfig[] = expectArray(root.ranks, 'ranks', fail).map((v, index) => {
    const r = expectRecord(v, 'rank', fail),
      id = int(r.id, 'rank id');
    if (id !== index) fail('职务须连续');
    const realmId = realm(r.realmId),
      periodIndex = int(r.periodIndex, 'periodIndex');
    if (periodIndex >= REALMS.find((r) => r.id === realmId)!.periodNames.length)
      fail('阶段越界');
    return {
      id,
      name: expectString(r.name, 'rank name', fail),
      realmId,
      periodIndex,
      contributionRequired: int(r.contributionRequired, 'contributionRequired'),
      dailySalary: int(r.dailySalary, 'dailySalary', 1),
    };
  });
  if (ranks.length !== 5) fail('必须五阶职务');
  const bounties: SectBountyConfig[] = expectArray(root.bounties, 'bounties', fail).map(
    (v) => {
      const b = expectRecord(v, 'bounty', fail),
        c = expectRecord(b.cost, 'cost', fail),
        cost: Partial<Record<ResourceId, number>> = {};
      for (const key of Object.keys(c)) {
        if (!['food', 'wood', 'iron', 'herb', 'rawOre', 'spiritStone'].includes(key))
          fail('未知悬赏消耗');
        cost[key as ResourceId] = int(c[key], key, 1);
      }
      return {
        id: expectString(b.id, 'bounty id', fail),
        name: expectString(b.name, 'bounty name', fail),
        description: expectString(b.description, 'description', fail),
        cost,
        spiritStoneReward: int(b.spiritStoneReward, 'reward', 1),
        bonusStoneMax: int(b.bonusStoneMax, 'bonus'),
        contributionReward: int(b.contributionReward, 'contribution', 1),
        reputationReward: int(b.reputationReward, 'reputation', 1),
      };
    },
  );
  if (new Set(bounties.map((b) => b.id)).size !== bounties.length) fail('悬赏ID重复');
  const parseGoods = (v: unknown): SectShopEntry[] =>
    expectArray(v, 'goods', fail).map((raw) => {
      const g = expectRecord(raw, 'goods', fail),
        itemId = expectString(g.itemId, 'itemId', fail),
        minRank = int(g.minRank, 'minRank');
      if (!getItemConfig(itemId) || minRank >= ranks.length) fail('商店物品或职务不存在');
      const spiritStonePrice = int(g.spiritStonePrice, 'price', 1),
        contributionPrice = int(g.contributionPrice, 'contributionPrice', 1);
      if (spiritStonePrice < getItemConfig(itemId)!.sellPrice) fail('买入价不得低于售价');
      return { itemId, spiritStonePrice, contributionPrice, minRank };
    });
  const starterPowerScore = int(root.starterPowerScore, 'powerScore', 1);
  const sects: SectConfig[] = expectArray(root.sects, 'sects', fail).map((v) => {
    const s = expectRecord(v, 'sect', fail),
      id = s.id as SectId;
    if (!SECT_IDS.includes(id)) fail('未知宗门');
    const giftItemId = expectString(s.giftItemId, 'giftItemId', fail),
      exclusiveManualId = expectString(s.exclusiveManualId, 'manual', fail);
    if (
      getItemConfig(giftItemId)?.quality !== 'common' ||
      getItemConfig(exclusiveManualId)?.exclusiveSectId !== id
    )
      fail('入门礼/专属功法不符');
    const statRaw = expectRecord(s.starterStats, 'stats', fail),
      starterStats: Record<string, number> = {};
    let power = 0;
    for (const key of Object.keys(statRaw)) {
      if (!statWeights[key]) fail('未知功法属性');
      starterStats[key] = int(statRaw[key], key);
      power += starterStats[key] * statWeights[key];
    }
    if (power !== starterPowerScore) fail('六派入门功法战力必须等值');
    const bountyIds = expectArray(s.bountyIds, 'bountyIds', fail).map((id) =>
      expectString(id, 'bountyId', fail),
    );
    if (
      new Set(bountyIds).size !== bountyIds.length ||
      bountyIds.some((id) => !bounties.some((b) => b.id === id))
    )
      fail('悬赏池非法');
    const library = parseGoods(s.library),
      shop = parseGoods(s.shop);
    if (
      new Set([...library, ...shop].map((g) => g.itemId)).size !==
      library.length + shop.length
    )
      fail('商品重复');
    const signatures = expectRecord(s.signatureSkills, 'signatureSkills', fail);
    const signatureSkills = Object.fromEntries(
      SECT_SIGNATURE_ROLES.map((role) => {
        const skill = expectRecord(signatures[role], role, fail);
        return [
          role,
          {
            skillId: expectString(skill.skillId, 'skillId', fail),
            name: expectString(skill.name, 'skill name', fail),
            summary: expectString(skill.summary, 'skill summary', fail),
          },
        ];
      }),
    ) as Record<SectSignatureRole, SectSignatureSkill>;
    if (signatureSkills.origin.skillId !== exclusiveManualId)
      fail('详录心法与入门心法不符');
    const gift = expectRecord(s.starterGiftDetail, 'starterGiftDetail', fail);
    const giftName = expectString(gift.name, 'gift name', fail);
    if (giftName !== getItemConfig(giftItemId)?.name) fail('详录入门礼与物品名不符');
    const keyFigures = expectArray(s.keyFigures, 'keyFigures', fail).map((entry) => {
      const person = expectRecord(entry, 'figure', fail);
      const realmId = expectString(person.realmId, 'figure realmId', fail);
      if (!getRealmGradeById(realmId)) fail(`未知人物境界：${realmId}`);
      return {
        name: expectString(person.name, 'figure name', fail),
        role: expectString(person.role, 'figure role', fail),
        realm: expectString(person.realm, 'figure realm', fail),
        realmId: realmId as DisplayRealmId,
        bio: expectString(person.bio, 'figure bio', fail),
        avatar: avatar(person.avatar),
      };
    });
    if (
      keyFigures.length < 3 ||
      new Set(keyFigures.map((person) => person.name)).size !== keyFigures.length ||
      !keyFigures.some((person) => ['掌门', '盟主'].includes(person.role)) ||
      !['执法长老', '传功长老'].every((role) =>
        keyFigures.some((person) => person.role === role),
      )
    )
      fail('详录核心人物不全或重复');
    const npcRaw = expectRecord(s.buildingNpcs, 'buildingNpcs', fail);
    const npcIds = new Set<string>();
    const buildingNpcs = Object.fromEntries(
      SECT_BUILDING_IDS.map((building) => {
        const roles = expectArray(npcRaw[building], 'building NPCs', fail).map((value) => {
          const person = expectRecord(value, 'NPC', fail);
          const npcId = expectString(person.id, 'NPC id', fail);
          if (npcIds.has(npcId)) fail('NPC 重复');
          npcIds.add(npcId);
          const portrait = avatar(person.avatar);
          if ((building === 'forbidden') !== portrait.includes('/npc_spirit_'))
            fail('石灵头像与建筑不符');
          return {
            id: npcId,
            name: expectString(person.name, 'NPC name', fail),
            role: expectString(person.role, 'NPC role', fail),
            avatar: portrait,
            dialogue: expectString(person.dialogue, 'NPC dialogue', fail),
          };
        });
        if (
          building === 'hall'
            ? roles.length !== 2 || roles[0].id !== 'master' || roles[1].id !== 'steward'
            : roles.length !== 1
        )
          fail('建筑 NPC 人数或大殿职务错误');
        return [building, roles];
      }),
    ) as Record<SectBuildingId, SectNpc[]>;
    return {
      id,
      motto: expectString(s.motto, 'motto', fail),
      intro: expectString(s.intro, 'intro', fail),
      signatureSkills,
      starterGiftDetail: {
        name: giftName,
        attributes: expectString(gift.attributes, 'gift attributes', fail),
        origin: expectString(gift.origin, 'gift origin', fail),
      },
      keyFigures,
      buildingNpcs,
      name: expectString(s.name, 'name', fail),
      description: expectString(s.description, 'description', fail),
      style: expectString(s.style, 'style', fail),
      badge: expectString(s.badge, 'badge', fail),
      giftItemId,
      exclusiveManualId,
      starterStats,
      bountyIds,
      library,
      shop,
    };
  });
  if (sects.map((s) => s.id).join('/') !== SECT_IDS.join('/')) fail('六派集合或顺序不符');
  const hostilePriceNumerator = int(root.hostilePriceNumerator, 'hostilePriceNumerator', 1),
    hostilePriceDenominator = int(
      root.hostilePriceDenominator,
      'hostilePriceDenominator',
      1,
    );
  if (hostilePriceNumerator * 10 !== hostilePriceDenominator * 18)
    fail('仇恨价格必须为基础价1.8倍');
  const preachMinRank = int(root.preachMinRank, 'preachMinRank');
  if (preachMinRank !== 1) fail('讲道须内门解锁');
  const debugRaw = expectRecord(root.debug, 'debug', fail);
  const buildingPreviews = (
    Array.isArray(root.buildingPreviews)
      ? root.buildingPreviews
      : fail('buildingPreviews 必须为数组')
  ).map((v) => {
    const b = expectRecord(v, 'buildingPreview', fail),
      rank = int(b.rank, 'building rank');
    if (rank >= ranks.length) fail('建筑职务越界');
    return {
      name: expectString(b.name, 'building name', fail),
      realmId: realm(b.realmId),
      rank,
      description: expectString(b.description, 'building description', fail),
    };
  });
  return deepFreeze({
    buildings,
    duties,
    buildingPreviews,
    dailySeconds,
    dayUtcOffsetSeconds,
    statWeights,
    statNames,
    starterPowerScore,
    ranks,
    bounties,
    sects,
    hostilePriceNumerator,
    hostilePriceDenominator,
    appeasementSpiritStones: int(
      root.appeasementSpiritStones,
      'appeasementSpiritStones',
      1,
    ),
    intimidationRealm: realm(root.intimidationRealm),
    preachCultivationPoints: int(
      root.preachCultivationPoints,
      'preachCultivationPoints',
      1,
    ),
    preachMinRank,
    debug: { spiritStones: int(debugRaw.spiritStones, 'debug spiritStones', 1) },
  });
}
export const LEGACY_SECT_CONFIG = validateSectsFile(file);
export const SECT_CONFIG = deepFreeze({
  ...LEGACY_SECT_CONFIG,
  sects: LEGACY_SECT_CONFIG.sects.map((sect): SectConfig => {
    const roster = GONGFA.filter((skill) => skill.sectId === sect.id);
    const signature = (category: 'origin' | 'attack' | 'defense', tier: 'white' | 'green' | 'blue') => {
      const skill = roster.find((candidate) => candidate.category === category && candidate.manualTier === tier)!;
      return { skillId: skill.id, name: skill.name, summary: skill.coreEffectConcept };
    };
    return {
      ...sect,
      exclusiveManualId: signature('origin', 'green').skillId,
      signatureSkills: {
        origin: signature('origin', 'green'),
        attack: signature('attack', 'white'),
        defense: signature('defense', 'white'),
        secret: signature('attack', 'blue'),
      },
      library: [
        ...sect.library.filter((g) => isItemForSale(g.itemId)),
        ...roster.filter((skill) => skill.acquisition.route === 'own_sect_library').map((skill) => ({
          itemId: skill.manualItemId, spiritStonePrice: 0,
          contributionPrice: skill.acquisition.priceContribution, minRank: 0,
        })),
      ],
      shop: SECT_PROGRESSION.market,
    };
  }),
});
export const SECTS = SECT_CONFIG.sects;
export const SECT_RANKS = SECT_CONFIG.ranks;
export function getSectConfig(id: string): SectConfig | undefined {
  return SECTS.find((s) => s.id === id);
}
