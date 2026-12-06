/**
 * 宗门普通弟子名册（设计稿：docs/sect-npc-roster-design-draft.md v0.3）。
 *
 * - 全服共用一份：身份只由「全服种子 + 宗门 + 序号 + 名册版本」决定，
 *   客户端与服务端算出的每一个弟子完全一致；零 DOM / 零 Node、无 Math.random。
 * - 名册种子只决定"谁是谁"（姓名、设定、境界），公开无妨；大比胜负等高价值
 *   随机结果仍由服务端权威种子决定，与本模块无关。
 * - 境界固定、不随时间成长；宗门分强 / 中 / 弱三档，人数在档位区间内随机。
 * - 名字池与模板只增不改；必须改名时用 overrides 按 npcId 单独替换。
 */
import namesFile from '../config/npcNames.json';
import rosterFile from '../config/npcRoster.json';
import { SECT_IDS, type RealmId, type SectId } from '../types/player';
import { keyedUniform, isValidRngKeyPart } from './prng';
import { SECTS } from './sectConfig';
import {
  deepFreeze,
  expectArray,
  expectNonNegativeInt,
  expectPositiveInt,
  expectRecord,
  expectString,
  makeFail,
  type Fail,
} from './configValidate';

export const NPC_ROSTER_REALMS = ['yuanying', 'jindan', 'foundation', 'qi'] as const;
export type RosterRealmId = (typeof NPC_ROSTER_REALMS)[number] & RealmId;
export const SECT_STRENGTH_TIERS = ['strong', 'middle', 'weak'] as const;
export type SectStrengthTier = (typeof SECT_STRENGTH_TIERS)[number];
export type RosterGender = 'male' | 'female';
export type RosterAgeBand = 'youth' | 'mid' | 'elder';
const AGE_BANDS: readonly RosterAgeBand[] = ['youth', 'mid', 'elder'];

type Range = readonly [number, number];
interface Weighted<T> {
  readonly value: T;
  readonly weight: number;
}
export interface RosterTierConfig {
  readonly name: string;
  readonly total: Range;
  readonly yuanying: Range;
  readonly jindan: Range;
  readonly foundation: Range;
  readonly heritageBp: number;
  readonly fortune: number;
}
export interface RosterStyle {
  readonly id: string;
  readonly name: string;
  readonly text: string;
}
export interface RosterSectConfig {
  readonly tier: SectStrengthTier;
  readonly femaleBp: number;
  readonly styles: readonly RosterStyle[];
}
export interface RosterOrigin {
  readonly id: string;
  readonly text: string;
}
export interface NpcRosterConfig {
  readonly version: number;
  readonly worldSeed: readonly [number, number];
  readonly minimumPerTrack: { readonly qi: number; readonly foundation: number };
  readonly tiers: Readonly<Record<SectStrengthTier, RosterTierConfig>>;
  readonly sects: Readonly<Record<SectId, RosterSectConfig>>;
  readonly periodWeights: Readonly<Record<RosterRealmId, readonly number[]>>;
  readonly ageBands: Readonly<Record<RosterRealmId, readonly Weighted<RosterAgeBand>[]>>;
  readonly avatars: Readonly<Record<RosterAgeBand, Readonly<Record<RosterGender, number>>>>;
  readonly traitPairs: readonly (readonly [string, string])[];
  readonly origins: readonly RosterOrigin[];
  readonly overrides: Readonly<Record<string, { readonly name?: string }>>;
  readonly names: {
    readonly version: number;
    readonly surnames: readonly Weighted<string>[];
    readonly compoundSurnames: readonly string[];
    readonly compoundSurnameBp: number;
    readonly singleGivenBp: number;
    readonly sectCharBp: number;
    readonly given: Readonly<Record<RosterGender | 'neutral', readonly string[]>>;
    readonly sectChars: Readonly<Record<SectId, Readonly<Record<RosterGender, readonly string[]>>>>;
    readonly blockedNames: readonly string[];
    readonly blockedChars: readonly string[];
  };
}

