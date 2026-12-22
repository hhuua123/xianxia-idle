import { soulBonuses } from './soulSand';
import { injuryMs, SPIRIT_POOL } from './spiritEyeRules';
import {soulBonus,soulBuffs} from './soulEffects';
import {gearResonance} from '../config/enhancement';
import {gardenBathStats,treeBonus} from './gardenEffects';
import { puppetUnits } from '../types/puppet';
import {puppetRules, puppetCapacity, puppetStage, puppetPartTarget} from '../config/puppet';
import { activeArtifact, artifactBonuses, getArtifactBuild } from './artifactRules';
import { petV3OwnerBonuses } from './petV3';
import { systemStatBonuses } from './systemEffects';
import { alchemyBonuses } from './alchemy';
import { getActivePet, getPetAura, getPetBattleInput } from './petStats';
import { BATTLE_FORMATIONS } from './battleFormations';
import { battlePortraitPath } from './portraits';
import { QI_ECONOMY } from './qiConfig';
import { getRealmBaseAttributes } from './attributeConfig';
import { validCultivationRealm } from './cultivationMoney';
import { enhancementMultiplier } from './craftingConfig';
import type { PlayerState } from '../types/player';
import {
  COMBAT_STAT_IDS,
  type CombatStats,
  type CombatStatId,
  type StatBonuses,
  type CombatUnit,
} from '../types/combat';
import { SKILL_CONFIG, getSkillConfig, getGearConfig } from './skillConfig';
import { getSpiritResonance } from './spiritRoot';
import { getLearnedGongfa, canEquipGongfa } from './skill';
import { SKILL_SYSTEM_VERSION } from './gongfaConfig';
export type StatSourceKind = 'realm' | 'root' | 'gear' | 'gearResonance' | 'origin' | 'attack' | 'passive' | 'artifact' | 'collection' | 'garden' | 'alchemy' | 'pet' | 'system' | 'multiplier';
export interface StatSourceStep {
  kind: StatSourceKind;
  sourceId: string;
  operation: 'base' | 'add' | 'multiply';
  raw: number;
  factor: number;
  before: number;
  after: number;
  resonanceFactor?: number;
  relativeBonusBp?: number;
  decayFactor?: number;
  injuryFactor?: number;
  gear?: { component: 'base' | 'enhancement'; itemId: string; instanceId: number; enhanceLevel: number };
}
type StatsResult = CombatStats & { power: number; decaying: boolean };

/** 同一装备数值供结算、来源和预览读取。 */
export function getEquipmentStatContribution(itemId: string, enhanceLevel: number, rolls?: import('../types/player').InventoryEntry['forgedRolls'], mix?:number[]) {
  const configured = getGearConfig(itemId)?.statBonuses;
  const base = configured && Object.fromEntries(Object.entries(configured).map(([id,n])=>[id,n*((rolls?.[id as CombatStatId]??10000)/10000)])) as StatBonuses | undefined;
  if (!base) throw new RangeError(`Unknown equipment ${itemId}`);
  if (mix) {
    const bonuses = soulBonuses(mix);
    for (const id of COMBAT_STAT_IDS) if (bonuses[id]) base[id]=(base[id]??0)+bonuses[id]!;
  }
  const factor = enhancementMultiplier(enhanceLevel) - 1;
  const enhancement: StatBonuses = {};
  const total: StatBonuses = {};
  for (const id of COMBAT_STAT_IDS) {
    const value = base[id];
    if (value === undefined) continue;
    const increment = value * factor;
    enhancement[id] = increment;
    total[id] = value + increment;
  }
  return { base, enhancement, total };
}

