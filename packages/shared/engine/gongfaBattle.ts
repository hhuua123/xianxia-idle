import { artifactCriticalBonus, artifactHealingFactor, artifactPenetration } from './artifactCombat';
import type { BattleCastDetails, BattleLog, BattleSide, BattleSkill, CombatStatId, CombatUnit, UnitSnapshot } from '../types/combat';
import { GONGFA_CONDITIONS, getGongfa, getGongfaLevel, type DamageChannel, type GongfaEffectKind } from './gongfaConfig';
import { SKILL_CONFIG } from './skillConfig';
import semantics from '../config/gongfa/effect_semantics_v1.json';

type Details = NonNullable<ReturnType<typeof getGongfaLevel>>;
type Effect = { skill: Details['skill']; effect: NonNullable<Details['form']['effect']>; values: NonNullable<Details['row']['effectValues']> };
type Status = {
  kind: GongfaEffectKind;
  sourceId: string;
  casterId: string;
  appliedAt: number;
  expires: number;
  value: number;
  channels?: DamageChannel[];
  charges?: number;
};
interface ActorState {
  ordinal: number;
  acting: boolean;
  defenses: Effect[];
  statuses: Status[];
  cooldowns: Map<string, number>;
  spent: Map<string, number>;
  nextProc: Map<string, number>;
  generated: Map<string, number>;
  healed: Map<string, number>;
  shieldUntil: number;
}
const rules = SKILL_CONFIG.battle;
const ratio = (pp = 0) => pp / 100;
const order = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const channels = ['physical', 'magic'] as const;
const matches = (effect: { channels?: DamageChannel[] }, channel: DamageChannel) =>
  !effect.channels || effect.channels.includes(channel);
const details = (slot: BattleSkill) => slot.manualTier && getGongfaLevel(slot.skillId, slot.manualTier, slot.level);
const enabledEffect = (slot: BattleSkill): Effect | undefined => {
  const row = details(slot);
  if (row && row.form.effect && row.row.effectValues)
    return { skill: row.skill, effect: row.form.effect, values: row.row.effectValues };
};

type Mitigation = NonNullable<BattleLog['mitigation']>;
type Log = (
  actor: string, skill: string, text: string, kind: BattleLog['kind'],
  origin?: BattleLog['origin'], mitigation?: Mitigation,
) => void;
type Damage = (actor: CombatUnit, target: CombatUnit, amount: number, name: string, critical: boolean, origin: 'primary' | 'reflection') => number;

/** Session-local overlay. Legacy buff objects and their opportunity clocks stay owned by runBattle.
 * 「对方行动机会」按阵营计：一方在某回合首次有人行动时，该阵营机会 +1（单挑时等同对手的行动次数）。 */
export class GongfaBattle {
  private actors = new Map<string, ActorState>();
  private sideOrdinals = new Map<BattleSide, number>();
  private sidesActed = new Set<BattleSide>();

  constructor(units: CombatUnit[], private sides: ReadonlyMap<string, BattleSide>,
      private random: () => number, private log: Log,
      private extra?: { markEffect?(effect:object):void; stat(unit:CombatUnit,key:CombatStatId):number; cleanse(unit:CombatUnit,remove:boolean):boolean }) {
    for (const unit of units) {
      const defenses = (unit.defenses ?? []).flatMap((slot) => enabledEffect(slot) ?? []);
      defenses.sort((a, b) => order(a.effect.kind, b.effect.kind) || order(a.skill.id, b.skill.id));
      this.actors.set(unit.id, {
        ordinal: 0, acting: false, defenses, statuses: [], cooldowns: new Map(), spent: new Map(),
        nextProc: new Map(), generated: new Map(), healed: new Map(),
        shieldUntil: unit.buffs.find((buff) => buff.id === 'shield')?.remainingTurns ?? Infinity,
      });
    }
  }

  private state(unit: CombatUnit) {
    return this.actors.get(unit.id)!;
  }

  private stat(unit:CombatUnit,key:CombatStatId){return this.extra?.stat(unit,key)??unit.stats[key];}

  oldestDebuff(unit:CombatUnit): object | undefined {
    return this.state(unit).statuses.find(s=>semantics.cleanse.priority.includes(s.kind)&&s.charges!==0);
  }