export interface RosterNpc {
  /** `<sectId>:<序号>`，序号三位补零，永不复用、永不重排 */
  readonly id: string;
  readonly sectId: SectId;
  readonly ordinal: number;
  readonly name: string;
  readonly gender: RosterGender;
  readonly ageBand: RosterAgeBand;
  readonly realm: { readonly realmId: RosterRealmId; readonly periodIndex: number; readonly layer: number };
  readonly traits: readonly [string, string];
  readonly origin: RosterOrigin;
  readonly style: RosterStyle;
  readonly avatar: string;
  readonly bio: string;
}
export interface SectRosterSummary {
  readonly sectId: SectId;
  readonly tier: SectStrengthTier;
  readonly tierName: string;
  readonly total: number;
  readonly counts: Readonly<Record<RosterRealmId, number>>;
  readonly heritageBp: number;
  readonly fortune: number;
}

// ---------- 配置校验 ----------

const BP = 10000;
const chars = (value: unknown, where: string, fail: Fail) => {
  const list = [...expectString(value, where, fail)];
  if (new Set(list).size !== list.length) fail(`${where} 含重复字`);
  return list;
};
const range = (value: unknown, where: string, fail: Fail): Range => {
  const list = expectArray(value, where, fail);
  if (list.length !== 2) fail(`${where} 必须为 [下限, 上限]`);
  const lo = expectNonNegativeInt(list[0], `${where}[0]`, fail);
  const hi = expectNonNegativeInt(list[1], `${where}[1]`, fail);
  if (lo > hi) fail(`${where} 下限大于上限`);
  return [lo, hi];
};
const bp = (value: unknown, where: string, fail: Fail) => {
  const n = expectNonNegativeInt(value, where, fail);
  if (n > BP) fail(`${where} 不能超过 ${BP}`);
  return n;
};
const isRosterRealm = (id: string): id is RosterRealmId =>
  (NPC_ROSTER_REALMS as readonly string[]).includes(id);