function calculateCombatStats(state: PlayerState, record?: (key: CombatStatId, step: StatSourceStep) => void, includePet = true): StatsResult {
  const { realm } = state;
  // 历史成长规则允许教学层数。对应期仍使用同一个静态教学节点。
  const historicalTeaching = state.cultivationRulesVersion !== 2 &&
    (realm.realmId === 'mortal' || realm.realmId === 'body') && validCultivationRealm(state);
  const base = getRealmBaseAttributes(historicalTeaching ? { ...realm, layer: 1 } : realm);
  const result = { ...base };
  for (const key of COMBAT_STAT_IDS)
    record?.(key, { kind: 'realm', sourceId: realm.realmId, operation: 'base', raw: base[key], factor: 1, before: 0, after: base[key] });

  const add = (kind: StatSourceKind, sourceId: string, bonus: StatBonuses, factor: number, gear?: StatSourceStep['gear']) => {
    for (const key of COMBAT_STAT_IDS) {
      const before = result[key];
      const raw = bonus[key] ?? 0;
      const amount = raw * factor;
      result[key] += amount;
      if (amount !== 0) record?.(key, { kind, sourceId, operation: 'add', raw, factor, before, after: result[key], gear });
    }
  };
  if(state.estate?.garden) add('garden','bath',gardenBathStats(state),1);
  add('alchemy', 'pill_nourishment', alchemyBonuses(state), 1);
  if (!state.qiEconomyRulesVersion) {
    for (const [element, stage] of Object.entries(state.spiritRoots.stages))
      add('root', element, SKILL_CONFIG.rootPerStage[element], stage);
  }
  const gearBase = {health:0, attack:0};
  for (const [slot, gear] of Object.entries(state.equipmentSlots))
    if (gear) {
      const contribution = getEquipmentStatContribution(gear.itemId, gear.enhanceLevel, gear.forgedRolls, gear.soulMix);
      gearBase.health += contribution.base.health ?? 0;
      gearBase.attack += contribution.base.attack ?? 0;
      const { itemId, instanceId, enhanceLevel } = gear;
      add('gear', slot, contribution.base, 1, { component: 'base', itemId, instanceId, enhanceLevel });
      add('gear', slot, contribution.enhancement, 1, { component: 'enhancement', itemId, instanceId, enhanceLevel });
    }
  const resonance = gearResonance(state);
  if (resonance.bonus) add('gearResonance', 'sixGear', gearBase, resonance.bonus/100);
  const skills = [
    { id: state.skills.originSkillId, kind: 'origin' as const },
    ...[...state.skills.activeSkillIds].sort().map((id) => ({ id, kind: 'attack' as const })),
    ...[...state.skills.passiveSkillIds].sort().map((id) => ({ id, kind: 'passive' as const })),
  ];
  const v1 = state.skillSystemVersion === SKILL_SYSTEM_VERSION;
  for (const { id, kind } of skills) {
    if (!id) continue;
    if (v1) {
      if (!canEquipGongfa(state, id, kind === 'passive' ? 'defense' : kind)) continue;
      const { row, form } = getLearnedGongfa(state, id)!;
      add(kind, id, form.effect?.kind === 'constant_evade' ? { ...row.flatStats, evade: row.effectValues?.pp } : row.flatStats, 1);
    } else if (kind !== 'attack') {
      const learned = state.skills.learned[id], cfg = getSkillConfig(id);
      if (learned && cfg)
        add(kind, id, cfg.statBonuses, 1 + (learned.level - 1) * SKILL_CONFIG.levelStatGrowth);
    }
  }
  for (const [stat, value] of Object.entries(systemStatBonuses(state)))
    if (value) add('system', stat, { [stat]: value }, 1);
  const activePet = includePet ? getActivePet(state) : undefined;
  const aura = getPetAura(activePet);
  let originPercent: { id: string; stat: CombatStatId; pp: number } | undefined;
  if (v1) {
    const id = state.skills.originSkillId;
    const percent = id && canEquipGongfa(state, id, 'origin') && getLearnedGongfa(state, id)?.row.originPercent;
    if (id && percent) originPercent = { id, ...percent };
  }
  const fixedPetBasis = aura?.percent ? result[aura.stat] : 0;
  if (originPercent && !state.qiEconomyRulesVersion) {
    const {id, stat, pp} = originPercent;
    const before = result[stat], factor = 1 + pp / 100;
    result[stat] *= factor;
    record?.(stat, { kind: 'origin', sourceId: id, operation: 'multiply', raw: pp,
      factor, before, after: result[stat] });
  }
  if (state.qiEconomyRulesVersion) {
    for (const element of Object.keys(QI_ECONOMY.rootAttributes) as (keyof typeof QI_ECONOMY.rootAttributes)[]) {
      const rootBp = QI_ECONOMY.rootStages[state.spiritRoots.stages[element]].bonusBp;
      for (const name of QI_ECONOMY.rootAttributes[element]) {
        const stat = name as CombatStatId;
        const fixed = result[stat];
        const origin = originPercent?.stat === stat ? originPercent : undefined;
        const rootGain = fixed * rootBp / 10_000;
        const originGain = fixed * (origin?.pp ?? 0) / 100;
        if (rootBp) record?.(stat, { kind: 'root', sourceId: element, operation: 'add', raw: fixed,
          factor: rootBp / 10_000, relativeBonusBp: rootBp, before: fixed, after: fixed + rootGain });
        if (origin) record?.(stat, { kind: 'origin', sourceId: origin.id, operation: 'add', raw: fixed,
          factor: origin.pp / 100, relativeBonusBp: origin.pp * 100, before: fixed + rootGain, after: fixed + rootGain + originGain });
        result[stat] = fixed + rootGain + originGain;
      }
    }
  }
  if (activePet && aura) {
    const raw = aura.percent ? fixedPetBasis : aura.value;
    const factor = aura.percent ? aura.value / 100 : 1;
    add('pet', String(activePet.petId), {[aura.stat]: raw}, factor);
  }
  if(includePet && state.pets?.rulesVersion===3){
    const bonuses=petV3OwnerBonuses(state.pets.owned.flatMap(p=>p.v3?[{speciesId:p.speciesId,progress:p.v3}]:[]));
    for(const key of COMBAT_STAT_IDS)if(bonuses[key])add('pet','royal-contracts',{[key]:result[key]},bonuses[key]);
  }
  const artifact=activeArtifact(state);
  if(artifact&&getArtifactBuild(state)){
    const bonus=artifactBonuses(artifact,base,result);
    for(const [source,values] of Object.entries(bonus))add('artifact',source,values,1);
  }
  const life = treeBonus(state,'life');
  if(life) add('garden','life',{health:result.health},life/100);
  const buffs=soulBuffs(state.estate?.soul);
  if(state.estate?.soul)add('collection','万宝仙鉴',Object.fromEntries(COMBAT_STAT_IDS.map(k=>[k,buffs[k as keyof typeof buffs]??0])),1);
  const decaying = state.age >= state.lifespan.base + state.lifespan.bonusYears;
  const resonanceFactor = state.qiEconomyRulesVersion ? 1 : 1 + (getSpiritResonance(state)?.bonusRate ?? 0);
  const decayFactor = decaying ? SKILL_CONFIG.decayRate : 1;
  const injuryFactor = injuryMs(state) ? (100 - SPIRIT_POOL.injuryPenalty) / 100 : 1;
  const multiplier = resonanceFactor * decayFactor * injuryFactor;
  for (const key of COMBAT_STAT_IDS) {
    const before = result[key];
    result[key] = artifact ? Math.round(before * multiplier * 1e6) / 1e6 : before * multiplier;
    if (artifact || injuryFactor !== 1 || resonanceFactor !== 1 || decayFactor !== 1) record?.(key, {
      kind: 'multiplier', sourceId: 'final', operation: 'multiply', raw: before,
      factor: multiplier, before, after: result[key], resonanceFactor, decayFactor, ...(injuryFactor !== 1 && {injuryFactor}),
    });
  }
  const power = SKILL_CONFIG.statMeta.reduce((sum, m) => sum + result[m.id] * m.weight, 0);
  return { ...result, power: Math.round(power), decaying };
}

