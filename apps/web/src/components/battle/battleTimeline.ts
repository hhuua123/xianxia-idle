import {
  SKILL_CONFIG, PLAYER_COMBAT_PLACEHOLDER,
  type BattleLog,
  type BattleResult,
  type BattleSide,
  type BattleUnitKind,
  type UnitSnapshot,
} from '@xianxia/shared';
import { monsterPortrait } from '../../lib/monsterAssets';
import { petPortrait } from '../../lib/petPresentation';

/** 一名参战者的展示信息（来自队伍战报名单，或由旧双主体战报还原）。 */
export interface BattleUnitView {
  id: string;
  name: string;
  side: BattleSide;
  slot: number;
  kind: BattleUnitKind;
  ownerId?: string;
  speciesId?: string;
  portrait?: string;
  /** 小尺寸头像（出手次序）；缺省时沿用 portrait。 */
  thumb?: string;
  monsterId?: string;
  monsterSkillVersion?:1;
  /** 旧战报里附属于主人的灵兽：无独立回合，只有气血。 */
  attached?: boolean;
}

/** 单位在某条战报之后的资源。spirit 为 null 表示无独立神识池；undefined 表示该战报未记录。 */
export interface UnitVitals {
  health: number;
  maxHealth: number;
  spirit: number | null | undefined;
  maxSpirit: number | null | undefined;
  shield: number;
}

export type BeatKind = 'action' | 'stun' | 'assist';
export interface BattleBeat {
  index: number;
  kind: BeatKind;
  round: number;
  actorId: string;
  targetId?: string;
  skillName: string;
  basic: boolean;
  /** 本动作包含的战报区间 [from, to]（含首尾）。 */
  from: number;
  to: number;
  /** 施放已确认（耗神可见）的战报下标。 */
  castAt: number;
  /** 命中/闪避判定落地的战报下标；无对敌判定时等于 castAt。 */
  hitAt: number;
  /** 是否有对目标的直接判定（决定是否突进）。 */
  strikes: boolean;
  outcome: BeatOutcome;
}
export interface BeatOutcome {
  kind: 'damage' | 'miss' | 'heal' | 'shield' | 'none';
  amount: number;
  critical: boolean;
  absorbed: number;
}

export interface BattleTimeline {
  units: BattleUnitView[];
  byId: Record<string, BattleUnitView>;
  /** frames[i]：第 i 条战报之后各单位资源。 */
  frames: Record<string, UnitVitals>[];
  beats: BattleBeat[];
  /** 每回合锁定的出手顺序（旧战报由实际出手还原）。 */
  rounds: string[][];
  winnerSide: BattleSide | null;
  totalRounds: number;
  logs: BattleLog[];
  legacy: boolean;
}

const BASIC = SKILL_CONFIG.basicAttack.name;
const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const legacyPetId = (ownerId: string) => `${ownerId}~pet`;

function vitals(s: UnitSnapshot, noPool = false): UnitVitals {
  const hasSpirit = finite(s.spirit) && finite(s.maxSpirit);
  return {
    health: finite(s.health) ? s.health : 0,
    maxHealth: finite(s.maxHealth) ? s.maxHealth : 0,
    spirit: noPool || (hasSpirit && s.maxSpirit === 0) ? null : hasSpirit ? s.spirit : undefined,
    maxSpirit: noPool || (hasSpirit && s.maxSpirit === 0) ? null : hasSpirit ? s.maxSpirit : undefined,
    shield: finite(s.shield) ? s.shield : 0,
  };
}

function legacyUnits(first: BattleLog): BattleUnitView[] {
  const list: BattleUnitView[] = [];
  for (const [snap, side] of [[first.player, 'ally'], [first.enemy, 'enemy']] as const) {
    list.push({ id: snap.id, name: snap.name, side, slot: 1, kind: side === 'ally' ? 'cultivator' : 'monster' });
    if (snap.pet)
      list.push({ id: legacyPetId(snap.id), name: snap.pet.name, side, slot: 2, kind: 'pet', ownerId: snap.id, attached: true });
  }
  return list;
}

function legacyFrame(log: BattleLog): Record<string, UnitVitals> {
  const frame: Record<string, UnitVitals> = {};
  for (const snap of [log.player, log.enemy]) {
    frame[snap.id] = vitals(snap);
    if (snap.pet)
      frame[legacyPetId(snap.id)] = {
        health: snap.pet.health, maxHealth: snap.pet.maxHealth, spirit: null, maxSpirit: null, shield: snap.pet.shield,
      };
  }
  return frame;
}

const dealtText = /受创 (\d+)/;
const absorbedText = /护盾吸收 (\d+)/;
const healText = /(?:生命恢复|恢复生命) (\d+)/;
const shieldText = /护盾(?:增加)? (\d+)/;