  /** 神通净化仅移除一种真实减益，不重置功法冷却或正面状态。 */
  cleanseExternal(unit:CombatUnit,scope:'all'|'aim'|'dotSelf',remove:boolean):boolean {
    const allowed=scope==='aim'?['accuracy_down','evade_down']:scope==='dotSelf'?[]:semantics.cleanse.priority;
    const state=this.state(unit),status=state.statuses.find(s=>allowed.includes(s.kind)&&s.charges!==0);
    if(status){if(remove)state.statuses=state.statuses.filter(s=>s!==status);return true;}
    const legacy=scope==='all'?unit.buffs.find(b=>b.id==='stun'||b.id==='armorBreak'):undefined;
    if(legacy){if(remove)unit.buffs=unit.buffs.filter(b=>b!==legacy);return true;}
    return false;
  }

  private sideOrdinal(unit: CombatUnit) {
    return this.sideOrdinals.get(this.sides.get(unit.id)!) ?? 0;
  }

  private opposingOrdinal(unit: CombatUnit) {
    return this.sideOrdinals.get(this.sides.get(unit.id) === 'ally' ? 'enemy' : 'ally') ?? 0;
  }

  roundStart() {
    this.sidesActed.clear();
  }

  snapshot(unit: CombatUnit): UnitSnapshot['gongfa'] {
    const s = this.state(unit);
    return {
      opportunity: s.ordinal,
      phase: s.acting ? 'acting' : 'between',
      cooldowns: Object.fromEntries(s.cooldowns),
      statuses: s.statuses.flatMap((status) => {
        const includesCurrent = s.acting && status.appliedAt < s.ordinal;
        const remaining = status.expires - s.ordinal + Number(includesCurrent);
        return remaining > 0 && status.charges !== 0 ? [{
          kind: status.kind, sourceSkillId: status.sourceId, remaining, charges: status.charges,
        }] : [];
      }),
    };
  }

  start(unit: CombatUnit) {
    for (const item of this.state(unit).defenses)
      if (item.effect.kind === 'start_shield') this.shield(unit, item, Infinity);
  }

  begin(unit: CombatUnit) {
    const state = this.state(unit);
    state.ordinal++;
    state.acting = true;
    const side = this.sides.get(unit.id)!;
    if (!this.sidesActed.has(side)) {
      this.sidesActed.add(side);
      this.sideOrdinals.set(side, (this.sideOrdinals.get(side) ?? 0) + 1);
    }
  }

  cleanseAtStart(unit: CombatUnit) {
    for (const item of this.state(unit).defenses)
      if (item.effect.kind === 'cleanse_start') this.cleanse(unit, item);
  }

  finish(unit: CombatUnit, opponents: readonly CombatUnit[]) {
    const state = this.state(unit);
    state.acting = false;
    state.statuses = state.statuses.filter((status) => status.expires > state.ordinal);
    for (const enemy of opponents) if (this.state(enemy).shieldUntil <= this.sideOrdinal(unit)) enemy.shield = 0;
    if (unit.health > 0) for (const item of state.defenses) {
      if (item.effect.kind !== 'opening_heal' || !item.effect.opportunities?.includes(state.ordinal)) continue;
      if (!this.ready(unit, item)) continue;
      this.spend(unit, item);
      this.heal(unit, item, unit.stats.health * ratio(item.values.healPctMaxHp));
    }
  }

  choose(unit: CombatUnit) {
    const { ordinal, cooldowns } = this.state(unit);
    const skipped: NonNullable<BattleCastDetails['skipped']> = [];
    for (let offset = 0; offset < unit.skills.length; offset++) {
      const slotIndex = (unit.skillCursor + offset) % unit.skills.length;
      const slot = unit.skills[slotIndex];
      const selected = details(slot);
      if (!selected) throw new Error('[combat] invalid player gongfa');
      const availableAt = cooldowns.get(slot.skillId) ?? 0;
      if (ordinal < availableAt) skipped.push({ slotIndex, availableAt, reason: 'cooldown' });
      else if (unit.spirit < selected.form.spiritCost!) skipped.push({ slotIndex, reason: 'spirit' });
      else return { slotIndex, selected, skipped };
    }
    return { slotIndex: null, selected: undefined, skipped };
  }

