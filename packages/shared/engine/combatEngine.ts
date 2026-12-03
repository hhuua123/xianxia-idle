import { BattlePet, type PetDamageComponents } from './petBattle';
import { PET_SPECIES } from '../types/pet';
import { CRAFTING_CONFIG, getCompanionDef } from './craftingConfig';
import type {
  CombatUnit,
  CombatRuleHook,
  CombatContext,
  BattleSeed,
  BattleResult,
  UnitSnapshot,
  SkillDef,
  CombatBuffId,
  TrainingDummy,
} from '../types/combat';
import { COMBAT_STAT_IDS } from '../types/combat';
import { getLegacySkillConfig, SKILL_CONFIG, scaleSkillDefinition } from './skillConfig';
import { isValidRngKeyPart, keyedUniform } from './prng';
import { GONGFA_RULES, getGongfaLevel, SKILL_SYSTEM_VERSION } from './gongfaConfig';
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
    (unit.petSystemVersion !== undefined && unit.petSystemVersion !== 2) ||
    (unit.petSystemVersion === 2 && (unit.companions?.length ?? 0) > 0) ||
    (!!unit.petAura && (!unit.activePet || !COMBAT_STAT_IDS.includes(unit.petAura.stat) ||
      !Number.isFinite(unit.petAura.delta) || unit.petAura.delta < 0 || unit.petAura.delta >= unit.stats[unit.petAura.stat])) ||
    (!!unit.activePet && (unit.petSystemVersion !== 2 ||
      !PET_SPECIES.includes(unit.activePet.speciesId) ||
      !Number.isSafeInteger(unit.activePet.petId) || unit.activePet.petId < 1 ||
      !Number.isSafeInteger(unit.activePet.stats.health) || unit.activePet.stats.health <= 0 ||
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
    activePet: unit.activePet && {...unit.activePet, stats: {...unit.activePet.stats}},
    petAura: unit.petAura && {...unit.petAura},
    companions: unit.companions?.map((c) => ({ ...c })),
    skills: unit.skills.map((s) => ({ ...s })),
    defenses: unit.defenses?.map((s) => ({ ...s })),
    buffs: unit.buffs.map((b) => ({ ...b })),
  };
}
export function createDummyCombatUnit(dummy: Pick<TrainingDummy, 'name' | 'stats' | 'activeSkillIds'>): CombatUnit {
  return {
    id: 'enemy',
    name: dummy.name,
    stats: { ...dummy.stats },
    health: dummy.stats.health,
    spirit: dummy.stats.spirit,
    shield: 0,
    buffs: [],
    skillCursor: 0,
    skills: dummy.activeSkillIds.map((skillId) => ({ skillId, level: 1 })),
  };
}
/** 纯函数：只修改深拷贝的 ctx。每回合双方各有一次行动机会。 */
export function runBattle(
  playerUnit: CombatUnit,
  enemyUnit: CombatUnit,
  seed: BattleSeed,
  hooks: CombatRuleHook[] = [],
  options: { recordCastDetails?: boolean } = {},
): BattleResult {
  if (!seed || !isValidRngKeyPart(seed.keyLow) || !isValidRngKeyPart(seed.keyHigh))
    throw new Error('[combat] invalid seed');
  const player = copyUnit(playerUnit),
    enemy = copyUnit(enemyUnit),
    rule = SKILL_CONFIG.battle;
  if (player.id === enemy.id) throw new Error('[combat] duplicate unit ids');
  let nonce = 0;
  let gongfa: GongfaBattle | undefined;
  const pets = new Map<CombatUnit, BattlePet>();
  const ctx: CombatContext = {
    turn: 0,
    player,
    enemy,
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
    shield: u.shield + (pets.get(u)?.snapshot().shield ?? 0),
    ...(pets.has(u) ? {pet: pets.get(u)!.snapshot()} : {}),
    buffs: u.buffs.map((b) => ({ ...b })),
    ...(gongfa ? { gongfa: gongfa.snapshot(u) } : {}),
  });
  const log = (
    actor: string,
    skillName: string,
    text: string,
    kind: (typeof ctx.logs)[number]['kind'],
    cast?: (typeof ctx.logs)[number]['cast'],
    origin?: (typeof ctx.logs)[number]['origin'],
    mitigation?: (typeof ctx.logs)[number]['mitigation'],
  ) =>
    ctx.logs.push({
      round: ctx.turn,
      actor,
      skillName,
      text,
      kind,
      ...(cast ? { cast } : {}),
      ...(origin ? { origin } : {}),
      ...(mitigation ? { mitigation } : {}),
      player: snapshot(player),
      enemy: snapshot(enemy),
    });
  const has = (u: CombatUnit, id: CombatBuffId) =>
    u.buffs.some((b) => b.id === id && b.remainingTurns > 0);
  const buff = (u: CombatUnit, id: CombatBuffId, duration: number, source?: SkillDef) => {
    u.buffs = u.buffs.filter((b) => b.id !== id);
    u.buffs.push({ id, remainingTurns: duration, appliedTurn: ctx.turn,
      ...(gongfa && source ? { sourceSkillId: source.id } : {}),
      ...(id === 'defense' && source?.defenseReduction !== undefined ? { defenseReduction: source.defenseReduction } : {}),
    });
  };
  const legacyDefenseFactor = (unit: CombatUnit) => {
    const defense = unit.buffs.find((b) => b.id === 'defense');
    return defense ? 1 - (defense.defenseReduction ?? rule.defenseBuffReduction) : 1;
  };
  const sanitize = () => {
    for (const u of [player, enemy]) {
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
  /** 防御/护盾按对方的行动机会计时，先后手变换也不提前失去保护。
   * 眩晕按受控者行动计时；破甲只在后续进攻机会结算后扣减。
   * 攻击增益只消耗行动开始时已存在的实例，
   * 本次施放/刷新的自身增益不扣次数。加速在下次先手比较真实使用后单独计时。 */
  const finishAction = (actor: CombatUnit, atStart: readonly CombatUnit['buffs'][number][]) => {
    tickBuffs(actor, (b) => b.id === 'stun' || (b.id === 'attackUp' && atStart.includes(b)));
    tickBuffs(
      actor === player ? enemy : player,
      (b) => b.id === 'shield' || b.id === 'defense',
    );
    if (gongfa) {
      gongfa.finish(actor, actor === player ? enemy : player);
      // End-of-opportunity changes belong on this action's last replay frame.
      const frame = ctx.logs.at(-1)!;
      frame.player = snapshot(player);
      frame.enemy = snapshot(enemy);
    }
  };
  const damageEvent = (
    actor: CombatUnit, target: CombatUnit, damage: number, name: string, critical: boolean,
    origin: 'primary' | 'reflection' | 'companion',
    raw?: PetDamageComponents,
  ) => {
    const petAbsorbed = pets.get(target)?.absorbDamage(damage) ?? 0;
    const absorbed = Math.min(target.shield, damage - petAbsorbed);
    const dealt = Math.min(target.health, damage - absorbed - petAbsorbed);
    target.shield -= absorbed;
    target.health -= dealt;
    for (const h of hooks) h.onAfterDamage?.(ctx, actor, target, dealt, gongfa || origin === 'companion' ? origin : undefined);
    sanitize();
    log(actor.id, name,
      `${origin === 'reflection' ? '反震！' : critical ? '暴击！' : ''}${target.name}受创 ${dealt}${absorbed + petAbsorbed ? `，护盾吸收 ${absorbed + petAbsorbed}` : ''}。`,
      critical ? 'critical' : 'damage', undefined, gongfa || origin === 'companion' ? origin : undefined);
    if (raw) ctx.logs.at(-1)!.rawBeforeTargetMitigationByType = raw;
    return dealt;
  };
  if (player.skillSystemVersion || enemy.skillSystemVersion)
    gongfa = new GongfaBattle([player, enemy], () => ctx.random(), (actor, skill, text, kind, origin, mitigation) =>
      log(actor, skill, text, kind, undefined, origin, mitigation));
  for (const h of hooks) h.onBattleStart?.(ctx);
  sanitize();
  for (const u of [player, enemy]) if (u.activePet) pets.set(u, new BattlePet(u, u.activePet));
  log(player.id, '入阵', '神识凝定，演武开始。', 'start');
  gongfa?.start(player);
  gongfa?.start(enemy);
  let rounds = 0;
  while (player.health > 0 && enemy.health > 0 && rounds < rule.maxRounds) {
    ctx.turn = ++rounds;
    const speed = (u: CombatUnit) =>
      u.stats.speed * (has(u, 'speedUp') ? rule.speedBuffFactor : 1);
    const order = speed(player) >= speed(enemy) ? [player, enemy] : [enemy, player];
    // 先锁定本轮行动顺序，再消费这一次加速；不改写已锁定的顺序。
    for (const unit of [player, enemy]) tickBuffs(unit, (b) => b.id === 'speedUp');
    for (const actor of order) {
      const target = actor === player ? enemy : player;
      if (actor.health <= 0 || target.health <= 0) break;
      for (const h of hooks) h.onTurnStart?.(ctx, actor);
      sanitize();
      if (actor.health <= 0 || target.health <= 0) break;
      const buffsAtStart = [...actor.buffs];
      gongfa?.begin(actor);
      const restored = Math.min(actor.stats.qiRecovery, actor.stats.spirit - actor.spirit);
      actor.spirit += restored;
      if (restored > 0) log(actor.id, '自然回神', `回神 +${restored.toFixed(1)}`, 'recover');
      gongfa?.cleanseAtStart(actor);
      if (has(actor, 'stun')) {
        log(actor.id, '缚灵', '身形受缚，本次行动停滞。', 'control');
        finishAction(actor, buffsAtStart);
        continue;
      }
      const preCastHp = target.health;
      const choice = actor.skillSystemVersion ? gongfa!.choose(actor) : undefined;
      const slotIndex = choice ? choice.slotIndex : actor.skills.length ? actor.skillCursor % actor.skills.length : null;
      const planned = slotIndex === null ? null : actor.skills[slotIndex];
      if (planned && !choice) actor.skillCursor++;
      const selected = choice?.selected;
      let skill: SkillDef = selected ? {
        ...SKILL_CONFIG.basicAttack, id: selected.skill.id, name: selected.skill.name,
        track: 'active', description: selected.skill.coreEffectConcept, lore: selected.skill.intro,
        manualItemId: selected.skill.manualItemId, spiritCost: selected.form.spiritCost!,
        damageCoefficient: selected.row.damageCoefficient!,
      } : planned
        ? scaleSkillDefinition(resolveLegacySkill(actor, slotIndex!, planned.skillId), planned.level)
        : scaleSkillDefinition(SKILL_CONFIG.basicAttack, 1);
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
      );
      if (skill.spiritRestore > 0) {
        const amount = Math.min(skill.spiritRestore, actor.stats.spirit - actor.spirit);
        actor.spirit += amount;
        log(actor.id, skill.name, `凝神，神识 +${amount.toFixed(1)}`, 'recover');
      }
      const effectiveAttack = gongfa ? gongfa.attack(actor) :
        actor.stats.attack * (has(actor, 'attackUp') ? rule.attackBuffFactor : 1);
      if (skill.shieldCoefficient > 0) {
        actor.shield = Math.max(
          actor.shield,
          Math.round(effectiveAttack * skill.shieldCoefficient),
        );
        buff(actor, 'shield', skill.duration);
        log(actor.id, skill.name, `玉障凝成，护盾 ${actor.shield}`, 'shield');
      }
      let landed = skill.damageCoefficient === 0;
      let rawBeforeTargetMitigationByType: PetDamageComponents | undefined;
      const actorPet = pets.get(actor), targetPet = pets.get(target);
      const petAccuracy = skill.damageCoefficient > 0 ? actorPet?.nextHitAccuracy() ?? 0 : 0;
      let hpDamage = 0;
      let armorBreakAtAttack: CombatUnit['buffs'][number] | undefined;
      if (skill.damageCoefficient > 0 && gongfa) {
        armorBreakAtAttack = target.buffs.find((b) => b.id === 'armorBreak');
        const attack = gongfa.hitAndCrit(actor, target, castGongfa, petAccuracy);
        landed = attack.landed;
        if (!landed) {
          log(actor.id, skill.name, `${target.name}身形一错，避开锋芒。`, 'miss', undefined, 'primary');
          gongfa.miss(actor, target);
        } else {
          const weights = castGongfa?.form.damageWeights ?? {
            physical: skill.damageType === 'physical' ? 1 : 0,
            magic: skill.damageType === 'magic' ? 1 : 0,
          };
          const damage = gongfa.damage(actor, target, effectiveAttack, skill.damageCoefficient,
            weights, attack.critical, preCastHp, castGongfa,
            targetPet && (raw => { rawBeforeTargetMitigationByType = raw; }),
            targetPet?.magicFactor(effectiveAttack > 0 ? weights.magic : 0));
          hpDamage = damageEvent(actor, target, damage, skill.name, attack.critical, 'primary', rawBeforeTargetMitigationByType);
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
            (actor.stats.accuracy + petAccuracy - target.stats.evade) / rule.percentScale,
          ),
        );
        if (ctx.random() >= chance)
          log(actor.id, skill.name, `${target.name}身形一错，避开锋芒。`, 'miss');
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
              ? target.stats.physicalResist
              : target.stats.magicResist) *
            (has(target, 'armorBreak') ? rule.armorBreakFactor : 1);
          if (targetPet) rawBeforeTargetMitigationByType = {
            physical: skill.damageType === 'physical' ? effectiveAttack * skill.damageCoefficient : 0,
            magic: skill.damageType === 'magic' ? effectiveAttack * skill.damageCoefficient : 0,
          };
          const raw =
            ((effectiveAttack *
              skill.damageCoefficient *
              (critical ? rule.critMultiplier : 1) *
              rule.resistScale) /
              (rule.resistScale + resistance)) *
            legacyDefenseFactor(target) * (targetPet?.magicFactor(rawBeforeTargetMitigationByType?.magic ?? 0) ?? 1);
          const damage = Math.max(rule.minimumDamage, Math.round(raw)),
            petAbsorbed = targetPet?.absorbDamage(damage) ?? 0,
            absorbed = Math.min(target.shield, damage - petAbsorbed),
            dealt = Math.min(target.health, damage - absorbed - petAbsorbed);
          target.shield -= absorbed;
          target.health -= dealt;
          for (const h of hooks) h.onAfterDamage?.(ctx, actor, target, dealt);
          sanitize();
          log(
            actor.id,
            skill.name,
            `${critical ? '暴击！' : ''}${target.name}受创 ${dealt}${absorbed + petAbsorbed ? `，护盾吸收 ${absorbed + petAbsorbed}` : ''}。`,
            critical ? 'critical' : 'damage',
          );
          if (rawBeforeTargetMitigationByType)
            ctx.logs.at(-1)!.rawBeforeTargetMitigationByType = rawBeforeTargetMitigationByType;
        }
      }
      if (skill.buff && landed && target.health > 0) {
        const recipient = skill.buff === 'stun' || skill.buff === 'armorBreak' ? target : actor;
        buff(recipient, skill.buff, skill.duration, skill);
        log(
          actor.id,
          skill.name,
          `${recipient.name}获得「${SKILL_CONFIG.buffNames[skill.buff]}」${skill.duration} 回合。`,
          'buff',
        );
      }
      if (landed) gongfa?.afterDamage(actor, target, hpDamage, damageEvent);
      if (actor.health > 0 && target.health > 0 && rawBeforeTargetMitigationByType)
        targetPet?.receiveEnemyAction(rawBeforeTargetMitigationByType,
          (name, text) => log(target.id, name, text, 'companion', undefined, 'companion'));
      const effectiveAction = skill.damageCoefficient > 0 || skill.shieldCoefficient > 0 || skill.buff !== null;
      if (effectiveAction) actorPet?.assist(target,
        (accuracy, crit) => {
          if (gongfa) return gongfa.rollAttack(target, accuracy, crit);
          const hit = Math.max(rule.hitMin, Math.min(rule.hitMax, (accuracy - target.stats.evade) / rule.percentScale));
          if (ctx.random() >= hit) return {landed: false, critical: false};
          return {landed: true, critical: ctx.random() < Math.max(0,
            Math.min(rule.critMax, (crit - target.stats.critResist) / rule.percentScale))};
        },
        (channel, base, critical) => {
          if (gongfa) return gongfa.petDamage(target, channel, base, critical);
          const panel = channel === 'physical' ? target.stats.physicalResist : target.stats.magicResist;
          const resist = panel * (has(target, 'armorBreak') ? rule.armorBreakFactor : 1);
          return Math.max(rule.minimumDamage, Math.round(base * rule.resistScale /
            (rule.resistScale + resist) * legacyDefenseFactor(target) * (critical ? rule.critMultiplier : 1)));
        },
        (damage, name, critical) => { damageEvent(actor, target, damage, name, critical, 'companion'); },
        (name, text) => log(actor.id, name, text, 'companion', undefined, 'companion'));
      if (armorBreakAtAttack) tickBuffs(target, (b) => b === armorBreakAtAttack);
      finishAction(actor, buffsAtStart);
    }
    // 助战在完整回合末触发，不占用出战槽，也不会复活已倒下的主人。
    for (const owner of order) {
      const target = owner === player ? enemy : player;
      for (const companion of owner.companions ?? []) {
        if (owner.health <= 0 || target.health <= 0) break;
        const cfg = getCompanionDef(companion.id)!,
          assist = cfg.assist;
        if (ctx.turn % assist.intervalRounds !== 0) continue;
        const factor =
          assist.coefficient *
          (1 +
            (companion.level - 1) * assist.levelGrowth +
            companion.friendship * assist.friendshipGrowth);
        if (assist.kind === 'damage') {
          const armor = target.buffs.find((b) => b.id === 'armorBreak');
          const resist = gongfa ? gongfa.companionResistance(target) :
            target.stats.physicalResist * (armor ? rule.armorBreakFactor : 1);
          const damage = Math.max(
            rule.minimumDamage,
            Math.round(
              ((owner.stats.attack * factor * rule.resistScale) / (rule.resistScale + resist)) *
                legacyDefenseFactor(target),
            ),
          );
          const petShield = pets.get(target)?.absorbDamage(damage) ?? 0;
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
          );
          if (armor) tickBuffs(target, (b) => b === armor);
        } else if (assist.kind === 'heal') {
          const heal = Math.min(
            owner.stats.health - owner.health,
            Math.round(owner.stats.health * factor),
          );
          owner.health += heal;
          log(
            owner.id,
            `${cfg.name} · ${assist.name}`,
            `灵兽助战，生命恢复 ${heal}。`,
            'companion',
            undefined,
            gongfa ? 'companion' : undefined,
          );
        } else {
          if (owner.skillSystemVersion)
            gongfa!.companionShield(owner, target, owner.stats.attack * factor, assist.intervalRounds);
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
          );
        }
      }
    }
    for (const h of hooks) h.onTurnEnd?.(ctx);
    sanitize();
  }
  const winner =
    player.health <= 0 && enemy.health <= 0
      ? null
      : player.health <= 0
        ? enemy.id
        : enemy.health <= 0
          ? player.id
          : null;
  log(
    winner ?? player.id,
    '结算',
    winner
      ? `${winner === player.id ? player.name : enemy.name}胜出。`
      : `鏖战${rounds}回合，平局收势。`,
    'end',
  );
  return { winner, totalRounds: rounds, logs: ctx.logs, ...(gongfa ? { rngDraws: nonce } : {}),
    ...(pets.size ? {petSystemVersion: 2 as const} : {}) };
}
