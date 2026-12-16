import { realmLayerText } from '../lib/realmPresentation';
import { describe, expect, it } from 'vitest';
import { create } from 'zustand';
import { createInitialPlayerState, ENCOUNTERS, type PlayerState } from '@xianxia/shared';
import { ambientBucket, ambientLine, journalEvents, journalStage } from '../lib/lobbyJournal';
import { cultivationGauge, formatEta, formatLifespan, pathGuide } from '../lib/lobbyPresentation';
import { startLobbyJournal, useLobbyJournal } from '../stores/lobbyJournal';

const base = () => createInitialPlayerState();
const clone = (p: PlayerState): PlayerState => structuredClone(p);

describe('修行日志事件', () => {
  it('声望跨阶记录新待遇，同阶增长不刷屏', () => {
    const p = base();
    const next = { ...p, reputation: 300 };
    expect(journalEvents(p, next)).toEqual([{text:'川国声望晋为「小有名气」。每日一封洞府拜帖，可预览明日拍品。',tone:'event'}]);
    expect(journalEvents(next,{ ...next, reputation: 599 })).toEqual([]);
  });
  it('境界、伤势、机缘、灵根与闭关各记一笔', () => {
    const prev = base();
    const next = clone(prev);
    next.realm = { ...next.realm, layer: prev.realm.layer + 1 };
    next.injury = { ...next.injury, active: true };
    next.spiritRoots = { ...next.spiritRoots, fateRemark: '天灵根' };
    next.age = prev.age + 0.25;
    const texts = journalEvents(prev, next).map((l) => l.text);
    expect(texts).toEqual([
      '闭关3个月，出关时山色依旧。',
      `修为精进，晋入${realmLayerText(next.realm.layer)}。`,
      '经脉受创，气息紊乱，需静养调息。',
      '灵根已明，天机初窥。',
    ]);
  });

  it('跨大境界只报破境，寿元跌破一成五报大限', () => {
    const prev = base();
    prev.age = 67;
    const next = clone(prev);
    next.realm = { ...next.realm, realmId: 'body', periodIndex: 0, layer: 1 };
    next.age = 69;
    const lines = journalEvents(prev, next);
    expect(lines.map((l) => l.text)).toContain('破境功成，踏入锻体之境。');
    expect(lines.find((l) => l.text === '鬓染霜色，大限将至。')?.tone).toBe('warning');
  });

  it('无变化时没有事件；环境句按时间分桶确定性挑选', () => {
    const p = base();
    expect(journalEvents(p, clone(p))).toEqual([]);
    const bucket = ambientBucket(p.age);
    expect(ambientLine(p, bucket)).toEqual(ambientLine(p, bucket));
    expect(journalStage('jindan')).toBe('high');
  });

  it('订阅后写入开场句、事件与换档重置', () => {
    const store = create<{ player: PlayerState; inventorySaveEpoch: number }>(() => ({
      player: base(),
      inventorySaveEpoch: 0,
    }));
    const stop = startLobbyJournal(store);
    expect(useLobbyJournal.getState().entries).toHaveLength(1);
    const next = clone(store.getState().player);
    next.encounter = {
      ...next.encounter,
      pending: [{ instanceId: 1, encounterId: ENCOUNTERS.entries[0].id, triggeredAtSec: 0 }] as never,
    };
    store.setState({ player: next });
    expect(useLobbyJournal.getState().entries.at(-1)?.text).toBe('静坐之间心有所感，一桩机缘悄然而至。');
    store.setState({ player: base(), inventorySaveEpoch: 1 });
    expect(useLobbyJournal.getState().entries).toHaveLength(1);
    stop();
  });
});

describe('首页修为环与道途指引', () => {
  it('未测灵根时第一步是测灵根', () => {
    expect(pathGuide(base())).toMatchObject({ text: '第一步：测灵根，窥探天机', tone: 'ready' });
  });

  it('测灵根后给出到下一门槛的预计时间', () => {
    const p = base();
    p.spiritRoots = { ...p.spiritRoots, fateRemark: '五行杂灵根' };
    const guide = pathGuide(p);
    expect(guide.icon).toBe('guide');
    expect(guide.text).toMatch(/^距.+(约 \d+ (分钟|小时)|不足 1 分钟)/);
    const gauge = cultivationGauge(p);
    expect(gauge.ratio).toBeGreaterThanOrEqual(0);
    expect(gauge.ratio).toBeLessThanOrEqual(1);
  });

  it('机缘待选时指引让位给机缘', () => {
    const p = base();
    p.spiritRoots = { ...p.spiritRoots, fateRemark: '五行杂灵根' };
    p.encounter = { ...p.encounter, pending: [{}, {}] as never };
    expect(pathGuide(p)).toMatchObject({ icon: 'encounter', text: '有 2 桩机缘待你抉择' });
  });

  it('时长与寿元格式', () => {
    expect([30, 60, 1800, 3600, 5400].map(formatEta)).toEqual([
      '不足 1 分钟', '约 1 分钟', '约 30 分钟', '约 1 小时', '约 1 小时 30 分',
    ]);
    expect(formatLifespan(16.7, 80)).toMatchObject({ text: '16 / 80 岁' });
    expect(formatLifespan(90, 80).remaining).toBe(0);
  });
});