  cast(unit: CombatUnit, slot: number, skill: Details) {
    const state = this.state(unit);
    unit.skillCursor = (slot + 1) % unit.skills.length;
    state.cooldowns.set(skill.skill.id, state.ordinal + skill.form.cooldown!);
  }

  private strongest(unit: CombatUnit, kind: GongfaEffectKind, channel?: DamageChannel, casterId?: string) {
    return this.state(unit).statuses.filter((status) =>
      status.kind === kind && status.charges !== 0 &&
      (!channel || matches(status, channel)) && (!casterId || status.casterId === casterId),
    ).sort((a, b) => b.value - a.value || order(a.sourceId, b.sourceId))[0];
  }

  private consume(unit: CombatUnit, kind: GongfaEffectKind, casterId?: string) {
    const status = this.strongest(unit, kind, undefined, casterId);
    if (!status) return 0;
    status.charges = (status.charges ?? 1) - 1;
    if (status.charges === 0) {
      const state = this.state(unit);
      state.statuses = state.statuses.filter((entry) => entry !== status);
    }
    return status.value;
  }

  private applyStatus(caster: CombatUnit, target: CombatUnit, item: Effect) {
    const { effect, values, skill } = item, state = this.state(target);
    const value = values.pct ?? values.pp ?? values.nextDamagePct ?? 0;
    const duration = effect.durationTargetOpportunities ?? effect.durationOwnOpportunities ??
      effect.windowOwnOpportunities ?? effect.windowTargetOpportunities;
    if (!duration) throw new Error(`[combat] missing status duration for ${effect.kind}`);
    const expires = state.ordinal + duration;
    // Independent channel domains overlap only for aggregation. A dual-channel effect
    // remains one status for removal, even if a single-channel effect is stronger.
    const current = state.statuses.find((status) => status.kind === effect.kind &&
      status.charges !== 0 && status.casterId === caster.id &&
      channels.every((channel) => matches(status, channel) === matches(effect, channel)));
    if (current && current.value > value) return;
    const status: Status = {
      kind: effect.kind, sourceId: skill.id, casterId: caster.id, appliedAt: state.ordinal, expires, value,
      channels: effect.channels, charges: effect.charges,
    };
    if (current) {
      if (current.value === value) {
        status.expires = Math.max(status.expires, current.expires);
        if (order(current.sourceId, status.sourceId) < 0) status.sourceId = current.sourceId;
      }
      state.statuses = state.statuses.filter((entry) => entry !== current);
    }
    state.statuses.push(status);
    this.extra?.markEffect?.(status);
    this.log(caster.id, skill.name, `${target.name}获得${effectNames[effect.kind]}。`, 'buff', 'primary');
  }

  private roll(pp: number) {
    return pp >= 100 || (pp > 0 && this.random() < ratio(pp));
  }

  private ready(unit: CombatUnit, item: Effect) {
    const s = this.state(unit), id = item.skill.id;
    return s.ordinal >= (s.nextProc.get(id) ?? 0) &&
      (s.spent.get(id) ?? 0) < (item.effect.uses ?? item.effect.charges ?? Infinity);
  }

  private spend(unit: CombatUnit, item: Effect) {
    const s = this.state(unit), id = item.skill.id;
    s.spent.set(id, (s.spent.get(id) ?? 0) + 1);
    s.nextProc.set(id, s.ordinal + (item.effect.icd ?? 0));
  }

  private cleanse(unit: CombatUnit, item: Effect) {
    if (!this.ready(unit, item)) return;
    for (const kind of semantics.cleanse.priority) {
      const legacy = kind === 'stun' || kind === 'resist_down' ? unit.buffs.find(
        (buff) => buff.id === (kind === 'stun' ? 'stun' : 'armorBreak'),
      ) : undefined;
      const state = this.state(unit);
      const status = state.statuses.filter((s) => s.kind === kind && s.charges !== 0)
        .sort((a, b) => order(a.sourceId, b.sourceId))[0];
      if (!legacy && !status) continue;
      this.spend(unit, item);
      if (this.roll(item.values.chancePp!)) {
        if (legacy && (!status || order(legacy.sourceSkillId ?? '', status.sourceId) <= 0))
          unit.buffs = unit.buffs.filter((buff) => buff !== legacy);
        else state.statuses = state.statuses.filter((s) => s !== status);
        this.log(unit.id, item.skill.name, `${unit.name}净化${kind === 'stun' ? '眩晕' : effectNames[kind as GongfaEffectKind]}。`, 'buff', 'primary');
      } else this.log(unit.id, item.skill.name, '净化未成功，进入内置冷却。', 'buff', 'primary');
      return;
    }
    if(this.extra?.cleanse(unit,false)){
      this.spend(unit,item);
      if(this.roll(item.values.chancePp!)){
        this.extra.cleanse(unit,true);
        this.log(unit.id,item.skill.name,`${unit.name}净化一项妖兽神通减益。`,'buff','primary');
      }else this.log(unit.id,item.skill.name,'净化未成功，进入内置冷却。','buff','primary');
    }
  }