const PORTRAIT_BATTLE_DIR = '/assets/portraits/battle/';
/** 头像库（assets/portraits）的缩略图与主图同名放在 thumb/；其他来源的头像没有缩略图，沿用主图。 */
const portraitThumb = (src: string) =>
  src.startsWith(PORTRAIT_BATTLE_DIR) ? { thumb: `/assets/portraits/thumb/${src.slice(PORTRAIT_BATTLE_DIR.length)}` } : {};

/** 把引擎战报（队伍版或旧双主体版）整理成可播放的时间轴。只读，不推断战报未记录的数值。 */
export function buildTimeline(report: BattleResult, displayName?: string): BattleTimeline {
  const logs = report.logs;
  const legacy = !report.roster?.length;
  const units: BattleUnitView[] = legacy
    ? (logs[0] ? legacyUnits(logs[0]) : [])
    : report.roster!.map((r) => {
        const art = monsterPortrait(r.monsterId);
        return {
          id: r.id, name: r.name, side: r.side, slot: r.slot, kind: r.kind,
          ...(r.ownerId ? { ownerId: r.ownerId } : {}),
          ...(r.speciesId ? { speciesId: r.speciesId } : {}),
          ...(r.monsterId ? { monsterId: r.monsterId } : {}),
          ...(r.monsterSkillVersion?{monsterSkillVersion:r.monsterSkillVersion}:{}),
          ...(art ? { portrait: art.battle, thumb: art.thumb }
            : r.kind === 'pet' && r.speciesId && r.bloodStage
              ? { portrait: petPortrait(r.speciesId, r.bloodStage).src, thumb: petPortrait(r.speciesId, r.bloodStage, 'thumb').src }
              : r.portrait ? { portrait: r.portrait, ...portraitThumb(r.portrait) } : {}),
        };
      });
  const byId = Object.fromEntries(units.map((u) => [u.id, u]));
  const frames = logs.map((log) => {
    if (log.units?.length) {
      const frame: Record<string, UnitVitals> = {};
      for (const snap of log.units) frame[snap.id] = vitals(snap, byId[snap.id]?.kind === 'pet');
      return frame;
    }
    return legacyFrame(log);
  });
  const opponentOf = (id: string) => {
    const side = byId[id]?.side;
    return units.find((u) => u.side !== side && !u.attached)?.id;
  };
  const petNames = new Map<string, string>();
  for (const u of units) if (u.attached && u.ownerId) petNames.set(`${u.ownerId}|${u.name}`, u.id);

  const beats: BattleBeat[] = [];
  const starts = (log: BattleLog) =>
    log.kind === 'cast' || log.kind === 'control' ||
    (log.kind === 'companion' && log.skillName.includes(' · ')) ||
    (legacy && log.origin === 'companion' && !log.text.includes('承伤'));
  let current: BattleBeat | null = null;
  const close = (end: number) => {
    if (!current) return;
    current.to = end;
    finishBeat(current, logs, frames);
    beats.push(current);
    current = null;
  };
  for (let i = 1; i < logs.length; i++) {
    const log = logs[i];
    if (log.kind === 'end') { close(i - 1); break; }
    const legacyPetAssist = legacy && log.origin === 'companion' && !log.skillName.includes(' · ')
      ? petNames.get(`${log.actor}|${log.skillName}`) : undefined;
    const continuingAssist = current?.kind === 'assist' && current.skillName === log.skillName &&
      (current.actorId === log.actor || current.actorId === legacyPetAssist) && log.kind !== 'cast' && log.kind !== 'control';
    if (!starts(log) || continuingAssist) continue;
    // 自然回神属于紧随其后的本次行动（仅回溯同一行动者的回神与行前净化）。
    let from = i;
    if (log.kind === 'cast' || log.kind === 'control') {
      for (let j = i - 1; j >= (current ? current.castAt + 1 : 1); j--) {
        const prior = logs[j];
        if (prior.actor !== log.actor || !(prior.kind === 'recover' || prior.kind === 'buff')) break;
        if (prior.skillName === '自然回神') { from = j; break; }
      }
    }
    close(from - 1);
    const actorId: string = legacyPetAssist ?? log.actor;
    const kind: BeatKind = log.kind === 'cast' ? 'action' : log.kind === 'control' ? 'stun' : 'assist';
    const targetId: string | undefined = log.target && log.target !== actorId ? log.target :
      kind === 'stun' ? undefined : opponentOf(legacyPetAssist ? byId[legacyPetAssist].ownerId! : log.actor);
    current = {
      index: beats.length, kind, round: log.round, actorId, ...(targetId ? { targetId } : {}),
      skillName: kind === 'stun' ? '受缚停滞' : log.skillName.split(' · ').at(-1)!,
      basic: log.skillName === BASIC, from, to: i, castAt: i, hitAt: i, strikes: false,
      outcome: { kind: 'none', amount: 0, critical: false, absorbed: 0 },
    };
    // 旧助战标题保留来源名，如「白灵兽 · 灵爪补刀」。
    if (kind === 'assist') current.skillName = log.skillName;
  }
  if (current) close(logs.length - 1);

  const rounds = report.order?.length ? report.order.map((r) => [...r]) : deriveRounds(beats, report.totalRounds);
  const winnerSide = report.winnerSide !== undefined ? report.winnerSide
    : report.winner === null ? null
    : units.find((u) => u.id === report.winner)?.side ?? null;
  // 战报正文由引擎预先写好。解析完数值再替换本人的占位道号，不改写回执或其他角色。
  const self = byId.player;
  const name = displayName?.trim() || '道友';
  const namedLogs = self?.name === PLAYER_COMBAT_PLACEHOLDER
    ? logs.map(log => log.text.includes(PLAYER_COMBAT_PLACEHOLDER)
      ? { ...log, text: log.text.replaceAll(PLAYER_COMBAT_PLACEHOLDER, () => name) }
      : log)
    : logs;
  if (self && (displayName || self.name === PLAYER_COMBAT_PLACEHOLDER)) self.name = name;
  return { units, byId, frames, beats, rounds, winnerSide, totalRounds: report.totalRounds, logs: namedLogs, legacy };
}

