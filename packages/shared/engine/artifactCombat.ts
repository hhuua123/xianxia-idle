import rules from '../config/artifactCombat.json';
import catalog from '../config/artifacts.json';
import { deepFreeze } from './configValidate';
import type { ArtifactBuild } from './artifactRules';
import type { BattleLog, BattleSeed, CombatUnit, CombatStatId, UnitSnapshot } from '../types/combat';
import type { DamageChannel } from './gongfaConfig';
import { keyedUniform } from './prng';

type Unit = CombatUnit;
type Channel = DamageChannel;
type StatusKind = '灼烧' | '冰封' | '迟缓' | '破甲' | '蚀灵' | '回神压制' | '双抗' | '护盾' | '镜花';
type Status = {
  kind: StatusKind;
  owner: Unit;
  turns: number;
  value: number;
  reflect?: number;
  charges?: number;
  onExpire?: number;
};
type Receiver = {
  crossed?: boolean;
  damage: number;
  lowered: boolean;
  killed: boolean;
  reflected: number;
  mirrored?: Status;
};
interface Action {
  actor: Unit;
  target?: Unit;
  cast: boolean;
  attack: boolean;
  critical: boolean;
  receivers: Map<Unit, Receiver>;
  initial: Set<Status>;
  low: boolean;
}
interface Host {
  speed(unit: Unit): number;
  enemies(unit: Unit): Unit[];
  attack(unit: Unit): number;
  roll(
    actor: Unit,
    target: Unit,
    channel: Channel,
    random: () => number,
  ): { landed: boolean; critical: boolean };
  damage(
    actor: Unit,
    target: Unit,
    channel: Channel,
    base: number,
    critical: boolean,
    penetration: number,
  ): number;
  commit(
    actor: Unit,
    target: Unit,
    amount: number,
    name: string,
    critical: boolean,
    channel?: Channel,
    limit?: number,
  ): { dealt: number; applied: number };
  log(actor: Unit, name: string, text: string, kind: BattleLog['kind'], target: Unit): void;
  cleanse(unit: Unit): boolean;
}
deepFreeze(rules);
if (
  rules.skills.length !== 12 ||
  rules.triggers.length !== 8 ||
  rules.skills.some(
    (s, i) =>
      s.name !== catalog.skills[i]?.name ||
      s.branches.length !== catalog.skills[i]?.branches.length ||
      s.targets < 0 ||
      s.targets > 6 ||
      s.duration < 0 ||
      s.duration > 3 ||
      s.base <= 0 ||
      s.step < 0,
  ) ||
  rules.triggers.some((s, i) => s.name !== catalog.triggers[i]?.name || s.threshold < 1 || s.cooldown < 1) ||
  rules.special.some((s, i) => s.name !== catalog.runes[i + 18]?.name)
)
  throw Error('Invalid artifact combat configuration');
const cap = rules.caps;
const pct = (n: number) => n / 100;
const scale = (v: { base: number; step: number }, x: number) => v.base + v.step * x;
const negative = new Set<StatusKind>(['灼烧', '冰封', '迟缓', '破甲', '蚀灵', '回神压制']);
function passive(u: Unit, id: number, base: number, step: number) {
  const b = u.artifact;
  return b?.passive === id ? base + step * (b.passiveLevel - 1) : 0;
}
function special(u: Unit, id: number) {
  const rune = u.artifact?.runes.find((r) => r.id === id);
  return rune ? scale(rules.special[id - 18], rune.grade - 2) : 0;
}
function rune(u: Unit, id: number) {
  const r = u.artifact?.runes.find((r) => r.id === id);
  return r ? catalog.runes[id].values[r.grade] : 0;
}
export function artifactCriticalBonus(u: Unit) {
  return pct(Math.min(cap.critical, passive(u, 5, 10, 2.5) + rune(u, 6)));
}
export function artifactHealingFactor(u: Unit) {
  return special(u, 23) && u.health < u.stats.health * 0.3 ? 0.8 : 1;
}
export function artifactPenetration(u: Unit, channel: Channel, extra = 0) {
  return pct(Math.min(cap.ignore, extra + (channel === 'physical' ? rune(u, 9) : 0)));
}

