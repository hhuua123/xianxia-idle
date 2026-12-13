import type { CombatStats, CombatUnit } from '../types/combat';
import type { DamageChannel } from './gongfaConfig';
import { PET_CONFIG, petSpecies } from './petConfig';

export type PetDamageComponents = Record<DamageChannel, number>;
export const petHitPositive = (raw: PetDamageComponents) => raw.physical > 0 || raw.magic > 0;

/** 引擎内灵兽单位 ID：主人 ID 加固定后缀，保证同场唯一且可从战报回溯主人。 */
export const petUnitId = (ownerId: string) => `${ownerId}~pet`;

/** 由主人携带的 activePet 展开为独立参战单位。V3 使用独立神识与速度；V2 保留旧版速度跟随逻辑。 */
export function createPetCombatUnit(owner: CombatUnit): CombatUnit {
  const pet = owner.activePet!;
  const rule = PET_CONFIG.combat.independentAction;
  const stats: CombatStats = {
    health: pet.stats.health,
    attack: pet.stats.attack,
    spirit: pet.skillSpiritCost ? (pet.stats.spirit ?? 0) : 0,
    qiRecovery: pet.skillSpiritCost ? (pet.stats.qiRecovery ?? 0) : 0,
    physicalResist: pet.stats.physicalResist,
    magicResist: pet.stats.magicResist,
    crit: pet.stats.crit,
    accuracy: pet.stats.accuracy,
    critResist: pet.skillSpiritCost ? (pet.stats.critResist ?? 0) : rule.critResist,
    evade: pet.skillSpiritCost ? (pet.stats.evade ?? 0) : rule.evade,
    speed: pet.skillSpiritCost ? (pet.stats.speed ?? 0) : Math.round(owner.stats.speed * rule.speedOfOwnerBp / 10000),
  };
  return {
    id: petUnitId(owner.id),
    name: pet.name,
    kind: 'pet',
    petBond: { skillSpiritCost:pet.skillSpiritCost, ownerId: owner.id, petId: pet.petId, speciesId: pet.speciesId, ...(pet.bloodStage ? { bloodStage: pet.bloodStage } : {}) },
    stats,
    health: stats.health,
    spirit: stats.spirit,
    shield: 0,
    buffs: [],
    skillCursor: 0,
    skills: [],
  };
}

/** 灵兽每次独立出手的基础伤害（未计抗性、暴击与减伤）。 */
export function petStrikeBase(pet: CombatUnit) {
  const profile = petSpecies(pet.petBond!.speciesId);
  return pet.stats.attack * profile.damageCoefficientBp / 10000 *
    PET_CONFIG.combat.independentAction.damageScaleBp / 10000;
}

export const petStrikeCrit = (pet: CombatUnit) =>
  pet.stats.crit + (pet.petBond!.speciesId === 'tiger' ? 5 : 0);

/** 灵兽对主人的物种余效（蛇命中、鹏减伤、猿回血、龟护盾）与光环。生命由独立单位自己承担。 */
export class PetBondEffects {
  private shield = 0;
  private snake = false;
  private peng = false;
  private actions = 0;
  private sinceSkill = 1;
  private castV3 = false;
  prepareStrike(): boolean {
    const cost=this.pet.petBond?.skillSpiritCost;
    if(!cost)return false;
    this.sinceSkill++;
    this.castV3=this.actions>0&&this.sinceSkill>=2&&this.pet.spirit>=cost;
    if(this.castV3){this.pet.spirit-=cost;this.sinceSkill=0;}
    return this.castV3;
  }
  private healed = 0;
  private generatedShield = 0;
  private retired = false;
  private readonly initialMaxHealth: number;

  constructor(private readonly owner: CombatUnit, private readonly pet: CombatUnit) {
    this.initialMaxHealth = owner.stats.health;
  }

  get shieldValue() {
    return this.shield;
  }

  nextHitAccuracy() {
    const value = this.snake ? 4 : 0;
    this.snake = false;
    return value;
  }

  magicFactor(magicWeight: number) {
    if (!this.peng || magicWeight <= 0) return 1;
    this.peng = false;
    return 0.92;
  }

  absorbDamage(damage: number) {
    const amount = Math.min(this.shield, damage);
    this.shield -= amount;
    return amount;
  }

  /** 灵兽完成一次出手后调用；V3 仅付费神通触发余效；V2 保留旧版固定间隔。 */
  afterStrike(log: (text: string) => void, healingFactor = 1) {
    this.actions++;
    if (this.retired || this.pet.health <= 0 || this.owner.health <= 0 ||
        (this.pet.petBond?.skillSpiritCost ? !this.castV3 : this.actions % PET_CONFIG.combat.independentAction.effectEveryActions !== 0)) return;
    this.snake = this.peng = false;
    this.shield = 0;
    const speciesId = this.pet.petBond!.speciesId;
    if (speciesId === 'snake') {
      this.snake = true;
      log('灵蛇蓄势，主人下一次主动伤害命中 +4 个百分点。');
    } else if (speciesId === 'peng') {
      this.peng = true;
      log('云鹏护身，主人下一次直接仙伤减轻。');
    } else if (speciesId === 'ape') {
      const heal = Math.max(0, Math.min(Math.round(this.initialMaxHealth * 2 / 100 * healingFactor),
        this.owner.stats.health - this.owner.health, Math.floor(this.initialMaxHealth * 6 / 100) - this.healed));
      this.healed += heal;
      this.owner.health += heal;
      log(`灵兽护主，${this.owner.name}生命恢复 ${heal}。`);
    } else if (speciesId === 'turtle') {
      this.shield = Math.max(0, Math.min(Math.round(this.initialMaxHealth * 3 / 100),
        Math.floor(this.initialMaxHealth * 9 / 100) - this.generatedShield));
      this.generatedShield += this.shield;
      log(`灵兽护主，${this.owner.name}获得护盾 ${this.shield}。`);
    }
  }

  /** 灵兽倒下或随主人退场：余效清空、专属光环撤销。返回是否首次退场。 */
  retire() {
    if (this.retired) return false;
    this.retired = true;
    this.snake = this.peng = false;
    this.shield = 0;
    const aura = this.owner.petAura;
    if (aura) {
      this.owner.stats[aura.stat] = Math.max(0, this.owner.stats[aura.stat] - aura.delta);
      this.owner.health = Math.min(this.owner.health, this.owner.stats.health);
    }
    return true;
  }
}