  attack(unit: CombatUnit) {
    return this.stat(unit,'attack') *
      (1 + ratio(Math.min(20, this.strongest(unit, 'attack_up')?.value ?? 0))) *
      (1 - ratio(Math.min(15, this.strongest(unit, 'attack_down')?.value ?? 0))) *
      (unit.buffs.some((buff) => buff.id === 'attackUp') ? rules.attackBuffFactor : 1);
  }

  resistance(unit: CombatUnit, channel: DamageChannel, penetration = 0) {
    const panel = this.stat(unit,channel === 'physical' ? 'physicalResist' : 'magicResist');
    return Math.max(0, panel *
      (1 + ratio(Math.min(15, this.strongest(unit, 'resist_up', channel)?.value ?? 0))) *
      (1 - ratio(Math.min(30, this.strongest(unit, 'resist_down', channel)?.value ?? 0))) *
      (unit.buffs.some((buff) => buff.id === 'armorBreak') ? rules.armorBreakFactor : 1) *
      (1 - ratio(Math.min(35, penetration))));
  }

  hitAndCrit(actor: CombatUnit, target: CombatUnit, selected?: Details, petAccuracy = 0, critBonus = 0) {
    const castAccuracy = selected?.form.effect?.kind === 'cast_accuracy' ? selected.row.effectValues?.pp ?? 0 : 0;
    const accuracy = Math.max(0, this.stat(actor,'accuracy') - Math.min(10, this.strongest(actor, 'accuracy_down')?.value ?? 0))
      + castAccuracy + petAccuracy + this.consume(actor, 'next_accuracy');
    const nextCrit = this.consume(actor, 'next_crit');
    return this.rollAttack(target, accuracy, actor.stats.crit + nextCrit + critBonus);
  }

  artifactRoll(actor: CombatUnit, target: CombatUnit, penalty: number, random: () => number) {
    const accuracy = Math.max(0, this.stat(actor, 'accuracy') - Math.min(10, this.strongest(actor, 'accuracy_down')?.value ?? 0));
    return this.rollAttack(target, accuracy + penalty, actor.stats.crit, random);
  }

  rollAttack(target: CombatUnit, accuracy: number, critical: number, random = this.random) {
    const constant = this.state(target).defenses.reduce((sum, def) =>
      sum + (def.effect.kind === 'constant_evade' ? def.values.pp! : 0), 0);
    const evadeUp = Math.min(Math.max(0, 12 - constant), this.strongest(target, 'evade_up')?.value ?? 0);
    const evade = Math.max(0, this.stat(target,'evade') + evadeUp - Math.min(12, this.strongest(target, 'evade_down')?.value ?? 0));
    const hit = Math.max(rules.hitMin, Math.min(rules.hitMax, ratio(accuracy - evade)));
    if (random() >= hit) return { landed: false, critical: false };
    const critResist = Math.max(0, target.stats.critResist - Math.min(12, this.strongest(target, 'crit_resist_down')?.value ?? 0));
    const crit = Math.max(0, Math.min(rules.critMax, ratio(critical - critResist)));
    return { landed: true, critical: random() < crit };
  }

  petDamage(target: CombatUnit, channel: DamageChannel, attack: number, critical: boolean) {
    const {factor, crit} = this.reduction(target, channel, critical, false);
    return Math.max(rules.minimumDamage, Math.round(
      attack * rules.resistScale / (rules.resistScale + this.resistance(target, channel)) * factor * crit));
  }