export function validateNpcRosterFiles(rosterRaw: unknown, namesRaw: unknown): NpcRosterConfig {
  const fail = makeFail('npcRoster.json / npcNames.json');
  const r = expectRecord(rosterRaw, 'npcRoster', fail);
  const n = expectRecord(namesRaw, 'npcNames', fail);

  const seed = expectArray(r.worldSeed, 'worldSeed', fail);
  if (seed.length !== 2 || !seed.every(isValidRngKeyPart)) fail('worldSeed 必须为两个 uint32');
  const worldSeed = [seed[0], seed[1]] as [number, number];

  const minRaw = expectRecord(r.minimumPerTrack, 'minimumPerTrack', fail);
  const minimumPerTrack = {
    qi: expectPositiveInt(minRaw.qi, 'minimumPerTrack.qi', fail),
    foundation: expectPositiveInt(minRaw.foundation, 'minimumPerTrack.foundation', fail),
  };

  const tierRaw = expectRecord(r.tiers, 'tiers', fail);
  const tiers = Object.fromEntries(
    SECT_STRENGTH_TIERS.map((id) => {
      const t = expectRecord(tierRaw[id], `tiers.${id}`, fail);
      const tier: RosterTierConfig = {
        name: expectString(t.name, `tiers.${id}.name`, fail),
        total: range(t.total, `tiers.${id}.total`, fail),
        yuanying: range(t.yuanying, `tiers.${id}.yuanying`, fail),
        jindan: range(t.jindan, `tiers.${id}.jindan`, fail),
        foundation: range(t.foundation, `tiers.${id}.foundation`, fail),
        heritageBp: expectPositiveInt(t.heritageBp, `tiers.${id}.heritageBp`, fail),
        fortune: expectNonNegativeInt(t.fortune, `tiers.${id}.fortune`, fail),
      };
      // 最坏情况下（总数取下限、高层取上限）练气、筑基仍须满足大比底线。
      if (tier.foundation[0] < minimumPerTrack.foundation)
        fail(`tiers.${id}.foundation 下限低于大比底线`);
      const worstQi = tier.total[0] - tier.yuanying[1] - tier.jindan[1] - tier.foundation[0];
      if (worstQi < minimumPerTrack.qi) fail(`tiers.${id} 练气人数可能低于大比底线`);
      if (tier.total[1] > 1000) fail(`tiers.${id}.total 上限超过序号容量 1000`);
      return [id, tier];
    }),
  ) as Record<SectStrengthTier, RosterTierConfig>;

  const sectRaw = expectRecord(r.sects, 'sects', fail);
  const sects = {} as Record<SectId, RosterSectConfig>;
  for (const id of SECT_IDS) {
    sects[id] = (() => {
      const s = expectRecord(sectRaw[id], `sects.${id}`, fail);
      const tier = expectString(s.tier, `sects.${id}.tier`, fail);
      if (!(SECT_STRENGTH_TIERS as readonly string[]).includes(tier)) fail(`sects.${id}.tier 未知`);
      const styles = expectArray(s.styles, `sects.${id}.styles`, fail).map((raw, i) => {
        const st = expectRecord(raw, `sects.${id}.styles[${i}]`, fail);
        return {
          id: expectString(st.id, 'style.id', fail),
          name: expectString(st.name, 'style.name', fail),
          text: expectString(st.text, 'style.text', fail),
        };
      });
      return { tier: tier as SectStrengthTier, femaleBp: bp(s.femaleBp, `sects.${id}.femaleBp`, fail), styles };
    })();
  }

  const pwRaw = expectRecord(r.periodWeights, 'periodWeights', fail);
  const abRaw = expectRecord(r.ageBands, 'ageBands', fail);
  const periodWeights = {} as Record<RosterRealmId, number[]>;
  const ageBands = {} as Record<RosterRealmId, Weighted<RosterAgeBand>[]>;
  for (const realm of NPC_ROSTER_REALMS) {
    periodWeights[realm] = expectArray(pwRaw[realm], `periodWeights.${realm}`, fail).map((w, i) =>
      expectPositiveInt(w, `periodWeights.${realm}[${i}]`, fail),
    );
    ageBands[realm] = expectArray(abRaw[realm], `ageBands.${realm}`, fail).map((raw, i) => {
      const a = expectRecord(raw, `ageBands.${realm}[${i}]`, fail);
      const band = expectString(a.band, 'band', fail);
      if (!(AGE_BANDS as readonly string[]).includes(band)) fail(`ageBands.${realm} 未知年龄段 ${band}`);
      return { value: band as RosterAgeBand, weight: expectPositiveInt(a.weight, 'weight', fail) };
    });
  }
  if (periodWeights.yuanying.length !== 1) fail('川国元婴只设初期：periodWeights.yuanying 只能有一项');

  const avRaw = expectRecord(r.avatars, 'avatars', fail);
  const avatars = Object.fromEntries(
    AGE_BANDS.map((band) => {
      const a = expectRecord(avRaw[band], `avatars.${band}`, fail);
      return [band, {
        male: expectPositiveInt(a.male, `avatars.${band}.male`, fail),
        female: expectPositiveInt(a.female, `avatars.${band}.female`, fail),
      }];
    }),
  ) as Record<RosterAgeBand, Record<RosterGender, number>>;

  const traitPairs = expectArray(r.traitPairs, 'traitPairs', fail).map((raw, i) => {
    const p = expectArray(raw, `traitPairs[${i}]`, fail);
    if (p.length !== 2) fail(`traitPairs[${i}] 必须成对`);
    return [expectString(p[0], 'trait', fail), expectString(p[1], 'trait', fail)] as const;
  });
  if (traitPairs.length < 2) fail('traitPairs 至少两对');
  if (new Set(traitPairs.flat()).size !== traitPairs.length * 2) fail('traitPairs 含重复性格');
  const origins = expectArray(r.origins, 'origins', fail).map((raw, i) => {
    const o = expectRecord(raw, `origins[${i}]`, fail);
    return { id: expectString(o.id, 'origin.id', fail), text: expectString(o.text, 'origin.text', fail) };
  });

  const overrideRaw = expectRecord(r.overrides, 'overrides', fail);
  const overrides = Object.fromEntries(
    Object.entries(overrideRaw).map(([id, raw]) => {
      if (!/^[a-z]+:\d{3}$/.test(id)) fail(`overrides 键 ${id} 不是 npcId`);
      const o = expectRecord(raw, `overrides.${id}`, fail);
      return [id, o.name === undefined ? {} : { name: expectString(o.name, `overrides.${id}.name`, fail) }];
    }),
  );

  const surnames = expectArray(n.surnames, 'surnames', fail).map((raw, i) => {
    const s = expectRecord(raw, `surnames[${i}]`, fail);
    const name = expectString(s.name, `surnames[${i}].name`, fail);
    if ([...name].length !== 1) fail(`surnames[${i}] 必须为单字`);
    return { value: name, weight: expectPositiveInt(s.weight, `surnames[${i}].weight`, fail) };
  });
  if (new Set(surnames.map((s) => s.value)).size !== surnames.length) fail('surnames 含重复');
  const compoundSurnames = expectArray(n.compoundSurnames, 'compoundSurnames', fail).map((s, i) =>
    expectString(s, `compoundSurnames[${i}]`, fail),
  );
  const givenRaw = expectRecord(n.given, 'given', fail);
  const sectCharRaw = expectRecord(n.sectChars, 'sectChars', fail);
  const names = {
    version: expectPositiveInt(n.version, 'npcNames.version', fail),
    surnames,
    compoundSurnames,
    compoundSurnameBp: bp(n.compoundSurnameBp, 'compoundSurnameBp', fail),
    singleGivenBp: bp(n.singleGivenBp, 'singleGivenBp', fail),
    sectCharBp: bp(n.sectCharBp, 'sectCharBp', fail),
    given: {
      male: chars(givenRaw.male, 'given.male', fail),
      female: chars(givenRaw.female, 'given.female', fail),
      neutral: chars(givenRaw.neutral, 'given.neutral', fail),
    },
    sectChars: Object.fromEntries(
      SECT_IDS.map((id) => {
        const pools = expectRecord(sectCharRaw[id], `sectChars.${id}`, fail);
        return [id, {
          male: chars(pools.male, `sectChars.${id}.male`, fail),
          female: chars(pools.female, `sectChars.${id}.female`, fail),
        }];
      }),
    ) as Record<SectId, Record<RosterGender, string[]>>,
    blockedNames: expectArray(n.blockedNames, 'blockedNames', fail).map((s, i) =>
      expectString(s, `blockedNames[${i}]`, fail),
    ),
    blockedChars: chars(n.blockedChars, 'blockedChars', fail),
  };
  const blocked = new Set(names.blockedChars);
  const allPools = [
    ...names.given.male, ...names.given.female, ...names.given.neutral,
    ...Object.values(names.sectChars).flatMap((pools) => [...pools.male, ...pools.female]),
    ...surnames.map((s) => s.value),
  ];
  const bad = allPools.find((c) => blocked.has(c));
  if (bad) fail(`字池中含屏蔽字 ${bad}`);

  return deepFreeze({
    version: expectPositiveInt(r.version, 'version', fail),
    worldSeed,
    minimumPerTrack,
    tiers,
    sects,
    periodWeights,
    ageBands,
    avatars,
    traitPairs,
    origins,
    overrides,
    names,
  });
}

