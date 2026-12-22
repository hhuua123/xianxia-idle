import catalog from '../config/gongfa/gongfa_catalog_v1.json';
import rules from '../config/gongfa/gongfa_rules_v1.json';
import growth from '../config/gongfa/gongfa_growth_matrix_v1.json';
import arts from '../config/gongfa/art.json';
import books from '../config/gongfa/gongfa_books_v1.json';
import sources from '../config/gongfa/gongfa_acquisition_alternate_v1.json';
import sects from '../config/sects.json';
import { deepFreeze } from './configValidate';
import { COMBAT_STAT_IDS, type StatBonuses } from '../types/combat';
import { SECT_IDS, type SectId, type RealmId, type PlayerState } from '../types/player';

export const SKILL_SYSTEM_VERSION = rules.balanceVersion as 'chuanguo-gongfa-v1';
export const GONGFA_RULES = deepFreeze(rules);
export type ManualTier = keyof typeof rules.tiers;
export type GongfaCategory = 'origin' | 'attack' | 'defense';
export type DamageChannel = 'physical' | 'magic';
type OriginStat = 'health' | 'attack' | 'physicalResist' | 'magicResist';
type EffectEvent = 'after_hit' | 'before_damage' | 'before_hit_test' | 'after_primary_hp_damage_dealt'
  | 'battle_start' | 'before_incoming_primary_damage' | 'own_opportunity_start_after_regen_before_control'
  | 'after_primary_hp_damage_if_surviving' | 'own_opportunity_end_if_alive' | 'combat_stat_overlay'
  | 'after_enemy_primary_miss';

const effectFields = {
  spirit_refund_on_hit: ['after_hit', 'amount'],
  next_accuracy: ['after_hit', 'pp'],
  resist_down: ['after_hit', 'pct', 'chancePp'],
  attack_up: ['after_hit', 'pct'],
  conditional_damage: ['before_damage', 'pct'],
  penetration: ['before_damage', 'pct'],
  attack_down: ['after_hit', 'pct', 'chancePp'],
  life_steal: ['after_primary_hp_damage_dealt', 'pctActualHpDamage', 'castCapPctMaxHp'],
  spirit_mark: ['after_hit', 'nextDamagePct'],
  resist_up: ['after_hit', 'pct'],
  outgoing_damage_down: ['after_hit', 'pct'],
  shield_on_hit: ['after_hit', 'shieldPctMaxHp'],
  cast_accuracy: ['before_hit_test', 'pp'],
  next_crit: ['after_hit', 'pp'],
  accuracy_down: ['after_hit', 'pp', 'chancePp'],
  evade_down: ['after_hit', 'pp', 'chancePp'],
  crit_resist_down: ['after_hit', 'pp', 'chancePp'],
  evade_up: ['after_hit', 'pp'],
  start_shield: ['battle_start', 'shieldPctMaxHp'],
  opening_reduction: ['before_incoming_primary_damage', 'pct'],
  crit_extra_reduction: ['before_incoming_primary_damage', 'pct'],
  cleanse_start: ['own_opportunity_start_after_regen_before_control', 'chancePp'],
  threshold_shield: ['after_primary_hp_damage_if_surviving', 'shieldPctMaxHp'],
  opening_heal: ['own_opportunity_end_if_alive', 'healPctMaxHp'],
  constant_reduction: ['before_incoming_primary_damage', 'pct'],
  reflect: ['after_primary_hp_damage_if_surviving', 'pctActualHpDamage', 'capPctSelfAttack'],
  mana_on_damage: ['after_primary_hp_damage_if_surviving', 'amount'],
  mana_condition_reduction: ['before_incoming_primary_damage', 'pct'],
  constant_evade: ['combat_stat_overlay', 'pp'],
  shield_on_evade: ['after_enemy_primary_miss', 'shieldPctMaxHp'],
  cleanse_on_evade: ['after_enemy_primary_miss', 'chancePp'],
} as const satisfies Record<string, readonly [EffectEvent, ...string[]]>;

export type GongfaEffectKind = keyof typeof effectFields;
type EffectValue = (typeof effectFields)[GongfaEffectKind][number];
export const GONGFA_CONDITIONS = deepFreeze({
  target_hp_pct_lte_40_before_cast: { sample: 'before_cast', targetHpPp: 40 },
  target_has_physical_resist_down: { sample: 'before_damage', channel: 'physical' },
} as const);