export function validCombatArtifact(b: ArtifactBuild): boolean {
  const inRange = (n: number, min: number, max: number) => Number.isInteger(n) && n >= min && n <= max;
  return (
    !!b &&
    typeof b.name === 'string' &&
    inRange(b.level, b.skill < 0 ? 0 : 1, b.skill < 0 ? 0 : 5) &&
    inRange(b.passiveLevel, b.passive < 0 ? 0 : 1, b.passive < 0 ? 0 : 5) &&
    inRange(b.skill, -1, 19) &&
    inRange(b.passive, -1, 23) &&
    (b.skill < 0 ? b.trigger === -1 : inRange(b.trigger, b.skill >= 12 ? -1 : 0, 7)) &&
    inRange(b.branch, -1, b.level < 5 ? -1 : catalog.skills[b.skill].branches.length - 1) &&
    Array.isArray(b.runes) &&
    b.runes.every((r) => !!r && inRange(r.id, 0, 23) && inRange(r.grade, r.id >= 18 ? 2 : 0, 5)) &&
    new Set(b.runes.map((r) => r.id)).size === b.runes.length &&
    b.runes.filter((r) => r.id >= 18).length <= 1
  );
}

class Runtime {
  effects: Status[] = [];
  count = 0;
  next = 0;
  stacks = 0;
  thawed = 0;
  counterRound = 0;
  revived = false;
  resisted = false;
}

/** Each instance lives only for a single battle. Derived hits never enter the primary action ledger. */
export class ArtifactCombat {
  private readonly states = new Map<Unit, Runtime>();
  private readonly petOwners = new Map<Unit, Unit>();
  private action?: Action;
  private drawIndex = 0;
  // Resolve cross-system cleansing in insertion order, independently of combat log verbosity.
  private readonly applied = new WeakMap<object, number>();
  private serial = 0;
  markEffect(effect: object) {
    this.applied.set(effect, ++this.serial);
  }
  oldestDebuff(u: Unit): object | undefined {
    return this.state(u).effects.find((s) => negative.has(s.kind));
  }
  age(effect: object) {
    return this.applied.get(effect) ?? 0;
  }
  private turn = 0;
  private readonly mode: number;
  private readonly directCap: number;
  constructor(
    private units: Unit[],
    private seed: BattleSeed,
    private host: Host,
    private pvp: boolean,
  ) {
    for (const u of units) {
      this.states.set(u, new Runtime());
      if (u.petBond) this.petOwners.set(u, units.find((v) => v.id === u.petBond!.ownerId)!);
    }
    this.mode = pvp ? rules.pvpMultiplier : 1;
    this.directCap = pct(pvp ? cap.pvp : cap.pve);
  }