  artifactDamage(actor: CombatUnit, target: CombatUnit, channel: DamageChannel, base: number,
    critical: boolean, penetration: number, magicFactor: number) {
    const {factor, crit} = this.reduction(target, channel, critical, true, artifactCriticalBonus(actor));
    const resist = this.resistance(target, channel) * (1 - penetration);
    for (const item of this.state(target).defenses) {
      if (item.effect.kind === 'opening_reduction' && this.ready(target, item) && matches(item.effect, channel))
        this.spend(target, item);
    }
    return Math.max(rules.minimumDamage, Math.round(base * rules.resistScale / (rules.resistScale + resist) *
      factor * crit * magicFactor));
  }

  private reduction(unit: CombatUnit, channel: DamageChannel, critical: boolean, primary: boolean, bonus = 0) {
    const sources: Mitigation['sources'] = [];
    let strongestExtra: Mitigation['sources'][number] | undefined;
    for (const item of this.state(unit).defenses) {
      const { effect, values, skill } = item;
      const pct = values.pct ?? 0;
      if (!matches(effect, channel) || pct <= 0) continue;
      if (effect.kind === 'constant_reduction' ||
          (effect.kind === 'mana_condition_reduction' && unit.stats.spirit > 0 &&
            unit.spirit / unit.stats.spirit >= ratio(effect.thresholdSpiritPp)) ||
          (primary && effect.kind === 'opening_reduction' && this.ready(unit, item)))
        sources.push({ skillId: skill.id, name: skill.name, pct });
      if (primary && critical && effect.kind === 'crit_extra_reduction' && pct > (strongestExtra?.pct ?? 0))
        strongestExtra = { skillId: skill.id, name: skill.name, pct };
    }
    const capped = Math.min(25, sources.reduce((total, source) => total + source.pct, 0));
    const extra = strongestExtra?.pct ?? 0;
    const legacy = unit.buffs.find((buff) => buff.id === 'defense');
    const legacyFactor = legacy ? 1 - (legacy.defenseReduction ?? rules.defenseBuffReduction) : 1;
    const criticalExtra: Mitigation | undefined = strongestExtra && {
      channel, kind: 'critical_extra', totalPct: extra, sources: [strongestExtra],
    };
    return {
      factor: legacyFactor * (1 - ratio(capped)),
      crit: critical ? 1 + (rules.critMultiplier + bonus - 1) * (1 - ratio(extra)) : 1,
      incoming: { channel, kind: 'incoming', totalPct: capped, sources } as const,
      criticalExtra,
    };
  }

  private logReduction(unit: CombatUnit, reduction: Mitigation, origin: 'primary' | 'reflection') {
    if (!reduction.sources.length) return;
    const name = reduction.channel === 'physical' ? '物理' : '仙术';
    const label = reduction.kind === 'incoming' ? '分量减伤' : '额外暴伤削减';
    this.log(unit.id, reduction.sources.map((source) => source.name).join('、'),
      `${name}${label} ${reduction.totalPct}%。`, 'buff', origin, reduction);
  }