const markConsumer = 'caster_primary_including_basic_only_companion_never_consumes';
export interface GongfaEffect {
  kind: GongfaEffectKind;
  event: EffectEvent;
  target: 'self' | 'enemy';
  channels?: DamageChannel[];
  charges?: number;
  uses?: number;
  icd?: number;
  durationOwnOpportunities?: number;
  durationTargetOpportunities?: number;
  windowOwnOpportunities?: number;
  windowTargetOpportunities?: number;
  shieldLifetimeEnemyOpportunities?: number;
  battleShieldGeneratedCapPctMaxHp?: number;
  battleHealCapPctMaxHp?: number;
  thresholdHpPp?: number;
  thresholdSpiritPp?: number;
  enemyMaxHpCapPp?: number;
  cleanseCount?: number;
  opportunities?: number[];
  damageChannel?: 'physical';
  consumer?: typeof markConsumer;
  predicate?: keyof typeof GONGFA_CONDITIONS;
}
export interface GongfaLevel {
  level: number;
  upgradeToNextQiCost: number | null;
  flatStats: StatBonuses;
  originPercent?: { stat: 'health' | 'attack'; pp: number };
  damageCoefficient?: number;
  effectValues?: Partial<Record<EffectValue, number>>;
}
export interface GongfaForm {
  tier: ManualTier;
  maxLevel: number;
  realmGate: RealmId;
  levels: GongfaLevel[];
  damageWeights?: Record<DamageChannel, number>;
  spiritCost?: number;
  cooldown?: number;
  effect?: GongfaEffect;
}
export interface GongfaDefinition {
  id: string;
  name: string;
  intro: string;
  coreEffectConcept: string;
  sectId: 'common' | SectId;
  sectName: string;
  category: GongfaCategory;
  manualTier: ManualTier;
  rank: ManualTier;
  artId: string;
  manualItemId: string;
  realmGrade: null;
  forms: GongfaForm[];
  flatStatChoices?: OriginStat[];
  percentStat?: 'health' | 'attack';
  acquisition: {
    route: 'initial_character_grant' | 'join_sect_direct_teaching' | 'own_sect_library';
    priceContribution: number;
    realmGate?: RealmId;
    minSectRank?: number;
    outsiderPurchase?: boolean;
  };
  evolution?: {
    realmGate: 'yuanying';
    requiredTier: 'blue';
    requiredLevel: 9;
    spiritQi: number;
    contribution: number;
    targetTier: 'purple';
    targetLevel: 1;
    sameSkillId: true;
    sameArtwork: true;
  };
}

const realms = rules.scope.playableRealms;
const sectNames = new Map(sects.sects.map(({ id, name }) => [id, name]));
const originStats: OriginStat[] = ['health', 'attack', 'physicalResist', 'magicResist'];
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const validNumber = (n: unknown): n is number =>
  typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1e7;

const effectRequirements = {
  spirit_refund_on_hit: ['self'],
  next_accuracy: ['self', 'windowOwnOpportunities', 'charges'],
  resist_down: ['enemy', 'channels', 'durationTargetOpportunities'],
  attack_up: ['self', 'durationOwnOpportunities'],
  conditional_damage: ['self', 'predicate'],
  penetration: ['enemy', 'channels'],
  attack_down: ['enemy', 'durationTargetOpportunities'],
  life_steal: ['self', 'battleHealCapPctMaxHp'],
  spirit_mark: ['enemy', 'windowTargetOpportunities', 'charges', 'consumer'],
  resist_up: ['self', 'channels', 'durationOwnOpportunities'],
  outgoing_damage_down: ['enemy', 'windowTargetOpportunities', 'charges'],
  shield_on_hit: ['self', 'shieldLifetimeEnemyOpportunities', 'battleShieldGeneratedCapPctMaxHp'],
  cast_accuracy: ['self'],
  next_crit: ['self', 'windowOwnOpportunities', 'charges'],
  accuracy_down: ['enemy', 'durationTargetOpportunities'],
  evade_down: ['enemy', 'durationTargetOpportunities'],
  crit_resist_down: ['enemy', 'durationTargetOpportunities'],
  evade_up: ['self', 'durationOwnOpportunities'],
  start_shield: ['self', 'uses'],
  opening_reduction: ['self', 'channels', 'charges'],
  crit_extra_reduction: ['self', 'channels'],
  cleanse_start: ['self', 'cleanseCount', 'icd', 'uses'],
  threshold_shield: ['self', 'thresholdHpPp', 'uses'],
  opening_heal: ['self', 'opportunities', 'uses'],
  constant_reduction: ['self', 'channels'],
  reflect: ['enemy', 'icd', 'damageChannel', 'enemyMaxHpCapPp'],
  mana_on_damage: ['self', 'icd', 'uses'],
  mana_condition_reduction: ['self', 'channels', 'thresholdSpiritPp'],
  constant_evade: ['self'],
  shield_on_evade: ['self', 'icd', 'uses', 'shieldLifetimeEnemyOpportunities'],
  cleanse_on_evade: ['self', 'cleanseCount', 'icd', 'uses'],
} as const satisfies Record<GongfaEffectKind, readonly [GongfaEffect['target'], ...(keyof GongfaEffect)[]]>;

