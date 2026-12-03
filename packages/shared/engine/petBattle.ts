import type { CombatUnit } from '../types/combat';
import type { DamageChannel } from './gongfaConfig';
import { PET_CONFIG, petSpecies } from './petConfig';
import { SKILL_CONFIG } from './skillConfig';

export type PetDamageComponents = Record<DamageChannel, number>;
export const petHitPositive = (raw: PetDamageComponents) => raw.physical > 0 || raw.magic > 0;

export class BattlePet {
  private health: number;
  private shield = 0;
  private snake = false;
  private peng = false;
  private actions = 0;
  private hits = 0;
  private healed = 0;
  private generatedShield = 0;
  private readonly initialMaxHealth: number;

  constructor(private readonly owner: CombatUnit, private readonly pet: NonNullable<CombatUnit['activePet']>) {
    this.initialMaxHealth = owner.stats.health;
    this.health = pet.stats.health;
  }

  snapshot() {
    return {petId: this.pet.petId, name: this.pet.name, health: this.health,
      maxHealth: this.pet.stats.health, shield: this.shield};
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

  receiveEnemyAction(raw: PetDamageComponents, log: (name: string, text: string) => void) {
    if (this.health <= 0 || !petHitPositive(raw) ||
        ++this.hits % PET_CONFIG.combat.enemyDirectActionSplashInterval !== 0) return;
    const {resistScale} = SKILL_CONFIG.battle;
    const ratio = PET_CONFIG.combat.splashRawRatioBp / 10000;
    const damage = Math.round(ratio * resistScale * (
      raw.physical / (resistScale + this.pet.stats.physicalResist) +
      raw.magic / (resistScale + this.pet.stats.magicResist)));
    const suffered = Math.min(damage, this.health);
    this.health -= suffered;
    log(this.pet.name, `灵兽承伤 ${suffered}。`);
    if (this.health !== 0) return;
    this.snake = this.peng = false;
    this.shield = 0;
    const aura = this.owner.petAura;
    if (aura) {
      this.owner.stats[aura.stat] = Math.max(0, this.owner.stats[aura.stat] - aura.delta);
      this.owner.health = Math.min(this.owner.health, this.owner.stats.health);
    }
    log(this.pet.name, '灵兽退战，专属光环和余效散去。');
  }

  assist(
    target: CombatUnit,
    hitAndCrit: (accuracy: number, crit: number) => {landed: boolean; critical: boolean},
    calculate: (channel: DamageChannel, base: number, critical: boolean) => number,
    hit: (damage: number, name: string, critical: boolean) => void,
    log: (name: string, text: string) => void,
  ) {
    if (this.health <= 0 || this.owner.health <= 0 || target.health <= 0 ||
        ++this.actions % PET_CONFIG.combat.ownerActionInterval !== 0) return;
    this.snake = this.peng = false;
    this.shield = 0;
    const {speciesId, name, stats} = this.pet;
    const profile = petSpecies(speciesId);
    const crit = stats.crit + (speciesId === 'tiger' ? 5 : 0);
    const roll = hitAndCrit(stats.accuracy, crit);
    if (roll.landed)
      hit(calculate(profile.damageChannel as DamageChannel,
        stats.attack * profile.damageCoefficientBp / 10000, roll.critical), name, roll.critical);
    else log(name, '灵兽助攻未命中。');
    if (target.health <= 0 || this.owner.health <= 0) return;
    if (speciesId === 'snake') {
      this.snake = true;
      log(name, '灵蛇蓄势，下一次主动伤害命中 +4 个百分点。');
    } else if (speciesId === 'peng') {
      this.peng = true;
      log(name, '云鹏护身，下一次直接仙伤减轻。');
    } else if (speciesId === 'ape') {
      const heal = Math.min(Math.round(this.initialMaxHealth * 2 / 100),
        this.owner.stats.health - this.owner.health, Math.floor(this.initialMaxHealth * 6 / 100) - this.healed);
      this.healed += heal;
      this.owner.health += heal;
      log(name, `灵兽助战，生命恢复 ${heal}。`);
    } else if (speciesId === 'turtle') {
      this.shield = Math.min(Math.round(this.initialMaxHealth * 3 / 100),
        Math.floor(this.initialMaxHealth * 9 / 100) - this.generatedShield);
      this.generatedShield += this.shield;
      log(name, `灵兽生成护盾 ${this.shield}。`);
    }
  }
}