  // Separate nonce domain: normal attacks keep their original stream and replay draw count.
  private random = () => keyedUniform(this.seed.keyLow, this.seed.keyHigh, 0x80000000 + this.drawIndex++);
  private state(u: Unit) {
    return this.states.get(u)!;
  }
  private effect(u: Unit, kind: StatusKind) {
    return this.state(u).effects.find((e) => e.kind === kind);
  }
  private amount(u: Unit, kind: StatusKind) {
    return this.state(u).effects.reduce((max, e) => (e.kind === kind ? Math.max(max, e.value) : max), 0);
  }
  private remove(u: Unit, e: Status) {
    this.state(u).effects = this.state(u).effects.filter((x) => x !== e);
  }
  private add(
    owner: Unit,
    u: Unit,
    kind: StatusKind,
    turns: number,
    value: number,
    extra: Partial<Pick<Status, 'onExpire' | 'reflect' | 'charges'>> = {},
  ) {
    const prior = this.state(u).effects.find((e) => e.kind === kind && e.owner === owner);
    if (prior && kind !== '护盾') {
      if (prior.value > value) {
        prior.turns = Math.max(prior.turns, turns);
        return;
      }
      this.remove(u, prior);
    }
    const effect = { owner, kind, turns, value, ...extra };
    this.state(u).effects.push(effect);
    if (negative.has(kind)) this.markEffect(effect);
    this.host.log(owner, kind, u.name + '获得「' + kind + '」' + turns + '轮。', 'buff', u);
  }
  snapshot(u: Unit): Pick<UnitSnapshot, 'artifact'> {
    const s = this.state(u);
    return !s.effects.length && !u.artifact
      ? {}
      : {
          artifact: {
            charges: s.count,
            stacks: s.stacks,
            statuses: s.effects.map((e) => ({
              label: e.kind,
              remaining: e.turns,
              value: e.value,
              ...(e.charges === undefined ? {} : { charges: e.charges }),
            })),
          },
        };
  }
  stat(u: Unit, key: CombatStatId, base: number) {
    switch (key) {
      case 'attack':
        return base * (1 + pct(this.state(u).stacks * passive(u, 8, 1, 0.25)));
      case 'physicalResist':
      case 'magicResist':
        return (
          (base + Math.min(cap.resistance, this.amount(u, '双抗'))) *
          (1 - pct(Math.min(cap.shred, this.amount(u, key === 'physicalResist' ? '破甲' : '蚀灵'))))
        );
      case 'speed':
        return base * (1 - pct(this.amount(u, '迟缓')));
      case 'qiRecovery':
        return base * (1 - pct(this.amount(u, '回神压制')));
      default:
        return base;
    }
  }
  activeDamageFactor(actor: Unit, target: Unit) {
    const a = this.action;
    if (!a || a.actor !== actor) return 1;
    const owner = this.petOwners.get(actor);
    if (owner) return 1 + pct(special(owner, 21));
    const bonus =
      (a.low ? passive(actor, 9, 10, 2) : 0) +
      (this.turn <= 2 ? passive(actor, 15, 10, 2.5) : 0) +
      (target.health < target.stats.health * 0.3 ? passive(actor, 13, 12, 3) : 0) +
      (actor.health < actor.stats.health * 0.3 ? special(actor, 23) : 0) +
      (a.cast ? passive(actor, 14, 6, 1.5) + special(actor, 20) : 0);
    return 1 + pct(Math.min(cap.outgoing, bonus));
  }
  shieldValue(u: Unit) {
    return this.state(u).effects.reduce((n, e) => n + (e.kind === '护盾' ? e.value : 0), 0);
  }
  absorb(u: Unit, damage: number) {
    let left = damage;
    for (const shield of this.state(u)
      .effects.filter((e) => e.kind === '护盾')
      .sort((a, b) => a.turns - b.turns)) {
      const absorbed = Math.min(left, shield.value);
      shield.value -= absorbed;
      left -= absorbed;
      if (shield.value <= 0) this.remove(u, shield);
      if (!left) break;
    }
    return damage - left;
  }
  private shield(u: Unit, amount: number, turns: number, onExpire = 0) {
    const value = Math.min(
      Math.round(amount),
      Math.floor(u.stats.health * pct(cap.shield)) - this.shieldValue(u),
    );
    if (value <= 0) return;
    this.state(u).effects.push({ owner: u, kind: '护盾', turns, value, onExpire });
    this.host.log(u, '法宝护盾', '凝成护盾 ' + value + '，持续 ' + turns + ' 轮。', 'shield', u);
  }
  private heal(u: Unit, proposed: number, name: string) {
    if (u.health <= 0) return 0;
    const value = Math.min(
      Math.round(proposed * artifactHealingFactor(u)),
      Math.floor(u.stats.health * pct(cap.heal)),
    );
    const amount = Math.min(value, u.stats.health - u.health);
    u.health += amount;
    if (amount > 0) this.host.log(u, name, '恢复生命 ' + amount + '。', 'recover', u);
    return value - amount;
  }
  private restore(u: Unit, value: number, name: string) {
    const amount = Math.min(u.stats.spirit - u.spirit, value);
    u.spirit += amount;
    if (amount > 0) this.host.log(u, name, '恢复神识 ' + amount + '。', 'recover', u);
  }
  deathProtection(u: Unit) {
    const s = this.state(u),
      rate = special(u, 19);
    if (!rate || s.revived || u.health > 0 || u.reviveBlocked) return;
    s.revived = true;
    u.health = Math.max(1, Math.round(u.stats.health * pct(rate)));
    this.host.log(u, '涅槃', '致命一击，涅槃保留 ' + u.health + ' 点生命。', 'recover', u);
  }
  resistControl(u: Unit) {
    if (u.controlImmune) return true;
    const s = this.state(u),
      rate = special(u, 22);
    if (!rate || s.resisted) return false;
    s.resisted = true;
    if (this.random() >= pct(rate)) return false;
    this.host.log(u, '神魂稳固', '免疫此次控制。', 'buff', u);
    return true;
  }
  cleanse(u: Unit, remove: boolean) {
    const e = this.state(u).effects.find((s) => negative.has(s.kind));
    if (e && remove) this.remove(u, e);
    return !!e;
  }
  private freeze(owner: Unit, u: Unit, branch: number, chance: number) {
    const s = this.state(u);
    if (branch === 1) {
      this.add(owner, u, '迟缓', 2, rules.ice.slowBranch);
      return;
    }
    if (this.random() >= pct(chance)) return;
    if (
      u.controlImmune ||
      u.monsterTier === 'boss' ||
      u.isPlayer ||
      u.id === 'player' ||
      u.artifact ||
      (this.pvp && !u.petBond)
    ) {
      this.add(owner, u, '迟缓', 2, rules.ice.slow);
      return;
    }
    if (!s.thawed && !this.resistControl(u)) this.add(owner, u, '冰封', 1, 1);
  }
  frozen(u: Unit) {
    return !!this.effect(u, '冰封');
  }
  private alive(owner: Unit) {
    return owner.health > 0 && this.host.enemies(owner).some((u) => u.health > 0);
  }
  private cast(owner: Unit, preferred?: Unit) {
    const b = owner.artifact!;
    if (!this.alive(owner) || b.skill < 0 || b.skill >= rules.skills.length) return false;
    const enemies = this.host.enemies(owner).filter((t) => t.health > 0);
    const target = enemies.find((u) => u === preferred) ?? enemies[0];
    const pet = this.units.find((u) => this.petOwners.get(u) === owner && u.health > 0);
    if (b.skill === 10 && !pet) return false;
    const rule = rules.skills[b.skill],
      trigger = rules.triggers[b.trigger];
    const x = b.level - 1,
      branch = b.level === 5 ? b.branch : -1;
    const base = scale(rule, x),
      [first, second] = rule.branches;
    const strength = pct(catalog.triggers[b.trigger].strength);
    const H = owner.stats.health,
      M = owner.stats.spirit;
    const attack = this.host.attack(owner);
    const name = rule.name;
    const state = this.state(owner);
    state.count = 0;
    state.next = this.turn + trigger.cooldown;
    this.host.log(
      owner,
      name,
      b.name + ' · ' + trigger.name + '，施展「' + name + '」。',
      'cast',
      rule.targets ? target : owner,
    );
    const budget = new Map<Unit, number>();
    const strike = (u: Unit, channel: Channel, coeff: number, ignore = 0, source = owner) => {
      if (!u.health || !source.health || !owner.health) return;
      const room = budget.get(u) ?? Math.floor(u.stats.health * this.directCap);
      if (room <= 0) return;
      const roll = this.host.roll(source, u, channel, this.random);
      if (!roll.landed) {
        this.host.log(source, name, u.name + '避开法宝。', 'miss', u);
        return;
      }
      const raw = (source === owner ? attack : this.host.attack(source)) * pct(coeff) * strength * this.mode;
      const amount = this.host.damage(
        source,
        u,
        channel,
        raw,
        roll.critical,
        artifactPenetration(source, channel, ignore),
      );
      const hit = this.host.commit(source, u, amount, name, roll.critical, channel, room);
      budget.set(u, room - hit.applied);
      return hit.dealt;
    };
    switch (b.skill) {
      case 0: {
        let stolen = 0;
        const hits = branch === 0 ? 4 : branch === 1 ? 1 : rule.hits!;
        for (let i = 0; i < hits && target.health > 0; i++) {
          stolen +=
            strike(
              target,
              'physical',
              branch === 0 ? first : branch === 1 ? second : base,
              branch === 2 ? rule.branches[2] : 0,
            ) ?? 0;
        }
        if (branch === 3)
          this.heal(owner, Math.min(stolen * pct(rule.branches[3]), H * pct(cap.lifesteal)), name);
        break;
      }
      case 1: {
        strike(target, 'magic', branch === 0 && target.health < 0.4 * target.stats.health ? first : base);
        const other = enemies.find((u) => u !== target && u.health > 0);
        if (branch === 1 && other) strike(other, 'magic', second);
        break;
      }
      case 2:
        for (const u of branch === 1 ? [target] : enemies.slice(0, rule.targets)) {
          if (strike(u, 'magic', branch === 1 ? second : base) !== undefined && u.health > 0)
            this.add(
              owner,
              u,
              '灼烧',
              branch === 0 ? first : rule.duration,
              attack * pct(scale(rules.burn, x)) * strength * this.mode,
            );
        }
        break;
      case 3:
        if (strike(target, 'magic', branch === 1 ? second : base) !== undefined && target.health > 0)
          this.freeze(owner, target, branch, branch === 0 ? first : scale(rules.ice, x));
        break;
      case 4:
      case 5: {
        const physical = b.skill === 4,
          quake = physical && branch === 1;
        for (const u of quake ? enemies.slice(0, rule.targets) : [target]) {
          if (strike(u, physical ? 'physical' : 'magic', quake ? second : base) === undefined || !u.health)
            continue;
          this.add(
            owner,
            u,
            physical ? '破甲' : '蚀灵',
            rule.duration,
            quake ? 20 : branch === 0 ? first : scale(rules.resist, x),
          );
          if (!physical && branch === 1) this.add(owner, u, '回神压制', 2, second);
        }
        break;
      }
      case 6:
        this.shield(
          owner,
          H * pct(base + (branch === 0 ? first : 0)) * strength,
          rule.duration,
          branch === 1 ? pct(second) : 0,
        );
        break;
      case 7: {
        const overflow = this.heal(owner, H * pct(base) * strength, name);
        if (branch === 0) this.shield(owner, overflow * pct(first), rule.duration);
        if (branch === 1) this.restore(owner, Math.round(M * pct(second) * strength), name);
        break;
      }
      case 8:
        if (strike(target, 'magic', base) !== undefined && target.health > 0) {
          const amount = Math.min(
            target.spirit,
            Math.floor(target.stats.spirit * pct(cap.drain)),
            Math.round(M * pct(branch === 0 ? first : scale(rules.drain, x)) * strength),
          );
          target.spirit -= amount;
          this.host.log(owner, name, target.name + '神识 −' + amount + '。', 'control', target);
          this.restore(owner, amount, name);
          if (branch === 1) this.add(owner, target, '回神压制', rule.duration, second);
        }
        break;
      case 9: {
        let removed = 0;
        for (let i = 0; i < (branch === 0 ? first : 1); i++) {
          if (!this.host.cleanse(owner)) break;
          removed++;
        }
        if (removed) this.host.log(owner, name, '净化 ' + removed + ' 项减益。', 'buff', owner);
        else if (branch === 1) this.shield(owner, H * pct(second) * strength, rule.duration);
        this.add(owner, owner, '双抗', rule.duration, Math.min(cap.resistance, base * strength));
        break;
      }
      case 10:
        strike(target, 'physical', base, 0, pet!);
        if (branch === 0) strike(target, 'physical', first);
        if (branch === 1) this.shield(owner, H * pct(second) * strength, rule.duration);
        break;
      case 11:
        this.add(owner, owner, '镜花', rule.duration, branch === 1 ? second : base, {
          charges: branch === 1 ? 2 : 1,
          reflect:
            branch === 1 ? 0 : pct(branch === 0 ? first : scale(rules.mirror, x)) * strength * this.mode,
        });
        break;
    }
    return true;
  }
  private trigger(u: Unit, id: number, target?: Unit) {
    const b = u.artifact;
    if (!b || b.skill < 0 || b.skill >= rules.skills.length || b.trigger !== id || !this.alive(u)) return;
    const state = this.state(u),
      def = rules.triggers[id];
    if (id === 4 && state.next) return;
    state.count = Math.min(state.count + 1, def.threshold);
    if (state.count === def.threshold && this.turn >= state.next) this.cast(u, target);
  }
  private ordered(list: Unit[]) {
    // units are initially allied slots followed by enemy slots, stable sort preserves ties.
    return [...list].sort((a, b) => this.host.speed(b) - this.host.speed(a));
  }
  opening() {
    for (const u of this.ordered(this.units)) this.trigger(u, 0);
  }
  begin(actor: Unit, turn: number) {
    this.turn = turn;
    if (actor.artifact?.trigger === 1 && turn % rules.triggers[1].threshold === 0) this.cast(actor);
    this.action = {
      actor,
      cast: false,
      attack: false,
      critical: false,
      receivers: new Map(),
      initial: new Set(this.state(actor).effects),
      low: actor.health < actor.stats.health * 0.4,
    };
  }
  register(actor: Unit, target: Unit, cast: boolean, attack: boolean) {
    if (this.action?.actor !== actor) return;
    this.action.target = target;
    this.action.cast = cast;
    this.action.attack = attack;
    if (attack) this.receiver(target);
  }
  private receiver(u: Unit) {
    const records = this.action!.receivers;
    let r = records.get(u);
    if (!r) {
      r = { damage: 0, lowered: false, killed: false, reflected: 0 };
      records.set(u, r);
    }
    return r;
  }
  /** A single mirror charge covers every segment in the same action, including mixed channels. */
  mitigate(actor: Unit, target: Unit, damage: number) {
    if (this.action?.actor !== actor) return damage;
    const r = this.receiver(target);
    const mirror = r.mirrored ?? this.effect(target, '镜花');
    if (!mirror) return damage;
    if (!r.mirrored) {
      r.mirrored = mirror;
      mirror.charges = (mirror.charges ?? 1) - 1;
      if (mirror.charges === 0) this.remove(target, mirror);
    }
    const prevented = Math.round(damage * pct(mirror.value));
    r.reflected += prevented * (mirror.reflect ?? 0);
    this.host.log(target, '镜花水月', '抵消 ' + prevented + ' 点伤害。', 'buff', target);
    return damage - prevented;
  }
  hit(actor: Unit, target: Unit, before: number, dealt: number, absorbed: number, critical: boolean) {
    const a = this.action;
    if (!a || actor !== a.actor) return;
    a.attack = true;
    a.critical ||= critical;
    const r = this.receiver(target);
    r.damage += dealt;
    r.lowered ||= dealt + absorbed > 0;
    r.killed ||= target.health <= 0;
    if (before >= 0.4 * target.stats.health && target.health > 0 && target.health < 0.4 * target.stats.health)
      r.crossed = true;
  }
  private counter(u: Unit, actor: Unit, r: Receiver) {
    if (!this.alive(u) || actor.health <= 0) return;
    if (r.reflected > 0) {
      const amount = Math.min(Math.floor(u.stats.health * pct(cap.mirror)), Math.round(r.reflected));
      if (amount > 0) this.host.commit(u, actor, amount, '镜花水月', false);
    }
    const s = this.state(u),
      chance = special(u, 18);
    if (!chance || s.counterRound === this.turn || actor.health <= 0) return;
    s.counterRound = this.turn;
    if (this.random() >= pct(chance)) return;
    const roll = this.host.roll(u, actor, 'physical', this.random);
    if (!roll.landed) {
      this.host.log(u, '斗转星移', '反击落空。', 'miss', actor);
      return;
    }
    const damage = this.host.damage(
      u,
      actor,
      'physical',
      this.host.attack(u) * 0.8 * this.mode,
      roll.critical,
      artifactPenetration(u, 'physical'),
    );
    this.host.commit(u, actor, damage, '斗转星移', roll.critical, 'physical');
  }