export function computeCombatStats(state: PlayerState): StatsResult {
  return calculateCombatStats(state);
}

export function computeCombatStatsWithBreakdown(state: PlayerState, attribute: CombatStatId) {
  const steps: StatSourceStep[] = [];
  const stats = calculateCombatStats(state, (key, step) => {
    if (key === attribute) steps.push(step);
  });
  return { stats, steps };
}
/** 配置保证叠加后的年修为为整数，保持既有逐秒/分批结算契约。一重不改变 Phase 1 基线。 */
export function getOriginCultivationMultiplier(state: PlayerState) {
  const id = state.skills.originSkillId,
    level = state.skillSystemVersion === SKILL_SYSTEM_VERSION
      ? state.gongfaMigration?.legacyOriginLevel : id && state.skills.learned[id]?.level;
  return level
    ? 1 +
        ((level - 1) * SKILL_CONFIG.originEfficiencyNumerator) /
          SKILL_CONFIG.originEfficiencyDenominator
    : 1;
}
export const PLAYER_COMBAT_PLACEHOLDER = '无名散修';

export function createPlayerCombatUnit(state: PlayerState): CombatUnit {
  const { power: _power, decaying: _decaying, ...stats } = computeCombatStats(state);
  const artifact = getArtifactBuild(state);
  const pet = getActivePet(state);
  const aura = getPetAura(pet);
  const auraDelta = aura ? stats[aura.stat] - calculateCombatStats(state, undefined, false)[aura.stat] : 0;
  return {
    id: 'player',
    ...(artifact ? {artifact} : {}),
    ...(state.petSystemVersion === 2 ? {
      petSystemVersion: 2 as const,
      ...(pet ? {activePet: getPetBattleInput(pet,artifact,treeBonus(state,'vine'),soulBonus(state,'beastHP'),soulBonus(state,'beastAtk')), ...(aura ? {petAura: {stat: aura.stat, delta: auraDelta}} : {})} : {}),
    } : { companions: state.companions.activeIds.map((id) => ({
      ...state.companions.owned.find((c) => c.id === id)!,
    })) }),
    name: PLAYER_COMBAT_PLACEHOLDER,
    cultivatorRealm: state.realm.realmId,
    portrait: battlePortraitPath(BATTLE_FORMATIONS.playerPortrait),
    stats,
    skills: state.skills.activeSkillIds.map((skillId) => ({
      skillId,
      level: state.skills.learned[skillId].level,
      ...(state.skillSystemVersion === SKILL_SYSTEM_VERSION
        ? { manualTier: state.skills.learned[skillId].manualTier } : {}),
    })),
    ...(state.skillSystemVersion === SKILL_SYSTEM_VERSION ? {
      skillSystemVersion: SKILL_SYSTEM_VERSION,
      defenses: [...state.skills.passiveSkillIds].sort().map((skillId) => ({
        skillId, level: state.skills.learned[skillId].level, manualTier: state.skills.learned[skillId].manualTier,
      })),
    } : {}),
    health: stats.health,
    spirit: stats.spirit,
    shield: 0,
    buffs: [],
    skillCursor: 0,
  };
}

