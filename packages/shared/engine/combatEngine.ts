import { realmPressure } from '../config/balanceV021.json';
import { REALMS } from './config';
import {MIFA} from './mifaRules';
import { ArtifactCombat, artifactCriticalBonus, artifactHealingFactor, artifactPenetration, validCombatArtifact } from './artifactCombat';
import { createPetCombatUnit, PetBondEffects, petStrikeBase, petStrikeCrit, type PetDamageComponents } from './petBattle';
import { battlePortraitPath } from './portraits';
import { isMonsterId } from './bestiary';
import { MonsterBattle } from './monsterAbilities';
import { PET_CONFIG, petSpecies } from './petConfig';
import { PET_SPECIES } from '../types/pet';
import { CRAFTING_CONFIG, getCompanionDef } from './craftingConfig';
import type {
  CombatUnit,
  CombatRuleHook,
  CombatContext,
  BattleSeed,
  BattleResult,
  BattleLog,
  BattleRosterEntry,
  BattleSide,
  UnitSnapshot,
  SkillDef,
  CombatBuffId,
  CombatStatId,
  TrainingDummy,
} from '../types/combat';
import { COMBAT_STAT_IDS, TEAM_BATTLE_MAX_PER_SIDE, TEAM_BATTLE_VERSION } from '../types/combat';
import { getLegacySkillConfig, SKILL_CONFIG, scaleSkillDefinition } from './skillConfig';
import { isValidRngKeyPart, keyedUniform } from './prng';
import { GONGFA_RULES, getGongfaLevel, SKILL_SYSTEM_VERSION, type DamageChannel } from './gongfaConfig';
import { GongfaBattle } from './gongfaBattle';
import enemyAdaptation from '../config/gongfa/enemy_skill_adaptation_v1.json';

const ironShell = enemyAdaptation.rows[0];
function resolveLegacySkill(unit: CombatUnit, slot: number, skillId: string) {
  const skill = getLegacySkillConfig(skillId)!;
  if (unit.legacyEnemyId === ironShell.enemyId && slot === ironShell.originalSkillIndex &&
      skillId === ironShell.originalSkillId)
    return { ...skill, id: ironShell.newLegacySkillId,
      shieldCoefficient: ironShell.changes.shieldCoefficient.new,
      defenseReduction: ironShell.changes.defenseReduction.new };
  return skill;
}

function copyUnit(unit: CombatUnit): CombatUnit {
  const modern = unit?.skillSystemVersion === SKILL_SYSTEM_VERSION;
  const validGongfaSlots = (slots: CombatUnit['skills'], kind: 'attack' | 'defense', limit: number) =>
    Array.isArray(slots) && slots.length <= limit && new Set(slots.map((s) => s.skillId)).size === slots.length &&
    slots.every((s) => s.manualTier && getGongfaLevel(s.skillId, s.manualTier, s.level)?.skill.category === kind);
  if (
    !unit ||
    !unit.id ||
    !unit.name ||
    !unit.stats ||
    (unit.artifact !== undefined && !validCombatArtifact(unit.artifact)) ||
    (unit.kind !== undefined && !['cultivator', 'pet', 'monster', 'puppet'].includes(unit.kind)) ||
    (unit.portrait !== undefined && (typeof unit.portrait !== 'string' || unit.portrait.length > 200)) ||
    (unit.monsterId !== undefined && !isMonsterId(unit.monsterId)) ||
    (unit.monsterSkillVersion !== undefined && (unit.monsterSkillVersion !== 1 || !isMonsterId(unit.monsterId) || modern || !!unit.petBond)) ||
    (unit.monsterTier !== undefined && (!unit.monsterSkillVersion || !['normal','elite','boss'].includes(unit.monsterTier))) ||
    (unit.petSystemVersion !== undefined && unit.petSystemVersion !== 2) ||
    (unit.petSystemVersion === 2 && (unit.companions?.length ?? 0) > 0) ||
    (!!unit.petAura && (!unit.activePet || !COMBAT_STAT_IDS.includes(unit.petAura.stat) ||
      !Number.isFinite(unit.petAura.delta) || unit.petAura.delta < 0 || unit.petAura.delta >= unit.stats[unit.petAura.stat])) ||
    (!!unit.activePet && (unit.petSystemVersion !== 2 ||
      !PET_SPECIES.includes(unit.activePet.speciesId) ||
      (unit.activePet.bloodStage !== undefined && ![1, 2, 3, 4].includes(unit.activePet.bloodStage)) ||
      !Number.isSafeInteger(unit.activePet.petId) || unit.activePet.petId < 1 ||
      !Number.isFinite(unit.activePet.stats.health) || unit.activePet.stats.health <= 0 ||
      !Object.values(unit.activePet.stats).every(n => Number.isFinite(n) && n >= 0 && n <= 1e12))) ||
    (unit.companions !== undefined &&
      (!Array.isArray(unit.companions) ||
        unit.companions.length > 2 ||
        new Set(unit.companions.map((c) => c.id)).size !== unit.companions.length ||
        unit.companions.some(
          (c) =>
            !getCompanionDef(c.id) ||
            !Number.isSafeInteger(c.level) ||
            c.level < 1 ||
            c.level > CRAFTING_CONFIG.companionExperienceThresholds.length ||
            !Number.isSafeInteger(c.friendship) ||
            c.friendship < 0 ||
            c.friendship > CRAFTING_CONFIG.friendshipMax,
        ))) ||
    !COMBAT_STAT_IDS.every(
      (k) => Number.isFinite(unit.stats[k]) && unit.stats[k] >= 0 && unit.stats[k] <= 1e12,
    ) ||
    unit.stats.health <= 0 ||
    !Array.isArray(unit.skills) ||
    (modern
      ? !validGongfaSlots(unit.skills, 'attack', GONGFA_RULES.capacities.jindan.attack) ||
        !validGongfaSlots(unit.defenses ?? [], 'defense', GONGFA_RULES.capacities.jindan.defense) || !!unit.legacyEnemyId
      : unit.skillSystemVersion !== undefined || unit.defenses !== undefined ||
        unit.skills.length > Math.max(...Object.values(SKILL_CONFIG.capacity).map((c) => c.active)) ||
        unit.skills.some((s) =>
        s.manualTier !== undefined || getLegacySkillConfig(s.skillId)?.track !== 'active' ||
        !Number.isSafeInteger(s.level) ||
        s.level < 1 ||
        s.level > SKILL_CONFIG.maxLevel,
        )) ||
    !Number.isFinite(unit.health) ||
    unit.health < 0 ||
    unit.health > unit.stats.health ||
    !Number.isFinite(unit.spirit) ||
    unit.spirit < 0 ||
    unit.spirit > unit.stats.spirit ||
    !Number.isFinite(unit.shield) ||
    unit.shield < 0 ||
    !Number.isSafeInteger(unit.skillCursor) ||
    unit.skillCursor < 0 ||
    !Array.isArray(unit.buffs) ||
    unit.buffs.some(
      (b) =>
        !Object.keys(SKILL_CONFIG.buffNames).includes(b.id) ||
        !Number.isSafeInteger(b.remainingTurns) ||
        b.remainingTurns < 1,
    )
  )
    throw new Error('[combat] invalid unit');
  return {
    ...unit,
    stats: { ...unit.stats },
    ...(unit.artifact ? {artifact: {...unit.artifact, runes:unit.artifact.runes.map(r=>({...r}))}} : {}),
    activePet: unit.activePet && {...unit.activePet, stats: {...unit.activePet.stats}},
    petAura: unit.petAura && {...unit.petAura},
    companions: unit.companions?.map((c) => ({ ...c })),
    skills: unit.skills.map((s) => ({ ...s })),
    defenses: unit.defenses?.map((s) => ({ ...s })),
    buffs: unit.buffs.map((b) => ({ ...b })),
  };
}
export function createDummyCombatUnit(dummy: Pick<TrainingDummy, 'name' | 'stats' | 'activeSkillIds'> & { portrait?: string }): CombatUnit {
  return {
    id: 'enemy',
    name: dummy.name,
    ...(dummy.portrait ? { portrait: battlePortraitPath(dummy.portrait) } : {}),
    stats: { ...dummy.stats },
    health: dummy.stats.health,
    spirit: dummy.stats.spirit,
    shield: 0,
    buffs: [],
    skillCursor: 0,
    skills: dummy.activeSkillIds.map((skillId) => ({ skillId, level: 1 })),
  };
}
export interface CombatOptions {
  cloudDevour?: boolean;
  mifaGuard?:'pine'|'lotus';
  recordCastDetails?: boolean;
  /** Projection, tower and inner demon encounters remain PvE. */
  artifactMode?: 'pve' | 'pvp' | 'disabled';
}
export interface TeamBattleInput {
  /** 我方 1–6 名（灵兽由携带者的 activePet 自动展开，计入人数）。首位为兼容旧判定的“玩家”。 */
  allies: CombatUnit[];
  /** 敌方 1–6 名。首位为兼容旧判定的“敌人”。 */
  enemies: CombatUnit[];
}
/** 纯函数：只修改深拷贝的 ctx。单挑为双主体战斗的兼容入口。 */
export function runBattle(
  playerUnit: CombatUnit,
  enemyUnit: CombatUnit,
  seed: BattleSeed,
  hooks: CombatRuleHook[] = [],
  options: CombatOptions = {},
): BattleResult {
  return runTeamBattle({ allies: [playerUnit], enemies: [enemyUnit] }, seed, hooks, options);
}
/** 纯函数：1–6 人/侧队伍战斗。
 * - 每回合开始按有效速度从高到低锁定全场出手顺序；同速我方在前，再按阵位。
 * - 每个单位出手时对存活敌方单位做种子随机选择；只有一名候选时不消耗随机数（单挑与旧结果一致）。
 * - 护盾/防御等“按对方行动机会”计时的效果，对方阵营在每回合首次有人行动时计一次。
 * - 灵兽由主人 activePet 展开为独立单位，按速度出手、可被攻击；主人倒下时灵兽退场。 */
