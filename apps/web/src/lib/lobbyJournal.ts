import { realmLayerText } from './realmPresentation';
import { RENOWN_RANKS, renownRank, getRealmConfig, getSectConfig, gameAgeSeconds, type PlayerState } from '@xianxia/shared';
import { lifespanRemainingRatio } from './format';
import narrative from './lobby_narrative.json';

/** 首页修行日志：只读角色状态生成展示文本，不进入存档与同步。 */
export const JOURNAL = narrative;

export type JournalStage = keyof typeof narrative.ambient;
export type JournalTone = 'ambient' | 'event' | 'warning';
export interface JournalLine {
  text: string;
  tone: JournalTone;
}

type JournalPlayer = Pick<
  PlayerState,
  'age' | 'reputation' | 'realm' | 'injury' | 'encounter' | 'spiritRoots' | 'sect' | 'lifespan'
>;

export function journalStage(realmId: string): JournalStage {
  if (realmId === 'mortal' || realmId === 'body' || realmId === 'qi') return realmId;
  return 'high';
}

function fill(template: string, values: Record<string, string | number>) {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ''));
}

export function openingLine(player: Pick<PlayerState, 'realm'>): JournalLine {
  return { text: narrative.opening[journalStage(player.realm.realmId)], tone: 'ambient' };
}

/** 环境句按游戏时间分桶确定性挑选，不使用随机数。 */
export function ambientBucket(age: number) {
  return Math.floor(gameAgeSeconds(age) / narrative.ambientIntervalSeconds);
}

export function ambientLine(player: Pick<PlayerState, 'realm'>, bucket: number): JournalLine {
  const lines = narrative.ambient[journalStage(player.realm.realmId)];
  const index = (((bucket * 7919) % lines.length) + lines.length) % lines.length;
  return { text: lines[index], tone: 'ambient' };
}

const lifespanCap = (p: JournalPlayer) => p.lifespan.base + p.lifespan.bonusYears;

/** 两次状态之间发生的值得记一笔的事件。 */
export function journalEvents(prev: JournalPlayer, next: JournalPlayer): JournalLine[] {
  const out: JournalLine[] = [];
  const e = narrative.events;
  const elapsedYears = next.age - prev.age;
  if (elapsedYears >= 1) out.push({ text: fill(e.retreatYears, { years: Math.floor(elapsedYears) }), tone: 'event' });
  else if (elapsedYears >= 1 / 12)
    out.push({ text: fill(e.retreatMonths, { months: Math.floor(elapsedYears * 12) }), tone: 'event' });

  if (prev.realm.realmId !== next.realm.realmId)
    out.push({ text: fill(e.realmUp, { realm: getRealmConfig(next.realm.realmId).name }), tone: 'event' });
  else if (prev.realm.periodIndex !== next.realm.periodIndex)
    out.push({
      text: fill(e.periodUp, {
        period: getRealmConfig(prev.realm.realmId).periodNames[prev.realm.periodIndex] ?? '',
      }),
      tone: 'event',
    });
  else if (next.realm.layer > prev.realm.layer)
    out.push({ text: fill(e.layerUp, { layer: realmLayerText(next.realm.layer) }), tone: 'event' });

  if (!prev.injury.active && next.injury.active) out.push({ text: e.injured, tone: 'warning' });
  if (prev.injury.active && !next.injury.active) out.push({ text: e.healed, tone: 'event' });
  if (next.encounter.pending.length > prev.encounter.pending.length)
    out.push({ text: e.encounter, tone: 'event' });
  if (!prev.spiritRoots.fateRemark && next.spiritRoots.fateRemark)
    out.push({ text: e.rootsTested, tone: 'event' });
  if (!prev.sect.currentSectId && next.sect.currentSectId) {
    const sect = getSectConfig(next.sect.currentSectId);
    if (sect) out.push({ text: fill(e.joinedSect, { sect: sect.name }), tone: 'event' });
  }

  if (next.reputation > prev.reputation && renownRank(next.reputation) > renownRank(prev.reputation)) {
    const rank = RENOWN_RANKS[renownRank(next.reputation)];
    out.push({ text: `川国声望晋为「${rank.title}」。${rank.benefit}`, tone: 'event' });
  }

  const before = lifespanRemainingRatio(prev.age, lifespanCap(prev));
  const after = lifespanRemainingRatio(next.age, lifespanCap(next));
  if (before > 0 && after <= 0) out.push({ text: e.lifespanExhausted, tone: 'warning' });
  else if (before >= 0.15 && after < 0.15) out.push({ text: e.lifespanWarning, tone: 'warning' });
  return out;
}

/** 同一存档的时间只会前进；年龄倒退或境界降级视为换档，日志重置。 */
export function isDifferentSave(prev: JournalPlayer, next: JournalPlayer) {
  return next.age < prev.age;
}
