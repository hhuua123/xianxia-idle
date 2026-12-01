import file from '../config/skills.json';
import { deepFreeze } from './configValidate';
import { REALMS } from './config';
import { getItemConfig } from './itemConfig';
import {
  COMBAT_STAT_IDS,
  type CombatStats,
  SKILL_CARRIER_ICONS,
  type SkillDef,
  type StatBonuses,
  type TrainingDummy,
} from '../types/combat';
import {
  EQUIPMENT_SLOT_IDS,
  SECT_IDS,
  type EquipmentSlot,
  type RealmId,
} from '../types/player';
import { SECTS, SECT_CONFIG, SECT_SIGNATURE_ROLES } from './sectConfig';
export type SkillsConfig = Omit<
  typeof file,
  | 'skills'
  | 'gear'
  | 'dummies'
  | 'basicAttack'
  | 'realmBase'
  | 'rootPerStage'
  | 'statMeta'
  | 'equipmentSlots'
  | 'capacity'
> & {
  skills: SkillDef[];
  gear: { itemId: string; slot: EquipmentSlot; statBonuses: StatBonuses }[];
  dummies: TrainingDummy[];
  basicAttack: SkillDef;
  realmBase: Record<RealmId, CombatStats>;
  rootPerStage: Record<string, StatBonuses>;
  statMeta: {
    id: (typeof COMBAT_STAT_IDS)[number];
    name: string;
    group: string;
    percent: boolean;
    weight: number;
  }[];
  equipmentSlots: { id: EquipmentSlot; name: string; icon: string }[];
  capacity: Record<RealmId, { passive: number; active: number }>;
};
/** 所有新增战斗/功法数值均来自 JSON；加载时拒绝悬空引用、坏成长、容量与不等值门派。 */
export function validateSkillsFile(raw: unknown): Readonly<SkillsConfig> {
  const cfg = raw as SkillsConfig;
  const fail = () => {
    throw new Error('[skills.json] invalid skill/combat configuration');
  };
  const nonneg = (v: unknown): v is number =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1e7;
  const integer = (v: unknown) => nonneg(v) && Number.isSafeInteger(v);
  const bonuses = (v: StatBonuses) =>
    v &&
    typeof v === 'object' &&
    !Array.isArray(v) &&
    Object.entries(v).every(
      ([k, n]) => COMBAT_STAT_IDS.includes(k as (typeof COMBAT_STAT_IDS)[number]) && nonneg(n),
    );
  if (
    !cfg ||
    typeof cfg !== 'object' ||
    cfg.maxLevel !== 9 ||
    cfg.upgradeQiByLevel?.length !== cfg.maxLevel - 1 ||
    !cfg.upgradeQiByLevel.every((n) => integer(n) && n > 0) ||
    !integer(cfg.originEfficiencyNumerator) ||
    !integer(cfg.originEfficiencyDenominator) ||
    cfg.originEfficiencyDenominator === 0 ||
    !REALMS.every((r) =>
      Number.isInteger(
        (r.cultivationPerYear * cfg.originEfficiencyNumerator) /
          cfg.originEfficiencyDenominator,
      ),
    ) ||
    !nonneg(cfg.levelEffectGrowth) ||
    !nonneg(cfg.levelStatGrowth) ||
    !nonneg(cfg.periodGrowth) ||
    !nonneg(cfg.layerGrowth) ||
    cfg.decayRate !== 0.25
  )
    fail();
  if (
    !Array.isArray(cfg.skills) ||
    new Set(cfg.skills.map((s) => s.id)).size !== cfg.skills.length ||
    cfg.skills.filter((s) => s.track === 'active').length < 12
  )
    fail();
  for (const s of [...cfg.skills, cfg.basicAttack]) {
    if (
      !s ||
      typeof s.id !== 'string' ||
      !s.id ||
      typeof s.name !== 'string' ||
      !s.name ||
      typeof s.description !== 'string' ||
      typeof s.lore !== 'string' ||
      !s.lore.trim() ||
      !SKILL_CARRIER_ICONS.includes(s.carrierIcon) ||
      !['origin', 'active', 'passive'].includes(s.track) ||
      !bonuses(s.statBonuses) ||
      !['physical', 'magic'].includes(s.damageType) ||
      ![s.spiritCost, s.spiritRestore, s.duration].every(integer) ||
      ![s.damageCoefficient, s.shieldCoefficient].every(nonneg) ||
      (s.buff !== null &&
        !['stun', 'armorBreak', 'defense', 'attackUp', 'speedUp'].includes(s.buff)) ||
      (s.buff !== null && s.duration < 1) ||
      (s.track === 'passive' && (!integer(s.capacityCost) || !s.capacityCost)) ||
      (s.sectId && !SECT_IDS.includes(s.sectId))
    )
      fail();
    if (
      s.id !== cfg.basicAttack.id &&
      (getItemConfig(s.manualItemId)?.category !== 'manual' ||
        (s.sectId && getItemConfig(s.manualItemId)?.exclusiveSectId !== s.sectId))
    )
      fail();
  }
  if (new Set(cfg.skills.map((s) => s.manualItemId)).size !== cfg.skills.length) fail();
  const find = (id: string) => cfg.skills.find((s) => s.id === id);
  if (
    find(cfg.defaultOrigin)?.track !== 'origin' ||
    !Array.isArray(cfg.initialLearned) ||
    !cfg.initialLearned.every((id) => find(id) && !find(id)!.sectId) ||
    !cfg.initialLearned.includes(cfg.defaultOrigin) ||
    !cfg.initialActive.every(
      (id) => cfg.initialLearned.includes(id) && find(id)?.track === 'active',
    )
  )
    fail();
  for (const sect of SECTS) {
    const skill = find(sect.exclusiveManualId);
    if (
      !skill ||
      skill.track !== 'origin' ||
      skill.sectId !== sect.id ||
      !COMBAT_STAT_IDS.every(
        (id) => (skill.statBonuses[id] ?? 0) === (sect.starterStats[id] ?? 0),
      ) ||
      Object.entries(skill.statBonuses).reduce(
        (sum, [key, n]) => sum + n * (SECT_CONFIG.statWeights[key] ?? 0),
        0,
      ) !== SECT_CONFIG.starterPowerScore
    )
      fail();
  }
  if (
    !Array.isArray(cfg.statMeta) ||
    cfg.statMeta.map((s) => s.id).join('/') !== COMBAT_STAT_IDS.join('/') ||
    !cfg.statMeta.every(
      (s) =>
        nonneg(s.weight) && s.weight > 0 && s.name && s.group && typeof s.percent === 'boolean',
    )
  )
    fail();
  for (const realm of REALMS) {
    const b = cfg.realmBase?.[realm.id],
      c = cfg.capacity?.[realm.id];
    if (
      !b ||
      !COMBAT_STAT_IDS.every((k) => nonneg(b[k])) ||
      !b.health ||
      !b.spirit ||
      !b.speed ||
      !c ||
      !integer(c.active) ||
      c.active < 4 ||
      c.active > 6 ||
      !integer(c.passive) ||
      c.passive < 3 ||
      c.passive > 6
    )
      fail();
  }
  if (cfg.capacity.mortal.passive !== 3 || cfg.capacity.yuanying.passive !== 6) fail();
  if (
    !cfg.rootPerStage ||
    !['metal', 'wood', 'water', 'fire', 'earth'].every((k) => bonuses(cfg.rootPerStage[k]))
  )
    fail();
  if (
    !Array.isArray(cfg.equipmentSlots) ||
    cfg.equipmentSlots.map((s) => s.id).join('/') !== EQUIPMENT_SLOT_IDS.join('/')
  )
    fail();
  if (
    !Array.isArray(cfg.gear) ||
    new Set(cfg.gear.map((g) => g.itemId)).size !== cfg.gear.length ||
    !cfg.gear.every(
      (g) =>
        getItemConfig(g.itemId)?.category === 'equipment' &&
        !getItemConfig(g.itemId)?.stackable &&
        EQUIPMENT_SLOT_IDS.includes(g.slot) &&
        bonuses(g.statBonuses),
    )
  )
    fail();
  const b = cfg.battle;
  if (
    !b ||
    b.maxRounds !== 30 ||
    b.basicAttackId !== cfg.basicAttack.id ||
    ![b.hitMin, b.hitMax, b.critMax, b.defenseBuffReduction, b.armorBreakFactor].every(
      (n) => nonneg(n) && n <= 1,
    ) ||
    b.hitMin > b.hitMax ||
    ![
      b.critMultiplier,
      b.resistScale,
      b.attackBuffFactor,
      b.speedBuffFactor,
      b.replayIntervalMs,
      b.minimumDamage,
      b.percentScale,
    ].every((n) => nonneg(n) && n > 0) ||
    !integer(b.trainingSeed?.keyLow) ||
    b.trainingSeed.keyLow > 0xffffffff ||
    !integer(b.trainingSeed?.keyHigh) ||
    b.trainingSeed.keyHigh > 0xffffffff ||
    b.speeds.join('/') !== '1/2'
  )
    fail();
  if (
    !Array.isArray(cfg.dummies) ||
    !cfg.dummies.every(
      (d) =>
        REALMS.some((r) => r.id === d.id) &&
        COMBAT_STAT_IDS.every((k) => nonneg(d.stats[k])) &&
        d.activeSkillIds.every((id) => find(id)?.track === 'active'),
    )
  )
    fail();
  for (const sect of SECTS) {
    const tracks = { origin: 'origin', attack: 'active', defense: 'active', secret: 'passive' };
    for (const role of SECT_SIGNATURE_ROLES) {
      const entry = sect.signatureSkills[role];
      const skill = find(entry.skillId);
      if (!skill || skill.name !== entry.name || skill.track !== tracks[role]) fail();
    }
  }
  return deepFreeze(cfg);
}
export const SKILL_CONFIG = validateSkillsFile(file);
export const SKILLS = SKILL_CONFIG.skills;
export function getSkillConfig(id: string) {
  return SKILLS.find((s) => s.id === id);
}
export function getGearConfig(itemId: string) {
  return SKILL_CONFIG.gear.find((g) => g.itemId === itemId);
}

/** 返回独立的本场/展示定义；钩子可修改副本而不会污染冻结配置。 */
export function scaleSkillDefinition(skill: SkillDef, level: number): SkillDef {
  if (!Number.isSafeInteger(level) || level < 1 || level > SKILL_CONFIG.maxLevel)
    throw new Error('[skills] invalid level');
  const growth = 1 + (level - 1) * SKILL_CONFIG.levelEffectGrowth;
  return {
    ...skill,
    statBonuses: Object.fromEntries(
      Object.entries(skill.statBonuses).map(([k, v]) => [
        k,
        v! * (1 + (level - 1) * SKILL_CONFIG.levelStatGrowth),
      ]),
    ),
    damageCoefficient: skill.damageCoefficient * growth,
    shieldCoefficient: skill.shieldCoefficient * growth,
    spiritRestore: skill.spiritRestore * growth,
  };
}