export function puppetCombatUnit(grade:number,slot=1,ownerRealm?:PlayerState['realm']['realmId'],parts?:readonly number[]):CombatUnit {
  if(!Number.isInteger(grade)||grade<1||grade>puppetRules.grades.length)throw new RangeError("invalid puppet grade");
  const effective = ownerRealm ? Math.min(grade, Math.max(1, puppetCapacity(ownerRealm))) : grade;
  const id=(['foundation','jindan','yuanying'] as const)[effective-1];
  // 驾驭受限时按主人境界后期上限折算，避免突破后战力反降。
  const levels = grade > effective ? [puppetPartTarget(effective).level] : parts ?? [puppetRules.grades[grade - 1].level];
  const {periodIndex, layer} = puppetStage(effective, levels);
  const stats = {...(id ? getRealmBaseAttributes({realmId:id,periodIndex,layer}) : puppetRules.huashen)};
  if (!id) {
    // 当前角色表止于元婴。化神沿用既有首级锚点和元婴对应阶段的属性倍率。
    const first = getRealmBaseAttributes({realmId:'yuanying',periodIndex:0,layer:1});
    const current = getRealmBaseAttributes({realmId:'yuanying',periodIndex,layer});
    for (const key of Object.keys(stats) as (keyof typeof stats)[]) {
      if (first[key] && current[key] !== first[key])
        stats[key] = Math.round(stats[key] * current[key] / first[key] * 1e6) / 1e6;
    }
  }
  if (grade > effective) {
    const factor = 1 + (grade-effective)*puppetRules.excessGradeBp/10000;
    stats.health = Math.round(stats.health*factor*1e6)/1e6;
    stats.attack = Math.round(stats.attack*factor*1e6)/1e6;
  }
  const seat=puppetRules.seats[slot-1];
  if(!seat)throw new RangeError('invalid puppet slot');
  return {id:slot===1?'artisan':'artisan-'+slot,name:'营造傀儡·'+seat.name,kind:'puppet',portrait:'/assets/puppet/grade-'+grade+'.svg',
    stats,health:stats.health,spirit:stats.spirit,shield:0,buffs:[],skillCursor:0,skills:[]};
}
export function createPlayerTeam(state:PlayerState,player=createPlayerCombatUnit(state)):CombatUnit[]{
  const team=[player];
  puppetUnits(state.estate?.puppet).forEach(({grade,duty,parts,name},i)=>{
    if (grade && duty.kind==='battle') team.push({...puppetCombatUnit(grade,i+1,state.realm.realmId,parts), ...(name && {name})});
  });
  return team;
}