function deriveRounds(beats: BattleBeat[], total: number) {
  const rounds: string[][] = Array.from({ length: total }, () => []);
  for (const beat of beats) {
    if (beat.kind === 'assist') continue;
    const row = rounds[beat.round - 1];
    if (row && !row.includes(beat.actorId)) row.push(beat.actorId);
  }
  return rounds;
}

function finishBeat(beat: BattleBeat, logs: BattleLog[], frames: Record<string, UnitVitals>[]) {
  const hit = logs.findIndex((log, i) => i >= beat.castAt && i <= beat.to &&
    (log.kind === 'damage' || log.kind === 'critical' || log.kind === 'miss') &&
    log.origin !== 'reflection' && (beat.kind === 'assist' || log.actor === beat.actorId) &&
    (!log.target || log.target === beat.targetId));
  if (hit >= 0) {
    const log = logs[hit];
    beat.hitAt = hit;
    beat.strikes = !!beat.targetId;
    if (log.kind === 'miss') beat.outcome = { kind: 'miss', amount: 0, critical: false, absorbed: 0 };
    else {
      const before = beat.targetId ? frames[beat.castAt]?.[beat.targetId]?.health : undefined;
      const after = beat.targetId ? frames[hit]?.[beat.targetId]?.health : undefined;
      const parsed = Number(dealtText.exec(log.text)?.[1]);
      const amount = Number.isFinite(parsed) ? parsed
        : finite(before) && finite(after) ? Math.max(0, before - after) : 0;
      beat.outcome = {
        kind: 'damage', amount, critical: log.kind === 'critical',
        absorbed: Number(absorbedText.exec(log.text)?.[1] ?? 0) || 0,
      };
    }
    return;
  }
  for (let i = beat.castAt; i <= beat.to; i++) {
    const log = logs[i];
    const heal = healText.exec(log.text), shield = log.kind === 'shield' ? shieldText.exec(log.text) : null;
    if (heal) { beat.outcome = { kind: 'heal', amount: Number(heal[1]), critical: false, absorbed: 0 }; return; }
    if (shield) { beat.outcome = { kind: 'shield', amount: Number(shield[1]), critical: false, absorbed: 0 }; return; }
  }
}

/** 某个动作开始前仍待出手的单位（本回合内、在当前动作之后，按实际战报顺序）。 */
export function pendingActors(timeline: BattleTimeline, beatIndex: number) {
  const beat = timeline.beats[beatIndex];
  if (!beat) return [];
  const seen = new Set<string>([beat.actorId]);
  const list: string[] = [];
  for (let i = beatIndex + 1; i < timeline.beats.length; i++) {
    const next = timeline.beats[i];
    if (next.round !== beat.round) break;
    if (next.kind === 'assist' || seen.has(next.actorId)) continue;
    seen.add(next.actorId);
    list.push(next.actorId);
  }
  return list;
}

/** 当回合第一个动作之前的预告队列。 */
export function openingQueue(timeline: BattleTimeline) {
  const first = timeline.beats.findIndex((b) => b.kind !== 'assist');
  return first < 0 ? [] : [timeline.beats[first].actorId, ...pendingActors(timeline, first)];
}