function validEffectParameter(effect: GongfaEffect, key: keyof GongfaEffect): boolean {
  const value: unknown = effect[key];
  switch (key) {
    case 'channels':
      return Array.isArray(value) && value.length > 0 && new Set(value).size === value.length &&
        value.every((channel) => channel === 'physical' || channel === 'magic');
    case 'opportunities':
      return Array.isArray(value) && value.length > 0 && value.length === effect.uses &&
        value.every((n, i) => typeof n === 'number' && Number.isSafeInteger(n) && n >= 1 && n <= 30 &&
          (i === 0 || n > value[i - 1]));
    case 'predicate': return typeof value === 'string' && Object.hasOwn(GONGFA_CONDITIONS, value);
    case 'consumer': return value === markConsumer;
    case 'damageChannel': return value === 'physical';
    case 'cleanseCount': return value === 1;
    default:
      return typeof value === 'number' && Number.isSafeInteger(value) &&
        value >= 1 && value <= (key.endsWith('Pp') || key.includes('Pct') ? 100 : 30);
  }
}

export function validateGongfaCatalog(input: unknown) {
  const skills = (input as { skills?: GongfaDefinition[] } | null)?.skills;
  const fail = (id: string, field: string): never => {
    throw new Error(`[gongfa] ${id}: invalid ${field}`);
  };
  if (!Array.isArray(skills) || skills.length !== rules.scope.independentSkills ||
      skills.some((skill) => !skill || typeof skill !== 'object') ||
      new Set(skills.map((s) => s.id)).size !== skills.length)
    return fail('catalog', 'skill count or duplicate id');

  for (const sect of ['common', ...SECT_IDS]) {
    const group = skills.filter((skill) => skill.sectId === sect);
    const roster = sect === 'common'
      ? ['attack:white', 'defense:white', 'origin:white']
      : ['attack:blue', 'attack:blue', 'attack:green', 'attack:white',
        'defense:blue', 'defense:green', 'defense:white', 'origin:blue', 'origin:green', 'origin:purple'];
    if (!same(group.map((s) => `${s.category}:${s.manualTier}`).sort(), roster))
      fail(sect, 'roster');
  }
  for (const skill of skills) {
    const { id, category, manualTier, sectId, forms, evolution, acquisition } = skill;
    if (!Object.hasOwn(rules.tiers, manualTier) || skill.rank !== manualTier)
      fail(id, 'rank/manualTier');
    const expectedSectName = sectId === 'common' ? '散修启蒙' : sectNames.get(sectId);
    if (typeof skill.sectName !== 'string' || !skill.sectName.trim() || skill.sectName !== expectedSectName)
      fail(id, 'sectName');
    const evolved = category !== 'origin' && manualTier === 'blue';
    const route = sectId === 'common' ? 'initial_character_grant'
      : (category === 'origin' ? manualTier === 'green' : manualTier === 'white')
        ? 'join_sect_direct_teaching' : 'own_sect_library';
    const price = route !== 'own_sect_library' ? 0 : category === 'origin'
      ? manualTier === 'blue' ? 120 : 240 : manualTier === 'green' ? 24 : 80;
    if (!/^gf_[a-z0-9_]+$/.test(id) || !id.startsWith(`gf_${sectId}_`) ||
        !skill.name?.trim() || !skill.intro?.trim() || !rules.categories.includes(category) ||
        !['common', ...SECT_IDS].includes(sectId) || !Object.hasOwn(rules.tiers, manualTier) ||
        skill.realmGrade !== null || skill.manualItemId !== `book_${id}` ||
        skill.artId !== id || forms?.length !== (evolved ? 2 : 1) ||
        forms[0]?.tier !== manualTier || (evolved && forms[1]?.tier !== 'purple') ||
        acquisition?.route !== route || acquisition?.priceContribution !== price ||
        (route === 'own_sect_library' && (acquisition.minSectRank !== 0 ||
          acquisition.outsiderPurchase !== false || acquisition.realmGate !== forms[0]?.realmGate)))
      fail(id, 'identity, forms or acquisition');
    for (const form of forms) {
      const gate = sectId === 'common' ? 'mortal' : form.tier === 'white' ? 'qi' : growth.grades[form.tier].referenceRealm;
      const effect = form.effect;
      if (form.realmGate !== gate ||
          form.maxLevel !== rules.tiers[form.tier].maxLevel || form.levels?.length !== form.maxLevel ||
          (category === 'origin') !== (effect === undefined))
        fail(id, 'gate, effect or layer count');
      if (category === 'attack' && (!form.damageWeights ||
          ![form.damageWeights.physical, form.damageWeights.magic].every(validNumber) ||
          form.damageWeights.physical + form.damageWeights.magic !== 1 ||
          !Number.isSafeInteger(form.spiritCost) || !form.spiritCost || form.spiritCost < 0 ||
          !Number.isSafeInteger(form.cooldown) || !form.cooldown || form.cooldown < 1))
        fail(id, 'attack parameters');
      const signature = effect && Object.hasOwn(effectFields, effect.kind) ? effectFields[effect.kind] : undefined;
      if (effect !== undefined) {
        if (!signature || !effect || effect.event !== signature[0] ||
            (category === 'attack') !== ['after_hit', 'before_damage', 'before_hit_test', 'after_primary_hp_damage_dealt'].includes(effect.event))
          fail(id, 'effect kind or event');
        const [target, ...parameters] = effectRequirements[effect.kind];
        if (effect.target !== target) fail(id, `effect ${effect.kind}.target`);
        for (const parameter of parameters)
          if (!Object.hasOwn(effect, parameter) || !validEffectParameter(effect, parameter))
            fail(id, `effect ${effect.kind}.${parameter}`);
        if (Object.keys(effect).length !== parameters.length + 3)
          fail(id, `effect ${effect.kind} unexpected fields`);
      }
      for (const [i, row] of form.levels.entries()) {
        const reference = growth.grades[form.tier].levels[i];
        const flat = Object.keys(row.flatStats ?? {});
        const legal = flat.length > 0 && Object.entries(row.flatStats).every(([key, value]) =>
          COMBAT_STAT_IDS.some((stat) => stat === key) && validNumber(value));
        if (!legal || row.level !== i + 1 || row.upgradeToNextQiCost !== reference.upgradeToNextQiCost ||
            (category === 'origin') !== (row.originPercent !== undefined))
          fail(id, `layer ${i + 1}`);
        if (category === 'origin' && (!row.originPercent || !['health', 'attack'].includes(row.originPercent.stat) ||
            row.originPercent.stat !== skill.percentStat || row.originPercent.pp !== reference.originPercentPp ||
            flat.length !== 2 || !same(flat, skill.flatStatChoices) ||
            !flat.every((key) => originStats.some((stat) =>
              stat === key && row.flatStats[stat] === reference.originFixedByChosenStat[stat]))))
          fail(id, 'origin budget');
        if (category === 'attack' && (flat.length !== 1 || row.flatStats.attack !== reference.attackFlat ||
            !validNumber(row.damageCoefficient) || row.damageCoefficient <= 0 ||
            (form.tier === 'white' && row.level === form.maxLevel && row.damageCoefficient !== 1.55)))
          fail(id, 'attack budget');
        if (category === 'defense' && (flat.some((key) => key !== 'physicalResist' && key !== 'magicResist') ||
            Math.abs((row.flatStats.physicalResist ?? 0) + (row.flatStats.magicResist ?? 0) - reference.defenseTotalResist) > 0.0000011))
          fail(id, 'defense budget');
        if (signature ? (!row.effectValues ||
            !same(Object.keys(row.effectValues).sort(), signature.slice(1).sort()) ||
            !Object.values(row.effectValues).every(validNumber) ||
            (row.effectValues.chancePp ?? 0) > 100) : row.effectValues !== undefined)
          fail(id, 'effect values');
      }
    }
    if (evolved) {
      const [blue, purple] = forms;
      const combat = ({ level: _level, upgradeToNextQiCost: _cost, ...row }: GongfaLevel) => row;
      if (!evolution || evolution.requiredTier !== 'blue' || evolution.realmGate !== 'yuanying' ||
          evolution.requiredLevel !== blue.maxLevel || evolution.targetTier !== purple.tier ||
          evolution.targetLevel !== 1 || !evolution.sameArtwork || !evolution.sameSkillId ||
          evolution.spiritQi !== 60000 || evolution.contribution !== 120 ||
          blue.spiritCost !== purple.spiritCost || blue.cooldown !== purple.cooldown ||
          !same(blue.damageWeights, purple.damageWeights) || !same(blue.effect, purple.effect) ||
          !same(combat(blue.levels[8]), combat(purple.levels[0])))
        fail(id, 'evolution continuity');
    } else if (evolution) fail(id, 'unexpected evolution');
    const art = arts.find((candidate) => candidate.skillId === id);
    const book = books.items.find((candidate) => candidate.id === skill.manualItemId);
    const origin = category === 'origin', owned = sectId !== 'common';
    if (!art || art.evolutionReusesArtwork !== evolved ||
        art.variants.main.path !== `assets/gongfa/${id}.webp` ||
        art.variants.thumb.path !== `assets/gongfa/thumbs/${id}.webp` ||
        ![art.variants.main.sha256, art.variants.thumb.sha256].every((hash) => /^[a-f0-9]{64}$/.test(hash)) ||
        art.variants.main.width !== 512 || art.variants.main.height !== 512 ||
        art.variants.thumb.width !== 128 || art.variants.thumb.height !== 128 ||
        arts.length !== skills.length)
      fail(id, 'art manifest');
    if (!book || book.skillId !== id || book.artId !== id ||
        book.category !== 'manual' || book.realmGrade !== null || book.quality !== 'common' ||
        book.exclusiveSectId !== (owned ? sectId : null) || book.baseForm !== manualTier ||
        book.manualTier !== manualTier || book.baseRealmGate !== forms[0].realmGate ||
        book.stackable === (owned && origin) ||
        book.isSectCoreForbidden !== (owned && (origin || manualTier === 'blue' || manualTier === 'purple')) ||
        book.sellPrice !== (origin ? owned ? 0 : 3 : 8) || !same(book.acquisition, acquisition) ||
        books.items.length !== skills.length)
      fail(id, 'book manifest');
  }
  if (skills.reduce((sum, s) => sum + s.forms.length, 0) !== rules.scope.formsIncludingPurpleEvolution ||
      skills.flatMap((s) => s.forms).reduce((sum, f) => sum + f.levels.length, 0) !== rules.scope.levelRows)
    fail('catalog', 'form and level totals');
  return deepFreeze(skills);
}