export const NPC_ROSTER_CONFIG = validateNpcRosterFiles(rosterFile, namesFile);

// ---------- 确定性随机 ----------

/** 每个字段独立编号：调整其中一项规则不会牵连其他字段 */
const F = {
  total: 1, yuanying: 2, jindan: 3, foundation: 4,
  period: 10, layer: 11, gender: 12, ageBand: 13, avatar: 14,
  trait1: 15, trait2: 16, origin: 17, style: 18,
  compound: 20, surname: 21, givenLength: 22, givenPool1: 23, givenChar1: 24, givenPool2: 25, givenChar2: 26,
} as const;
/** 宗门级随机占用的保留序号 */
const SECT_LEVEL = 1023;
const MAX_NAME_ATTEMPTS = 8;
const FALLBACK_SUFFIX = [...'承继绍延嗣续守怀'];

type Roll = (index: number, field: number, attempt?: number) => number;
function makeRoll(seed: readonly [number, number], sectId: SectId): Roll {
  const sectOrdinal = SECT_IDS.indexOf(sectId);
  return (index, field, attempt = 0) =>
    keyedUniform(seed[0], seed[1], sectOrdinal * 2 ** 26 + index * 2 ** 16 + field * 2 ** 8 + attempt);
}
const intIn = ([lo, hi]: Range, u: number) => lo + Math.floor(u * (hi - lo + 1));
function pickWeighted<T>(items: readonly Weighted<T>[], u: number): T {
  const total = items.reduce((sum, item) => sum + item.weight, 0);
  let cursor = u * total;
  for (const item of items) {
    cursor -= item.weight;
    if (cursor < 0) return item.value;
  }
  return items[items.length - 1].value;
}
const pick = <T>(items: readonly T[], u: number) => items[Math.min(items.length - 1, Math.floor(u * items.length))];