  damage(actor: CombatUnit, target: CombatUnit, effectiveAttack: number, coefficient: number,
      weights: Record<DamageChannel, number>, critical: boolean, preCastHp: number, selected?: Details,
      observeRaw?: (raw: Record<DamageChannel, number>) => void, magicFactor = 1,
      observeMitigated?: (components:Record<DamageChannel,number>)=>void) {
    const effect = selected?.form.effect, values = selected?.row.effectValues;
    const condition = effect?.kind === 'conditional_damage' ? GONGFA_CONDITIONS[effect.predicate!] : undefined;
    const applies = condition?.sample === 'before_cast'
      ? preCastHp / target.stats.health <= ratio(condition.targetHpPp)
      : condition?.sample === 'before_damage' &&
        (!!this.strongest(target, 'resist_down', condition.channel) || target.buffs.some((buff) => buff.id === 'armorBreak'));
    const conditional = applies ? values?.pct : 0;
    const markSource = this.strongest(target, 'spirit_mark', undefined, actor.id);
    const mark = this.consume(target, 'spirit_mark', actor.id);
    if (markSource) this.log(actor.id, getGongfa(markSource.sourceId)!.name, `灵契印触发，本次伤害 +${mark}%。`, 'buff', 'primary');
    const outgoing = Math.min(20, this.consume(actor, 'outgoing_damage_down'));
    const common = effectiveAttack * coefficient *
      (1 + ratio(conditional)) * (1 + ratio(mark)) * (1 - ratio(outgoing));
    observeRaw?.({physical: common * weights.physical, magic: common * weights.magic});
    let sum = 0;
    const components={physical:0,magic:0};
    for (const channel of channels) {
      if (!weights[channel]) continue;
      const penetration = effect?.kind === 'penetration' && matches(effect, channel) ? values?.pct : 0;
      const { factor, crit, incoming, criticalExtra } = this.reduction(target, channel, critical, true, artifactCriticalBonus(actor));
      this.logReduction(target, incoming, 'primary');
      if (criticalExtra) this.logReduction(target, criticalExtra, 'primary');
      components[channel] = common * weights[channel] * rules.resistScale /
        (rules.resistScale + this.resistance(target, channel, penetration) * (1 - artifactPenetration(actor, channel))) * crit * factor * (channel === 'magic' ? magicFactor : 1);
      sum+=components[channel];
    }
    for (const item of this.state(target).defenses)
      if (item.effect.kind === 'opening_reduction' && this.ready(target, item) &&
          channels.some((channel) => weights[channel] > 0 && matches(item.effect, channel)))
        this.spend(target, item);
    observeMitigated?.(components);
    return Math.max(rules.minimumDamage, Math.round(sum));
  }

  miss(actor: CombatUnit, target: CombatUnit) {
    for (const item of this.state(target).defenses) {
      if (!this.ready(target, item)) continue;
      if (item.effect.kind === 'cleanse_on_evade') this.cleanse(target, item);
      if (item.effect.kind === 'shield_on_evade') {
        this.spend(target, item);
        this.shield(target, item, this.sideOrdinal(actor) + item.effect.shieldLifetimeEnemyOpportunities!);
      }
    }
  }

  afterHit(actor: CombatUnit, target: CombatUnit, hpDamage: number, spiritSpent: number, selected?: Details) {
    if (actor.health <= 0 || !selected?.form.effect || !selected.row.effectValues) return;
    const item = { skill: selected.skill, effect: selected.form.effect, values: selected.row.effectValues };
    const { skill, effect, values } = item;
    if (effect.kind === 'life_steal' && hpDamage > 0) {
      this.heal(actor, item, hpDamage * ratio(values.pctActualHpDamage), values.castCapPctMaxHp);
    } else if (effect.kind === 'spirit_refund_on_hit') {
      this.restore(actor, skill.name, Math.min(spiritSpent, values.amount!));
    } else if (effect.event === 'after_hit' && effect.kind === 'shield_on_hit') {
      this.shield(actor, item, this.sideOrdinal(target) + effect.shieldLifetimeEnemyOpportunities!);
    } else if (effect.event === 'after_hit' && (effect.target === 'self' || target.health > 0) &&
        this.roll(values.chancePp ?? 100)) {
      this.applyStatus(actor, effect.target === 'self' ? actor : target, item);
    }
  }

  afterDamage(actor: CombatUnit, target: CombatUnit, hpDamage: number, commit: Damage, origin:BattleLog['origin']='primary') {
    if (hpDamage <= 0 || target.health <= 0) return;
    const hp = target.health / target.stats.health;
    for (const item of this.state(target).defenses) {
      if (!this.ready(target, item)) continue;
      const { effect, values, skill } = item;
      if (effect.kind === 'threshold_shield' && hp <= ratio(effect.thresholdHpPp)) {
        this.spend(target, item);
        this.shield(target, item, Infinity);
      } else if (effect.kind === 'mana_on_damage') {
        this.spend(target, item);
        this.restore(target, skill.name, values.amount!);
      } else if (effect.kind === 'reflect' && actor.health > 0 && origin==='primary') {
        this.spend(target, item);
        const raw = Math.min(hpDamage * ratio(values.pctActualHpDamage),
          target.stats.attack * ratio(values.capPctSelfAttack), actor.stats.health * ratio(effect.enemyMaxHpCapPp));
        const mitigation = rules.resistScale / (rules.resistScale + this.resistance(actor, 'physical'));
        const reduction = this.reduction(actor, 'physical', false, false);
        const damage = Math.round(raw * mitigation * reduction.factor);
        if (damage > 0) {
          this.logReduction(actor, reduction.incoming, 'reflection');
          commit(target, actor, damage, skill.name, false, 'reflection');
        }
      }
    }
  }