// 名册沿用原战力基准。玩家的固定属性按当前境界曲线定标，招式和百分比共用原表。
export const NPC_GONGFA = validateGongfaCatalog(catalog);

function playerFlatStats(category: GongfaCategory, form: GongfaForm, index: number): StatBonuses {
  const curve = GONGFA_RULES.playerFlatStats[form.tier];
  const base = form.levels[index].flatStats;
  if (category === 'attack') return { attack: curve.attack[index] };
  if (category === 'origin') {
    return Object.fromEntries(Object.keys(base).map(key => [key,
      key === 'health' ? curve.originHealth[index] :
      key === 'attack' ? curve.originAttack[index] : curve.originResist[index],
    ]));
  }
  const total = curve.defense[index];
  if (base.magicResist === undefined) return { physicalResist: total };
  if (base.physicalResist === undefined) return { magicResist: total };
  // 双抗沿用每门功法的偏向。只对一侧取整，另一侧取余，避免合计偏离本层预算。
  const physicalResist = Math.round(total * base.physicalResist / (base.physicalResist + base.magicResist));
  return { physicalResist, magicResist: total - physicalResist };
}

export const GONGFA = deepFreeze(NPC_GONGFA.map(skill => ({
  ...skill,
  forms: skill.forms.map(form => ({
    ...form,
    levels: form.levels.map((row, i) => {
      const flatStats = playerFlatStats(skill.category, form, i);
      if (!Object.values(flatStats).every(value => Number.isSafeInteger(value) && value > 0))
        throw new Error(`[gongfa] invalid player stats: ${skill.id}/${form.tier}/${row.level}`);
      return { ...row, flatStats };
    }),
  })),
})));
const byId = new Map(GONGFA.map((skill) => [skill.id, skill]));
const byBook = new Map(GONGFA.map((skill) => [skill.manualItemId, skill]));
export const getGongfa = (id: string) => byId.get(id);
export const getGongfaByBook = (id: string) => byBook.get(id);
export const GONGFA_BOOKS = deepFreeze(books.items);
export const getGongfaArt = (id: string, size: 'main' | 'thumb') => {
  const art = arts.find((entry) => entry.skillId === id);
  return art && `/${art.variants[size].path}`;
};
export const meetsGongfaRealm = (current: RealmId, required: RealmId) =>
  realms.indexOf(required) >= 0 && realms.indexOf(current) >= realms.indexOf(required);