// ---------- 生成 ----------

const CORE_NAMES = new Set(
  SECTS.flatMap((sect) => [
    ...sect.keyFigures.map((person) => person.name),
    ...Object.values(sect.buildingNpcs).flat().map((npc) => npc.name),
  ]),
);

function realmCounts(cfg: NpcRosterConfig, sectId: SectId, roll: Roll) {
  const tier = cfg.tiers[cfg.sects[sectId].tier];
  const total = intIn(tier.total, roll(SECT_LEVEL, F.total));
  const yuanying = intIn(tier.yuanying, roll(SECT_LEVEL, F.yuanying));
  const jindan = intIn(tier.jindan, roll(SECT_LEVEL, F.jindan));
  // 筑基上限收紧到保证练气不低于大比底线（校验已保证区间非空）。
  const foundationHi = Math.min(tier.foundation[1], total - yuanying - jindan - cfg.minimumPerTrack.qi);
  const foundation = intIn([tier.foundation[0], foundationHi], roll(SECT_LEVEL, F.foundation));
  return { total, yuanying, jindan, foundation, qi: total - yuanying - jindan - foundation };
}

function generateName(
  cfg: NpcRosterConfig,
  sectId: SectId,
  index: number,
  gender: RosterGender,
  used: ReadonlySet<string>,
  roll: Roll,
) {
  const { names } = cfg;
  const blockedNames = new Set(names.blockedNames);
  const genderPool = [...names.given[gender], ...names.given.neutral];
  let last = '';
  for (let attempt = 0; attempt < MAX_NAME_ATTEMPTS; attempt++) {
    const surname =
      roll(index, F.compound, attempt) * BP < names.compoundSurnameBp
        ? pick(names.compoundSurnames, roll(index, F.surname, attempt))
        : pickWeighted(names.surnames, roll(index, F.surname, attempt));
    const length = roll(index, F.givenLength, attempt) * BP < names.singleGivenBp ? 1 : 2;
    const given: string[] = [];
    for (let i = 0; i < length; i++) {
      const pool =
        roll(index, i === 0 ? F.givenPool1 : F.givenPool2, attempt) * BP < names.sectCharBp
          ? names.sectChars[sectId][gender]
          : genderPool;
      const candidates = pool.filter((c) => !given.includes(c) && !surname.includes(c));
      given.push(pick(candidates, roll(index, i === 0 ? F.givenChar1 : F.givenChar2, attempt)));
    }
    const name = surname + given.join('');
    last = name;
    if (!used.has(name) && !blockedNames.has(name) && !CORE_NAMES.has(name)) return name;
  }
  // 极少数情况：加辈分字直到唯一，结果仍然确定。
  for (const suffix of FALLBACK_SUFFIX) {
    const name = last + suffix;
    if (!used.has(name) && !blockedNames.has(name) && !CORE_NAMES.has(name)) return name;
  }
  return `${last}${index}`;
}