export function runTeamBattle(
  input: TeamBattleInput,
  seed: BattleSeed,
  hooks: CombatRuleHook[] = [],
  options: CombatOptions = {},
): BattleResult {
  if (!seed || !isValidRngKeyPart(seed.keyLow) || !isValidRngKeyPart(seed.keyHigh))
    throw new Error('[combat] invalid seed');
  if (!input || !Array.isArray(input.allies) || !Array.isArray(input.enemies) ||
      !input.allies.length || !input.enemies.length)
    throw new Error('[combat] invalid teams');
  const rule = SKILL_CONFIG.battle;
  const expand = (units: CombatUnit[]) => units.flatMap((source) => {
    if (source?.petBond) throw new Error('[combat] invalid unit');
    const unit = copyUnit(source);
    if (options.artifactMode === 'disabled') delete unit.artifact;
    return unit.activePet ? [unit, createPetCombatUnit(unit)] : [unit];
  });
  const allies = expand(input.allies), enemies = expand(input.enemies);
  if (allies.length > TEAM_BATTLE_MAX_PER_SIDE || enemies.length > TEAM_BATTLE_MAX_PER_SIDE)
    throw new Error('[combat] team too large');
  const units = [...allies, ...enemies];
  if (new Set(units.map((u) => u.id)).size !== units.length) throw new Error('[combat] duplicate unit ids');
  const player = allies[0], enemy = enemies[0];
  // 只对阵首的真实修士生效。复制体、同境大比和地图队伍不重复叠加。
  if (player.cultivatorRealm && enemy.cultivatorRealm && player.cultivatorRealm !== enemy.cultivatorRealm) {
    const a = REALMS.findIndex(r => r.id === player.cultivatorRealm);
    const b = REALMS.findIndex(r => r.id === enemy.cultivatorRealm);
    if (a < 0 || b < 0) throw new Error('[combat] invalid realm');
    const [higher, lower] = a > b ? [player, enemy] : [enemy, player];
    higher.stats.attack *= realmPressure.higherAttackBp / 10000;
    lower.stats.attack *= realmPressure.lowerAttackBp / 10000;
    if (higher.petAura?.stat === 'attack') higher.petAura = {...higher.petAura, delta: higher.petAura.delta * realmPressure.higherAttackBp / 10000};
    if (lower.petAura?.stat === 'attack') lower.petAura = {...lower.petAura, delta: lower.petAura.delta * realmPressure.lowerAttackBp / 10000};
  }
  const sides = new Map<string, BattleSide>(units.map((u) => [u.id, allies.includes(u) ? 'ally' : 'enemy']));
  const slots = new Map<CombatUnit, number>(units.map((u) => [u, (allies.includes(u) ? allies : enemies).indexOf(u) + 1]));
  const team = (side: BattleSide) => (side === 'ally' ? allies : enemies);
  const opponents = (u: CombatUnit) => team(sides.get(u.id) === 'ally' ? 'enemy' : 'ally');
  const living = (list: readonly CombatUnit[]) => list.filter((u) => u.health > 0);
  const multi = units.length > 2;
  const roster: BattleRosterEntry[] = units.map((u) => ({
    id: u.id,
    name: u.name,
    side: sides.get(u.id)!,
    slot: slots.get(u)!,
    kind: u.kind ?? (u.petBond ? 'pet' : 'cultivator'),
    speed: u.stats.speed,
    maxHealth: u.stats.health,
    maxSpirit: u.stats.spirit,
    ...(u.petBond ? { ownerId: u.petBond.ownerId, petId: u.petBond.petId, speciesId: u.petBond.speciesId } : {}),
    ...(u.petBond?.bloodStage ? { bloodStage: u.petBond.bloodStage } : {}),
    ...(u.portrait ? { portrait: u.portrait } : {}),
    ...(u.monsterId ? { monsterId: u.monsterId } : {}),
    ...(u.monsterSkillVersion?{monsterSkillVersion:u.monsterSkillVersion,monsterTier:u.monsterTier}:{}),
  }));
  const turnOrders: string[][] = [];
  let nonce = 0;
  let gongfa: GongfaBattle | undefined;
  let monsters: MonsterBattle | undefined;
  let artifacts: ArtifactCombat | undefined;
  const stat = (u:CombatUnit,key:CombatStatId) => {
    const value = monsters?.stat(u,key) ?? u.stats[key];
    return artifacts?.stat(u,key,value) ?? value;
  };
  const bonds = new Map<CombatUnit, PetBondEffects>();
  const petOwner = new Map<CombatUnit, CombatUnit>();
  for (const pet of units) if (pet.petBond) petOwner.set(pet, units.find((u) => u.id === pet.petBond!.ownerId)!);
  const ctx: CombatContext = {
    turn: 0,
    player,
    enemy,
    allies,
    enemies,
    logs: [],
    random: () => keyedUniform(seed.keyLow, seed.keyHigh, nonce++),
  };
  const snapshot = (u: CombatUnit): UnitSnapshot => ({
    id: u.id,
    name: u.name,
    health: u.health,
    spirit: u.spirit,
    maxHealth: u.stats.health,
    maxSpirit: u.stats.spirit,
    shield: u.shield + (bonds.get(u)?.shieldValue ?? 0) + (monsters?.shieldValue(u)??0) + (artifacts?.shieldValue(u)??0),
    ...artifacts?.snapshot(u),
    buffs: u.buffs.map((b) => ({ ...b })),
    ...(gongfa ? { gongfa: gongfa.snapshot(u) } : {}),
    ...(monsters ? { monster: monsters.snapshot(u) } : {}),
  });
  const stamp = (frame: BattleLog) => {
    frame.player = snapshot(player);
    frame.enemy = snapshot(enemy);
    if (multi) frame.units = units.map(snapshot);
  };
  const log = (
    actor: string,
    skillName: string,
    text: string,
    kind: BattleLog['kind'],
    cast?: BattleLog['cast'],
    origin?: BattleLog['origin'],
    mitigation?: BattleLog['mitigation'],
    target?: string,
  ) => {
    const frame = {
      round: ctx.turn,
      actor,
      skillName,
      text,
      kind,
      ...(target ? { target } : {}),
      ...(cast ? { cast } : {}),
      ...(origin ? { origin } : {}),
      ...(mitigation ? { mitigation } : {}),
    } as BattleLog;
    stamp(frame);
    ctx.logs.push(frame);
  };
  const has = (u: CombatUnit, id: CombatBuffId) =>
    u.buffs.some((b) => b.id === id && b.remainingTurns > 0);
  const buff = (u: CombatUnit, id: CombatBuffId, duration: number, source?: SkillDef) => {
    u.buffs = u.buffs.filter((b) => b.id !== id);
    u.buffs.push({ id, remainingTurns: duration, appliedTurn: ctx.turn,
      ...(gongfa && source ? { sourceSkillId: source.id } : {}),
      ...(id === 'defense' && source?.defenseReduction !== undefined ? { defenseReduction: source.defenseReduction } : {}),
    });
    artifacts?.markEffect(u.buffs.at(-1)!);
  };
  const legacyDefenseFactor = (unit: CombatUnit) => {
    const defense = unit.buffs.find((b) => b.id === 'defense');
    return defense ? 1 - (defense.defenseReduction ?? rule.defenseBuffReduction) : 1;
  };
  const sanitize = () => {
    for (const u of units) {
      if (
        !COMBAT_STAT_IDS.every(
          (k) => Number.isFinite(u.stats[k]) && u.stats[k] >= 0 && u.stats[k] <= 1e12,
        ) ||
        u.stats.health <= 0 ||
        ![u.health, u.spirit, u.shield].every(Number.isFinite)
      )
        throw new Error('[combat] invalid hook result');
      u.health = Math.max(0, Math.min(u.stats.health, u.health));
      u.spirit = Math.max(0, Math.min(u.stats.spirit, u.spirit));
      u.shield = Math.max(0, u.shield);
    }
  };
  const tickBuffs = (
    unit: CombatUnit,
    shouldTick: (b: CombatUnit['buffs'][number]) => boolean,
  ) => {
    for (const b of unit.buffs) if (shouldTick(b)) b.remainingTurns--;
    if (unit.buffs.some((b) => b.id === 'shield' && b.remainingTurns <= 0)) unit.shield = 0;
    unit.buffs = unit.buffs.filter((b) => b.remainingTurns > 0);
  };
  /** 灵兽倒下撤销光环；主人倒下时灵兽随之退场。可重复调用。 */
  const settleFalls = () => {
    for (const [pet, owner] of petOwner) {
      const bond = bonds.get(owner);
      if (!bond) continue;
      if (pet.health <= 0 && bond.retire())
        log(pet.id, pet.name, '灵兽退战，专属光环和余效散去。', 'companion', undefined, 'companion', undefined, pet.id);
      else if (owner.health <= 0 && pet.health > 0 && PET_CONFIG.combat.independentAction.retreatWhenOwnerFalls) {
        pet.health = 0;
        pet.shield = 0;
        bond.retire();
        log(pet.id, pet.name, '主人倒下，灵兽护主退场。', 'companion', undefined, 'companion', undefined, pet.id);
      }
    }
  };
  /** 种子随机选择存活敌方单位；仅一名候选时不消耗随机数。 */
  const pickTarget = (actor: CombatUnit) => {
    const candidates = living(opponents(actor));
    if (candidates.length <= 1) return candidates[0];
    return candidates[Math.min(candidates.length - 1, Math.floor(ctx.random() * candidates.length))];
  };
  /** 防御/护盾按对方阵营的行动机会计时（每回合首次行动计一次），先后手变换也不提前失去保护。
   * 眩晕按受控者行动计时；破甲只在后续进攻机会结算后扣减。
   * 攻击增益只消耗行动开始时已存在的实例，
   * 本次施放/刷新的自身增益不扣次数。加速在下次先手比较真实使用后单独计时。 */
  const finishAction = (actor: CombatUnit, atStart: readonly CombatUnit['buffs'][number][], firstOfSide: boolean) => {
    tickBuffs(actor, (b) => b.id === 'stun' || (b.id === 'attackUp' && atStart.includes(b)));
    if (firstOfSide)
      for (const other of opponents(actor)) tickBuffs(other, (b) => b.id === 'shield' || b.id === 'defense');
    if (gongfa) {
      gongfa.finish(actor, opponents(actor));
      // End-of-opportunity changes belong on this action's last replay frame.
      stamp(ctx.logs.at(-1)!);
    }
    if(monsters){monsters.finish(actor);stamp(ctx.logs.at(-1)!);}
    if(artifacts){artifacts.finish(actor);stamp(ctx.logs.at(-1)!);}
  };
  let pineShield=false;
  const damageEvent = (
    actor: CombatUnit, target: CombatUnit, damage: number, name: string, critical: boolean,
    origin: NonNullable<BattleLog['origin']>,
    raw?: PetDamageComponents,
    channel?: DamageChannel,
    components?:Record<DamageChannel,number>,
    maxDamage=Infinity,
    trackApplied?: (damage:number)=>void,
  ) => {
    if(pineShield&&target===enemy&&damage>0){
      pineShield=false;damage=0;log(enemy.id,'松罡','松罡消散，抵挡一击。','shield');
    }
    const mitigated=monsters?.beforeDamage(actor,target,damage,channel,origin,components);
    damage=Math.min(maxDamage,mitigated?.damage??damage);
    if (artifacts && origin==='primary') damage = artifacts.mitigate(actor,target,damage);
    trackApplied?.(damage);
    const before=target.health;
    const petAbsorbed = bonds.get(target)?.absorbDamage(damage) ?? 0;
    const monsterAbsorbed=monsters?.absorb(actor,target,damage-petAbsorbed,channel,origin,mitigated?.components)??0;
    const artifactAbsorbed=artifacts?.absorb(target,damage-petAbsorbed-monsterAbsorbed)??0;
    const absorbed = Math.min(target.shield, damage - petAbsorbed-monsterAbsorbed-artifactAbsorbed);
    const shields = absorbed + petAbsorbed + monsterAbsorbed + artifactAbsorbed;
    const dealt = Math.min(target.health, damage - absorbed - petAbsorbed - monsterAbsorbed - artifactAbsorbed);
    target.shield -= absorbed;
    target.health -= dealt;
    for (const h of hooks) h.onAfterDamage?.(ctx, actor, target, dealt, gongfa || monsters || artifacts || origin === 'companion' ? origin : undefined);
    sanitize();
    if (before>0 && target.health<=0) artifacts?.deathProtection(target);
    if (origin==='primary') artifacts?.hit(actor,target,before,dealt,shields,critical);
    log(actor.id, name,
      `${origin === 'reflection' ? '反震！' : critical ? '暴击！' : ''}${target.name}受创 ${dealt}${shields ? `，护盾吸收 ${shields}` : ''}。`,
      critical ? 'critical' : 'damage', undefined, gongfa || monsters || artifacts || origin === 'companion' ? origin : undefined, undefined,
      multi || origin==='artifact' ? target.id : undefined);
    if (raw) ctx.logs.at(-1)!.rawBeforeTargetMitigationByType = raw;
    settleFalls();
    return dealt;
  };
  const legacyRoll = (target: CombatUnit, accuracy: number, crit: number) => {
    const hit = Math.max(rule.hitMin, Math.min(rule.hitMax, (accuracy - stat(target,'evade')) / rule.percentScale));
    if (ctx.random() >= hit) return { landed: false, critical: false };
    return { landed: true, critical: ctx.random() < Math.max(0,
      Math.min(rule.critMax, (crit - target.stats.critResist) / rule.percentScale)) };
  };
  const gongfaReaction=(actor:CombatUnit,target:CombatUnit,amount:number,name:string,critical:boolean,origin:'primary'|'reflection')=>
    damageEvent(actor,target,amount,name,critical,origin,undefined,'physical');
  const legacyPetDamage = (target: CombatUnit, channel: DamageChannel, base: number, critical: boolean) => {
    const panel = stat(target,channel === 'physical' ? 'physicalResist' : 'magicResist');
    const resist = panel * (has(target, 'armorBreak') ? rule.armorBreakFactor : 1);
    return Math.max(rule.minimumDamage, Math.round(base * rule.resistScale /
      (rule.resistScale + resist) * legacyDefenseFactor(target) * (critical ? rule.critMultiplier : 1)));
  };
  /** 灵兽独立出手：物种伤害 + 每隔数次为主人触发物种余效。不触发主人功法效果，不耗神识。 */
  const petStrike = (pet: CombatUnit, target: CombatUnit) => {
    const owner = petOwner.get(pet)!;
    artifacts?.register(pet,target,false,true);
    const profile = petSpecies(pet.petBond!.speciesId);
    const origin = gongfa ? 'primary' as const : undefined;
    const special=bonds.get(owner)?.prepareStrike()??false;
    log(pet.id, special||!pet.petBond?.skillSpiritCost?profile.skillName:'灵兽普攻', `${pet.name}${special||!pet.petBond?.skillSpiritCost?'施展「'+profile.skillName+'」':'普通攻击'}。`, 'cast', undefined, origin, undefined, target.id);
    const armor = target.buffs.find((b) => b.id === 'armorBreak');
    const penalty=monsters?.accuracyPenalty(pet,profile.damageChannel as DamageChannel)??0;
    const roll = gongfa
      ? monsters?gongfa.hitAndCrit(pet,target,undefined,penalty,petStrikeCrit(pet)-pet.stats.crit):gongfa.rollAttack(target,pet.stats.accuracy,petStrikeCrit(pet))
      : legacyRoll(target, stat(pet,'accuracy')+penalty, petStrikeCrit(pet));
    if (!roll.landed) {
      log(pet.id, profile.skillName, `${target.name}身形一错，避开锋芒。`, 'miss', undefined, origin, undefined, target.id);
      gongfa?.miss(pet, target);
    } else {
      const channel = profile.damageChannel as DamageChannel;
      const base = petStrikeBase(pet)*(artifacts?.activeDamageFactor(pet,target)??1)*(special?1.35:1)*(pet.stats.attack?stat(pet,'attack')/pet.stats.attack:1);
      let damage = gongfa ? gongfa.petDamage(target, channel, base, roll.critical) : legacyPetDamage(target, channel, base, roll.critical);
      const guard = bonds.get(target);
      if (guard && channel === 'magic') damage = Math.max(rule.minimumDamage, Math.round(damage * guard.magicFactor(1)));
      const dealt = damageEvent(pet, target, damage, profile.skillName, roll.critical, 'primary',undefined,channel);
      gongfa?.afterDamage(pet, target, dealt, gongfaReaction);
    }
    if (armor) tickBuffs(target, (b) => b === armor);
    monsters?.afterAttack(pet,target,roll.landed,profile.damageChannel as DamageChannel);
    bonds.get(owner)?.afterStrike((text) =>
      log(pet.id, profile.skillName, text, 'companion', undefined, 'companion', undefined, owner.id),artifactHealingFactor(owner));
  };
  if(units.some(u=>u.monsterSkillVersion))monsters=new MonsterBattle(units,sides,{
    markEffect:effect=>artifacts?.markEffect(effect),
    externalShield:unit=>(bonds.get(unit)?.shieldValue??0)+(artifacts?.shieldValue(unit)??0),
    shredExternalShield:(unit,amount)=>{
      const pet=bonds.get(unit)?.absorbDamage(amount)??0;
      return pet+(artifacts?.absorb(unit,amount-pet)??0);
    },
    log:(actor,name,text,kind,target,origin)=>log(actor.id,name,text,kind,undefined,origin??'primary',undefined,target.id),
    cleanse:(unit,scope,remove)=>{
      if(scope==='all'&&artifacts?.cleanse(unit,remove))return true;
      if(gongfa)return gongfa.cleanseExternal(unit,scope,remove);
      const bad=scope==='all'?unit.buffs.find(b=>b.id==='stun'||b.id==='armorBreak'):undefined;
      if(bad&&remove)unit.buffs=unit.buffs.filter(b=>b!==bad);
      return !!bad;
    },
    rawDamage:(actor,target,amount,name)=>{damageEvent(actor,target,amount,name,false,'environment');},
    damage:(actor,target,coefficient,channel,name,origin,maxDamage)=>{
      const attack=gongfa?gongfa.attack(actor):stat(actor,'attack')*(has(actor,'attackUp')?rule.attackBuffFactor:1);
      let amount=gongfa?gongfa.petDamage(target,channel,attack*coefficient,false):legacyPetDamage(target,channel,attack*coefficient,false);
      if(channel==='magic'&&bonds.has(target))amount=Math.max(rule.minimumDamage,Math.round(amount*bonds.get(target)!.magicFactor(1)));
      const dealt=damageEvent(actor,target,amount,name,false,origin,undefined,channel,undefined,maxDamage);
      gongfa?.afterDamage(actor,target,dealt,gongfaReaction,origin);
    },
    strike:(actor,target,coefficient,channel,name,hits,accuracy,crit,shieldBonus)=>{
      artifacts?.register(actor,target,false,true);
      const aim=accuracy+(monsters?.accuracyPenalty(actor,channel)??0);
      const rolled=gongfa?gongfa.hitAndCrit(actor,target,undefined,aim,crit):legacyRoll(target,stat(actor,'accuracy')+aim,actor.stats.crit+crit);
      if(!rolled.landed){log(actor.id,name,`${target.name}避开神通。`,'miss',undefined,'primary',undefined,target.id);gongfa?.miss(actor,target);return rolled;}
      if(shieldBonus)monsters?.shredShield(actor,target,actor.stats.attack*shieldBonus,name);
      const attack=gongfa?gongfa.attack(actor):stat(actor,'attack')*(has(actor,'attackUp')?rule.attackBuffFactor:1);
      let dealt=0;
      for(let i=0;i<hits&&target.health>0&&actor.health>0;i++){
        let amount=gongfa?gongfa.damage(actor,target,attack,coefficient/hits,{physical:channel==='physical'?1:0,magic:channel==='magic'?1:0},rolled.critical,target.health,undefined,undefined,channel==='magic'?bonds.get(target)?.magicFactor(1):1)
          :legacyPetDamage(target,channel,attack*coefficient/hits,rolled.critical);
        if(!gongfa&&channel==='magic'&&bonds.has(target))amount=Math.max(rule.minimumDamage,Math.round(amount*bonds.get(target)!.magicFactor(1)));
        dealt+=damageEvent(actor,target,amount,name,rolled.critical,'primary',undefined,channel);
      }
      gongfa?.afterHit(actor,target,dealt,0,undefined);
      gongfa?.afterDamage(actor,target,dealt,gongfaReaction);
      return rolled;
    },
  });
  if (units.some((u) => u.skillSystemVersion))
    gongfa = new GongfaBattle(units, sides, () => ctx.random(), (actor, skill, text, kind, origin, mitigation) =>
      log(actor, skill, text, kind, undefined, origin, mitigation),{
        stat,markEffect:effect=>artifacts?.markEffect(effect),cleanse:(unit,remove)=>!!(monsters?.cleanseByPlayer(unit,remove)||artifacts?.cleanse(unit,remove)),
      });
  const speed = (u: CombatUnit) => {
    const effective = stat(u,'speed') * (has(u,'speedUp') ? rule.speedBuffFactor : 1);
    // A six-decimal equipped panel must not lose initiative to floating-point residue on a bare panel.
    return artifacts ? Math.round(effective * 1e6) / 1e6 : effective;
  };
  if (units.some(u=>u.artifact)) {
    const pvp=options.artifactMode==='pvp' || (!options.artifactMode && allies.some(u=>u.isPlayer||u.artifact)
      && enemies.some(u=>u.id!=='inner_demon'&&(u.isPlayer||u.artifact)));
    artifacts = new ArtifactCombat(units,seed,{
      speed,enemies:opponents,
      attack:u=>gongfa?gongfa.attack(u):stat(u,'attack')*(has(u,'attackUp')?rule.attackBuffFactor:1),
      roll(actor,target,channel,random){
        const penalty=monsters?.accuracyPenalty(actor,channel)??0;
        if(gongfa)return gongfa.artifactRoll(actor,target,penalty,random);
        const hit=Math.max(rule.hitMin,Math.min(rule.hitMax,(stat(actor,'accuracy')+penalty-stat(target,'evade'))/rule.percentScale));
        const landed=random()<hit;
        const crit=Math.max(0,Math.min(rule.critMax,(actor.stats.crit-target.stats.critResist)/rule.percentScale));
        return {landed,critical:landed&&random()<crit};
      },
      damage(actor,target,channel,base,critical,penetration){
        const magic=channel==='magic'?bonds.get(target)?.magicFactor(base)??1:1;
        if(gongfa)return gongfa.artifactDamage(actor,target,channel,base,critical,penetration,magic);
        const resistance=stat(target,channel==='physical'?'physicalResist':'magicResist')*
          (has(target,'armorBreak')?rule.armorBreakFactor:1)*(1-penetration);
        return Math.max(rule.minimumDamage,Math.round(base*rule.resistScale/(rule.resistScale+resistance)*
          legacyDefenseFactor(target)*magic*(critical?rule.critMultiplier+artifactCriticalBonus(actor):1)));
      },
      commit(actor,target,amount,name,critical,channel,limit){
        let applied=0;
        const dealt=damageEvent(actor,target,amount,name,critical,'artifact',undefined,channel,undefined,limit,n=>{applied=n;});
        gongfa?.afterDamage(actor,target,dealt,gongfaReaction,'artifact');
        return {dealt,applied};
      },
      log:(actor,name,text,kind,target)=>log(actor.id,name,text,kind,undefined,'artifact',undefined,target.id),
      cleanse(unit){
        const scope=artifacts!;
        const legacy=unit.buffs.find(b=>b.id==='stun'||b.id==='armorBreak');
        const book=gongfa?.oldestDebuff(unit), monster=monsters?.oldestDebuff(unit);
        const oldest=[legacy,book,monster,scope.oldestDebuff(unit)].filter((e):e is object=>!!e)
          .sort((a,b)=>scope.age(a)-scope.age(b))[0];
        if(!oldest)return false;
        if(oldest===book)return gongfa!.cleanseExternal(unit,'all',true);
        if(oldest===monster)return monsters!.cleanseByPlayer(unit,true);
        if(oldest!==legacy)return scope.cleanse(unit,true);
        unit.buffs=unit.buffs.filter(b=>b!==legacy);
        return true;
      },
    },pvp);
  }
  for (const h of hooks) h.onBattleStart?.(ctx);
  sanitize();
  for (const [pet, owner] of petOwner) bonds.set(owner, new PetBondEffects(owner, pet));
  log(player.id, '入阵', '神识凝定，演武开始。', 'start');
  let rounds = 0;
  if (options.cloudDevour) {
    // 真灵先手，整队同时倒下，跳过护盾、免死、反伤和离场触发。
    ctx.turn = rounds = 1;
    turnOrders.push([enemy.id]);
    for (const u of allies) u.health = u.shield = 0;
    for (const u of allies) log(enemy.id, '吞天噬界', '云海倒卷，' + u.name + ' 气血归零。',
      'damage', undefined, 'primary', undefined, u.id);
  } else {
    for (const u of units) gongfa?.start(u);
    artifacts?.opening();
  }
  while (living(allies).length && living(enemies).length && rounds < (options.mifaGuard?MIFA.guard.rounds:rule.maxRounds)) {
    ctx.turn = ++rounds;
    monsters?.roundStart(ctx.turn);
    gongfa?.roundStart();
    const order = living(units).sort((a, b) =>
      speed(b) - speed(a) ||
      Number(sides.get(a.id) === 'enemy') - Number(sides.get(b.id) === 'enemy') ||
      slots.get(a)! - slots.get(b)!);
    turnOrders.push(order.map((u) => u.id));
    // 先锁定本轮行动顺序，再消费这一次加速；不改写已锁定的顺序。
    for (const unit of units) tickBuffs(unit, (b) => b.id === 'speedUp');
    const sidesActed = new Set<BattleSide>();
    for (const actor of order) {
      if (!living(opponents(actor)).length) break;
      if (actor.health <= 0) continue;
      for (const h of hooks) h.onTurnStart?.(ctx, actor);
      sanitize();
      settleFalls();
      if (!living(opponents(actor)).length) break;
      if (actor.health <= 0) continue;
      const side = sides.get(actor.id)!;
      const firstOfSide = !sidesActed.has(side);
      sidesActed.add(side);
      artifacts?.begin(actor,ctx.turn);
      if(!living(opponents(actor)).length)break;
      const buffsAtStart = [...actor.buffs];
      gongfa?.begin(actor);
      monsters?.begin(actor);
      settleFalls();
      if(actor.health<=0||!living(opponents(actor)).length){finishAction(actor,buffsAtStart,firstOfSide);continue;}
      const restored = Math.min(artifacts?.stat(actor,'qiRecovery',actor.stats.qiRecovery)??actor.stats.qiRecovery, actor.stats.spirit - actor.spirit);
      actor.spirit += restored;
      if (restored > 0) log(actor.id, '自然回神', `回神 +${restored.toFixed(1)}`, 'recover', undefined, undefined, undefined, multi ? actor.id : undefined);
      gongfa?.cleanseAtStart(actor);
      if (has(actor, 'stun')||artifacts?.frozen(actor)) {
        monsters?.interrupt(actor);
        log(actor.id, '缚灵', '身形受缚，本次行动停滞。', 'control', undefined, undefined, undefined, multi ? actor.id : undefined);
        finishAction(actor, buffsAtStart, firstOfSide);
        continue;
      }
      const target = pickTarget(actor)!;
      if (actor.petBond) {
        petStrike(actor, target);
        finishAction(actor, buffsAtStart, firstOfSide);
        continue;
      }
      if(monsters?.tryCast(actor,target)){
        sanitize();settleFalls();finishAction(actor,buffsAtStart,firstOfSide);continue;
      }
      const preCastHp = target.health;
      const choice = actor.skillSystemVersion ? gongfa!.choose(actor) : undefined;
      const slotIndex = choice ? choice.slotIndex : actor.skills.length ? actor.skillCursor % actor.skills.length : null;
      const planned = slotIndex === null ? null : actor.skills[slotIndex];
      if (planned && !choice) actor.skillCursor++;
      const selected = choice?.selected;
      let skill: SkillDef = monsters?.basic(actor)??(selected ? {
        ...SKILL_CONFIG.basicAttack, id: selected.skill.id, name: selected.skill.name,
        track: 'active', description: selected.skill.coreEffectConcept, lore: selected.skill.intro,
        manualItemId: selected.skill.manualItemId, spiritCost: selected.form.spiritCost!,
        damageCoefficient: selected.row.damageCoefficient!,
      } : planned
        ? scaleSkillDefinition(resolveLegacySkill(actor, slotIndex!, planned.skillId), planned.level)
        : scaleSkillDefinition(SKILL_CONFIG.basicAttack, 1));
      let fallback = choice ? !selected && choice.skipped.length > 0 : skill.spiritCost > actor.spirit;
      if (!choice && fallback) skill = scaleSkillDefinition(SKILL_CONFIG.basicAttack, 1);
      for (const h of hooks) h.onBeforeSkillCast?.(ctx, actor, skill);
      sanitize();
      if (
        ![
          skill.spiritCost,
          skill.damageCoefficient,
          skill.shieldCoefficient,
          skill.spiritRestore,
        ].every((n) => Number.isFinite(n) && n >= 0)
      )
        throw new Error('[combat] invalid hook skill');
      if (skill.spiritCost > actor.spirit) {
        fallback = true;
        skill = scaleSkillDefinition(SKILL_CONFIG.basicAttack, 1);
        for (const h of hooks) h.onBeforeSkillCast?.(ctx, actor, skill);
        if (
          !Number.isFinite(skill.spiritCost) ||
          skill.spiritCost < 0 ||
          skill.spiritCost > actor.spirit
        )
          throw new Error('[combat] unaffordable fallback');
      }
      const castGongfa = selected && skill.id === selected.skill.id ? selected : undefined;
      if (castGongfa) gongfa!.cast(actor, slotIndex!, castGongfa);
      artifacts?.register(actor,target,!!castGongfa||!!planned&&!fallback,skill.damageCoefficient>0);
      actor.spirit -= skill.spiritCost;
      const skippedText = choice?.skipped.map(({ slotIndex, reason, availableAt }) =>
        `槽${slotIndex + 1}${reason === 'cooldown' ? `冷却至第${availableAt}次` : '神识不足'}`).join('、');
      log(
        actor.id,
        skill.name,
        `${skippedText ? `跳过${skippedText}。` : ''}${fallback ? choice ? '回退普攻。' : '神识不足，回退普攻。' : ''}${actor.name}施展「${skill.name}」。`,
        'cast',
        options.recordCastDetails ? { slotIndex: choice && !castGongfa ? null : slotIndex,
          spiritSpent: skill.spiritCost, fallback, ...(choice ? { skipped: choice.skipped } : {}) } : undefined,
        gongfa ? 'primary' : undefined,
        undefined,
        multi ? target.id : undefined,
      );
      if (skill.spiritRestore > 0) {
        const amount = Math.min(skill.spiritRestore, actor.stats.spirit - actor.spirit);
        actor.spirit += amount;
        log(actor.id, skill.name, `凝神，神识 +${amount.toFixed(1)}`, 'recover', undefined, undefined, undefined, multi ? actor.id : undefined);
      }
      const effectiveAttack = gongfa ? gongfa.attack(actor) :
        stat(actor,'attack') * (has(actor, 'attackUp') ? rule.attackBuffFactor : 1);
      if (skill.shieldCoefficient > 0) {
        actor.shield = Math.max(
          actor.shield,
          Math.round(effectiveAttack * skill.shieldCoefficient),
        );
        buff(actor, 'shield', skill.duration);
        log(actor.id, skill.name, `玉障凝成，护盾 ${actor.shield}`, 'shield', undefined, undefined, undefined, multi ? actor.id : undefined);
      }
      const activeAttack=effectiveAttack*(artifacts?.activeDamageFactor(actor,target)??1);
      let landed = skill.damageCoefficient === 0;
      let rawBeforeTargetMitigationByType: PetDamageComponents | undefined;
      const actorPet = bonds.get(actor), targetPet = bonds.get(target);
      const petAccuracy = skill.damageCoefficient > 0 ? actorPet?.nextHitAccuracy() ?? 0 : 0;
      let hpDamage = 0;
      let armorBreakAtAttack: CombatUnit['buffs'][number] | undefined;
      if (skill.damageCoefficient > 0 && gongfa) {
        armorBreakAtAttack = target.buffs.find((b) => b.id === 'armorBreak');
        const weights=castGongfa?.form.damageWeights;
        const channel=weights?.magic||skill.damageType==='magic'?'magic':'physical';
        const attack = gongfa.hitAndCrit(actor, target, castGongfa, petAccuracy+(monsters?.accuracyPenalty(actor,channel)??0));
        landed = attack.landed;
        if (!landed) {
          log(actor.id, skill.name, `${target.name}身形一错，避开锋芒。`, 'miss', undefined, 'primary', undefined, multi ? target.id : undefined);
          gongfa.miss(actor, target);
        } else {
          const weights = castGongfa?.form.damageWeights ?? {
            physical: skill.damageType === 'physical' ? 1 : 0,
            magic: skill.damageType === 'magic' ? 1 : 0,
          };
          let components:Record<DamageChannel,number>|undefined;
          const damage = gongfa.damage(actor, target, activeAttack, skill.damageCoefficient,
            weights, attack.critical, preCastHp, castGongfa,
            targetPet && (raw => { rawBeforeTargetMitigationByType = raw; }),
            targetPet?.magicFactor(effectiveAttack > 0 ? weights.magic : 0),monsters?(values=>{components=values;}):undefined);
          hpDamage = damageEvent(actor, target, damage, skill.name, attack.critical, 'primary', rawBeforeTargetMitigationByType,channel,components);
          gongfa.afterHit(actor, target, hpDamage, skill.spiritCost, castGongfa);
        }
      } else if (skill.damageCoefficient > 0) {
        // 只消耗伤害判定时已存在的破甲实例；回神/被控没有进攻机会，
        // 伤害后新施加或刷新的实例不预扣。落空仍算一次可利用减抗的进攻机会。
        armorBreakAtAttack = target.buffs.find((b) => b.id === 'armorBreak');
        const chance = Math.max(
          rule.hitMin,
          Math.min(
            rule.hitMax,
            (stat(actor,'accuracy') + petAccuracy+(monsters?.accuracyPenalty(actor,skill.damageType)??0) - stat(target,'evade')) / rule.percentScale,
          ),
        );
        if (ctx.random() >= chance)
          log(actor.id, skill.name, `${target.name}身形一错，避开锋芒。`, 'miss', undefined, undefined, undefined, multi ? target.id : undefined);
        else {
          landed = true;
          const critical =
            ctx.random() <
            Math.max(
              0,
              Math.min(
                rule.critMax,
                (actor.stats.crit - target.stats.critResist) / rule.percentScale,
              ),
            );
          const resistance =
            (skill.damageType === 'physical'
              ? stat(target,'physicalResist')
              : stat(target,'magicResist')) * (1-artifactPenetration(actor,skill.damageType)) *
            (has(target, 'armorBreak') ? rule.armorBreakFactor : 1);
          if (targetPet) rawBeforeTargetMitigationByType = {
            physical: skill.damageType === 'physical' ? activeAttack * skill.damageCoefficient : 0,
            magic: skill.damageType === 'magic' ? activeAttack * skill.damageCoefficient : 0,
          };
          const raw =
            ((activeAttack *
              skill.damageCoefficient *
              (critical ? rule.critMultiplier + artifactCriticalBonus(actor) : 1) *
              rule.resistScale) /
              (rule.resistScale + resistance)) *
            legacyDefenseFactor(target) * (targetPet?.magicFactor(rawBeforeTargetMitigationByType?.magic ?? 0) ?? 1);
          const damage = Math.max(rule.minimumDamage, Math.round(raw));
          hpDamage=damageEvent(actor,target,damage,skill.name,critical,'primary',rawBeforeTargetMitigationByType,skill.damageType);
        }
      }
      if (skill.buff && landed && target.health > 0 && !(skill.buff==='stun' && artifacts?.resistControl(target))) {
        const recipient = skill.buff === 'stun' || skill.buff === 'armorBreak' ? target : actor;
        buff(recipient, skill.buff, skill.duration, skill);
        log(
          actor.id,
          skill.name,
          `${recipient.name}获得「${SKILL_CONFIG.buffNames[skill.buff]}」${skill.duration} 回合。`,
          'buff',
          undefined, undefined, undefined, multi ? recipient.id : undefined,
        );
      }
      if (landed) gongfa?.afterDamage(actor, target, hpDamage, gongfaReaction);
      if(skill.damageCoefficient>0)monsters?.afterAttack(actor,target,landed,castGongfa?.form.damageWeights?.magic?'magic':skill.damageType);
      if (armorBreakAtAttack) tickBuffs(target, (b) => b === armorBreakAtAttack);
      finishAction(actor, buffsAtStart, firstOfSide);
    }
    // 助战在完整回合末触发，不占用出战槽，也不会复活已倒下的主人。
    for (const owner of order) {
      for (const companion of owner.companions ?? []) {
        if (owner.health <= 0 || !living(opponents(owner)).length) break;
        const cfg = getCompanionDef(companion.id)!,
          assist = cfg.assist;
        if (ctx.turn % assist.intervalRounds !== 0) continue;
        const factor =
          assist.coefficient *
          (1 +
            (companion.level - 1) * assist.levelGrowth +
            companion.friendship * assist.friendshipGrowth);
        if (assist.kind === 'damage') {
          const target = pickTarget(owner)!;
          const armor = target.buffs.find((b) => b.id === 'armorBreak');
          const resist = gongfa ? gongfa.companionResistance(target) :
            stat(target,'physicalResist') * (armor ? rule.armorBreakFactor : 1);
          const damage = Math.max(
            rule.minimumDamage,
            Math.round(
              ((stat(owner,'attack') * factor * rule.resistScale) / (rule.resistScale + resist)) *
                legacyDefenseFactor(target),
            ),
          );
          if(monsters||artifacts){
            damageEvent(owner,target,damage,`${cfg.name} · ${assist.name}`,false,'companion',undefined,'physical');
          }else{
          const petShield = bonds.get(target)?.absorbDamage(damage) ?? 0;
          const absorbed = Math.min(target.shield, damage - petShield),
            dealt = Math.min(target.health, damage - absorbed - petShield);
          target.shield -= absorbed;
          target.health -= dealt;
          for (const h of hooks) h.onAfterDamage?.(ctx, owner, target, dealt, gongfa ? 'companion' : undefined);
          sanitize();
          log(
            owner.id,
            `${cfg.name} · ${assist.name}`,
            `助战补刀，${target.name}受创 ${dealt}${absorbed + petShield ? `，护盾吸收 ${absorbed + petShield}` : ''}。`,
            'companion',
            undefined,
            gongfa ? 'companion' : undefined,
            undefined,
            multi ? target.id : undefined,
          );
          settleFalls();
          }
          if (armor) tickBuffs(target, (b) => b === armor);
        } else if (assist.kind === 'heal') {
          const heal = Math.min(
            owner.stats.health - owner.health,
            Math.round(owner.stats.health * factor * artifactHealingFactor(owner)),
          );
          owner.health += heal;
          log(
            owner.id,
            `${cfg.name} · ${assist.name}`,
            `灵兽助战，生命恢复 ${heal}。`,
            'companion',
            undefined,
            gongfa ? 'companion' : undefined,
            undefined,
            multi ? owner.id : undefined,
          );
        } else {
          if (owner.skillSystemVersion)
            gongfa!.companionShield(owner, owner.stats.attack * factor, assist.intervalRounds);
          else {
            owner.shield = Math.max(owner.shield, Math.round(owner.stats.attack * factor));
            buff(owner, 'shield', assist.intervalRounds);
          }
          log(
            owner.id,
            `${cfg.name} · ${assist.name}`,
            `傀儡助战，护盾 ${owner.shield}。`,
            'companion',
            undefined,
            gongfa ? 'companion' : undefined,
            undefined,
            multi ? owner.id : undefined,
          );
        }
      }
    }
    if(enemy.health>0&&living(allies).length&&options.mifaGuard){
      if(options.mifaGuard==='pine'&&rounds%MIFA.guard.shieldEvery===0){
        pineShield=true;log(enemy.id,'松罡','凝起松罡，抵挡下一击。','shield');
      }
      if(options.mifaGuard==='lotus'&&rounds%MIFA.guard.healEvery===0){
        const healed=Math.min(enemy.stats.health-enemy.health,Math.round(enemy.stats.health*MIFA.guard.healPercent/100));
        enemy.health+=healed;log(enemy.id,'莲露','莲露回春，回复 '+healed+' 气血。','recover');
      }
    }
    for (const h of hooks) h.onTurnEnd?.(ctx);
    sanitize();
    settleFalls();
  }
  const alliesStanding = living(allies).length > 0, enemiesStanding = living(enemies).length > 0;
  const winnerSide: BattleSide | null =
    !alliesStanding && !enemiesStanding ? null : !alliesStanding ? 'enemy' : !enemiesStanding ? 'ally' : null;
  const winner = winnerSide === 'ally' ? player.id : winnerSide === 'enemy' ? enemy.id : null;
  log(
    winner ?? player.id,
    '结算',
    winner
      ? `${winner === player.id ? player.name : enemy.name}${team(winnerSide!).length > 1 ? '一方' : ''}胜出。`
      : `鏖战${rounds}回合，平局收势。`,
    'end',
  );
  return {
    winner,
    winnerSide,
    totalRounds: rounds,
    logs: ctx.logs,
    teamVersion: TEAM_BATTLE_VERSION,
    roster,
    order: turnOrders,
    ...(gongfa ? { rngDraws: nonce } : {}),
    ...(bonds.size ? { petSystemVersion: 2 as const } : {}),
  };
}