export function getGongfaLevel(id: string, tier: ManualTier, level: number) {
  const skill = getGongfa(id);
  const form = skill?.forms.find((candidate) => candidate.tier === tier);
  const row = form?.levels[level - 1];
  if (skill && form && row?.level === level) return { skill, form, row };
}

export const GONGFA_ALTERNATE_SOURCES = deepFreeze(sources.alternateSources);
export const getGongfaSource = (offerId: string) =>
  GONGFA_ALTERNATE_SOURCES.find((offer) => offer.offerId === offerId);
export function getAlternateGongfa(state: PlayerState, offerId: string) {
  const offer = getGongfaSource(offerId);
  if (!offer) return undefined;
  const sectId = state.sect.currentSectId;
  const itemId = sectId ? offer.bookBySect[sectId] : null;
  return {
    offerId, sectId, itemId, realmGate: offer.realmGate as RealmId, skillSystemVersion: SKILL_SYSTEM_VERSION,
    eligible: !!itemId && meetsGongfaRealm(state.realm.realmId, offer.realmGate as RealmId),
  };
}
export interface GongfaOfferQuote { offerId: string; itemId: string; sectId: SectId }
export function getGongfaOfferQuote(state: PlayerState, offerId: string): GongfaOfferQuote | undefined {
  const offer = getAlternateGongfa(state, offerId);
  if (offer?.eligible && offer.itemId && offer.sectId)
    return { offerId, itemId: offer.itemId, sectId: offer.sectId };
}
export function matchesGongfaOffer(state: PlayerState, offerId: string, quote?: GongfaOfferQuote) {
  const offer = getAlternateGongfa(state, offerId);
  return !!offer?.eligible && quote?.offerId === offerId && quote?.itemId === offer.itemId && quote?.sectId === offer.sectId;
}
if (GONGFA_ALTERNATE_SOURCES.length !== 4 || new Set(GONGFA_ALTERNATE_SOURCES.map((offer) => offer.offerId)).size !== 4)
  throw new Error('[gongfa] alternate-source roster mismatch');
for (const offer of GONGFA_ALTERNATE_SOURCES) {
  if (Object.keys(offer.skillBySect).length !== SECT_IDS.length || Object.keys(offer.bookBySect).length !== SECT_IDS.length)
    throw new Error(`[gongfa] incomplete alternate source ${offer.offerId}`);
  for (const sect of SECT_IDS) {
    const skill = getGongfa(offer.skillBySect[sect]);
    if (!skill || skill.sectId !== sect || skill.manualItemId !== offer.bookBySect[sect] ||
        skill.forms[0].realmGate !== offer.realmGate)
      throw new Error(`[gongfa] invalid alternate source ${offer.offerId}/${sect}`);
  }
}