/** 纯函数：生成一宗完整名册。默认用全服种子；测试可传入其他种子。 */
export function generateSectRoster(
  sectId: SectId,
  options: { worldSeed?: readonly [number, number]; config?: NpcRosterConfig } = {},
): readonly RosterNpc[] {
  const cfg = options.config ?? NPC_ROSTER_CONFIG;
  const roll = makeRoll(options.worldSeed ?? cfg.worldSeed, sectId);
  const sectCfg = cfg.sects[sectId];
  const counts = realmCounts(cfg, sectId, roll);

  // 序号按境界从高到低连续编号；境界内期、层随机，再按高低排序，序号越小越靠前。
  const realms: { realmId: RosterRealmId; periodIndex: number; layer: number }[] = [];
  let index = 0;
  for (const realmId of NPC_ROSTER_REALMS) {
    const segment: { realmId: RosterRealmId; periodIndex: number; layer: number }[] = [];
    for (let k = 0; k < counts[realmId]; k++, index++) {
      const periodIndex = pickWeighted(
        cfg.periodWeights[realmId].map((weight, value) => ({ value, weight })),
        roll(index, F.period),
      );
      segment.push({ realmId, periodIndex, layer: 1 + Math.floor(roll(index, F.layer) * 10) });
    }
    segment.sort((a, b) => b.periodIndex - a.periodIndex || b.layer - a.layer);
    realms.push(...segment);
  }

  const traits = cfg.traitPairs.flatMap((pair, pairIndex) => pair.map((trait) => ({ trait, pairIndex })));
  const used = new Set<string>();
  const roster: RosterNpc[] = [];
  let previousAvatar = '';
  for (let i = 0; i < counts.total; i++) {
    const realm = realms[i];
    const id = `${sectId}:${String(i).padStart(3, '0')}`;
    const gender: RosterGender = roll(i, F.gender) * BP < sectCfg.femaleBp ? 'female' : 'male';
    const ageBand = pickWeighted(cfg.ageBands[realm.realmId], roll(i, F.ageBand));
    const avatarCount = cfg.avatars[ageBand][gender];
    let avatar = '';
    for (let attempt = 0; attempt < 4; attempt++) {
      avatar = `/assets/npc/npc_${ageBand}_${gender === 'male' ? 'm' : 'f'}${1 + Math.floor(roll(i, F.avatar, attempt) * avatarCount)}.webp`;
      if (avatar !== previousAvatar || avatarCount === 1) break;
    }
    previousAvatar = avatar;
    const first = pick(traits, roll(i, F.trait1));
    const second = pick(traits.filter((t) => t.pairIndex !== first.pairIndex), roll(i, F.trait2));
    const origin = pick(cfg.origins, roll(i, F.origin));
    const style = pick(sectCfg.styles, roll(i, F.style));
    const name = cfg.overrides[id]?.name ?? generateName(cfg, sectId, i, gender, used, roll);
    used.add(name);
    roster.push({
      id,
      sectId,
      ordinal: i,
      name,
      gender,
      ageBand,
      realm,
      traits: [first.trait, second.trait],
      origin,
      style,
      avatar,
      bio: `${origin.text}，${first.trait}而${second.trait}，${style.text}。`,
    });
  }
  return deepFreeze(roster);
}

const cache = new Map<SectId, readonly RosterNpc[]>();
/** 全服名册（按宗门缓存；结果只取决于配置，缓存不影响确定性） */
export function getSectRoster(sectId: SectId): readonly RosterNpc[] {
  let roster = cache.get(sectId);
  if (!roster) {
    roster = generateSectRoster(sectId);
    cache.set(sectId, roster);
  }
  return roster;
}

export function getRosterNpc(id: string): RosterNpc | undefined {
  const [sectId, ordinal] = id.split(':');
  if (!(SECT_IDS as readonly string[]).includes(sectId) || !/^\d{3}$/.test(ordinal ?? '')) return undefined;
  return getSectRoster(sectId as SectId)[Number(ordinal)];
}

/** 某宗某境界的全部弟子（大比报名池） */
export function getSectTrackPool(sectId: SectId, realmId: RosterRealmId): readonly RosterNpc[] {
  return getSectRoster(sectId).filter((npc) => npc.realm.realmId === realmId);
}

export function getSectRosterSummary(sectId: SectId): SectRosterSummary {
  const roster = getSectRoster(sectId);
  const tierId = NPC_ROSTER_CONFIG.sects[sectId].tier;
  const tier = NPC_ROSTER_CONFIG.tiers[tierId];
  const counts = Object.fromEntries(
    NPC_ROSTER_REALMS.map((realmId) => [realmId, roster.filter((npc) => npc.realm.realmId === realmId).length]),
  ) as Record<RosterRealmId, number>;
  return deepFreeze({
    sectId,
    tier: tierId,
    tierName: tier.name,
    total: roster.length,
    counts,
    heritageBp: tier.heritageBp,
    fortune: tier.fortune,
  });
}

/** 宗门战力排序用：强档在前；同档按人数多者在前 */
export function getSectStrengthOrder(): readonly SectId[] {
  const rank = (id: SectId) => SECT_STRENGTH_TIERS.indexOf(NPC_ROSTER_CONFIG.sects[id].tier);
  return [...SECT_IDS].sort(
    (a, b) => rank(a) - rank(b) || getSectRoster(b).length - getSectRoster(a).length,
  );
}