  private aftermath(a: Action) {
    const { actor, receivers, attack, target } = a;
    if (attack) {
      const rate = Math.min(cap.lifestealRate, passive(actor, 6, 3, 0.75) + rune(actor, 7));
      if (rate && actor.health > 0) {
        const loss = [...receivers.values()].reduce((n, r) => n + r.damage, 0);
        this.heal(actor, Math.min(loss * pct(rate), actor.stats.health * pct(cap.lifesteal)), '饮血');
      }
    }
    const owner = this.petOwners.get(actor);
    const candidates = this.ordered(this.units.filter((u) => u === actor || u === owner || receivers.has(u)));
    for (const u of candidates) {
      const r = receivers.get(u);
      if (r && attack) this.counter(u, actor, r);
      if (!this.alive(u)) continue;
      if (u === actor) {
        if (a.cast) this.trigger(u, 2, target);
        if (attack && [...receivers.values()].some((r) => r.killed)) this.trigger(u, 5, target);
        if (a.critical) this.trigger(u, 7, target);
      }
      if (u === owner && attack) this.trigger(u, 6, target);
      if (r?.lowered) this.trigger(u, 3, actor);
      if (r?.crossed) this.trigger(u, 4, actor);
    }
    if (attack && actor.artifact?.passive === 8)
      this.state(actor).stacks = Math.min(cap.stacks, this.state(actor).stacks + 1);
  }

  finish(actor: Unit) {
    const a = this.action;
    this.action = undefined;
    if (!a || a.actor !== actor) return;
    this.aftermath(a);
    if (!this.alive(actor)) return;
    const s = this.state(actor);
    if (s.thawed) s.thawed--;
    for (const e of [...s.effects]) {
      if (!a.initial.has(e) || actor.health <= 0) continue;
      if (e.kind === '灼烧') {
        const amount = this.host.damage(e.owner, actor, 'magic', e.value, false, 0);
        this.host.commit(e.owner, actor, amount, '天火焚城 · 灼烧', false, 'magic');
      }
      if (--e.turns > 0) continue;
      this.remove(actor, e);
      if (e.kind === '冰封') s.thawed = rules.ice.immuneRounds;
      if (e.onExpire) this.heal(actor, e.value * e.onExpire, '护生');
    }
    if (actor.artifact?.passive === 11)
      this.heal(actor, actor.stats.health * pct(passive(actor, 11, 1, 0.25)), '生生不息');
  }
}