  companionResistance(target: CombatUnit) {
    return this.resistance(target, 'physical');
  }

  companionShield(owner: CombatUnit, proposed: number, duration: number) {
    this.mergeShield(owner, Math.round(proposed), this.opposingOrdinal(owner) + duration);
  }

  private mergeShield(unit: CombatUnit, proposed: number, until: number) {
    const s = this.state(unit);
    if (proposed < unit.shield || proposed <= 0) return 0;
    const growth = proposed - unit.shield;
    if (growth > 0 || until > s.shieldUntil) {
      unit.shield = proposed;
      s.shieldUntil = until;
      unit.buffs = unit.buffs.filter((buff) => buff.id !== 'shield');
    }
    return growth;
  }

  private shield(unit: CombatUnit, item: Effect, until: number) {
    const state = this.state(unit), id = item.skill.id, cap = item.effect.battleShieldGeneratedCapPctMaxHp;
    const prior = state.generated.get(id) ?? 0;
    const budget = cap === undefined ? Infinity : Math.max(0, Math.round(unit.stats.health * ratio(cap)) - prior);
    const desired = Math.round(unit.stats.health * ratio(Math.min(20, item.values.shieldPctMaxHp!)));
    if (budget === 0 && desired > unit.shield) return;
    const growth = this.mergeShield(unit, Math.min(desired, unit.shield + budget), until);
    if (growth > 0) {
      state.generated.set(id, prior + growth);
      this.log(unit.id, item.skill.name, `护盾增加 ${growth}，剩余 ${unit.shield}。`, 'shield', 'primary');
    }
  }

  private heal(unit: CombatUnit, item: Effect, proposed: number, perCastCap?: number) {
    const s = this.state(unit), id = item.skill.id, max = unit.stats.health;
    const healed = s.healed.get(id) ?? 0;
    const cap = item.effect.battleHealCapPctMaxHp;
    const amount = Math.min(Math.round(proposed * artifactHealingFactor(unit)), max - unit.health,
      perCastCap === undefined ? Infinity : max * ratio(perCastCap),
      cap === undefined ? Infinity : Math.max(0, max * ratio(cap) - healed));
    if (amount > 0) {
      unit.health += amount;
      s.healed.set(id, healed + amount);
      this.log(unit.id, item.skill.name, `恢复生命 ${amount}。`, 'recover', 'primary');
    }
  }

  private restore(unit: CombatUnit, name: string, amount: number) {
    const restored = Math.min(amount, unit.stats.spirit - unit.spirit);
    if (restored <= 0) return;
    unit.spirit += restored;
    this.log(unit.id, name, `恢复神识 ${restored}。`, 'recover', 'primary');
  }
}

const effectNames: Record<GongfaEffectKind, string> = {
  spirit_refund_on_hit: '回神', next_accuracy: '下次命中提升', resist_down: '抗性降低',
  attack_up: '攻击提升', conditional_damage: '条件增伤', penetration: '穿透',
  attack_down: '攻击降低', life_steal: '吸血', spirit_mark: '灵契印', resist_up: '抗性提升',
  outgoing_damage_down: '输出削弱', shield_on_hit: '命中护盾', cast_accuracy: '本次命中提升',
  next_crit: '下次暴击提升', accuracy_down: '命中降低', evade_down: '闪避降低',
  crit_resist_down: '抗暴降低', evade_up: '闪避提升', start_shield: '开场护盾',
  opening_reduction: '开场减伤', crit_extra_reduction: '暴击额外伤害减免', cleanse_start: '行前净化',
  threshold_shield: '低血护盾', opening_heal: '开场治疗', constant_reduction: '常驻减伤',
  reflect: '反震', mana_on_damage: '受伤回神', mana_condition_reduction: '神识充盈减伤',
  constant_evade: '常驻闪避', shield_on_evade: '闪避护盾', cleanse_on_evade: '闪避净化',
};

export const gongfaEffectName = (kind: GongfaEffectKind) => effectNames[kind];
