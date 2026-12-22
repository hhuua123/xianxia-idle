import { describe, expect, it } from 'vitest';
import * as g from '@xianxia/shared';
import { recruitCards, recruitOdds } from '../lib/discipleRecruit';

const now = 1_797_000_000_000;
const day = g.getMapDayKey(Math.floor(now / 1000));
function base() {
  let p = g.migrateCultivationRulesV2(g.migrateCultivationV3(g.createInitialPlayerState(), now), now);
  p.realm.realmId = 'jindan';
  p = g.applyDailyStaminaReset(p, day);
  return g.addItem(p, 'disciple_recruit_blue', 200).nextState;
}
const respond = (state: g.PlayerState, detail: unknown, version = 7) =>
  ({ version, state, actionResults: [detail], qiActionCommit: { version: 7, requestId: 'x' } }) as unknown as g.SyncResponse;

describe('纳徒翻牌', () => {
  it('每次都还原出与招募数相同的卡片，道徒与物资和回执一致', () => {
    let p = base();
    for (let serial = 0; serial < 14; serial++) {
      const count = serial % 3 ? 10 : 1;
      const known = new Set(p.disciples?.units.map((u) => u.id));
      const r = g.executeDisciples(p, { type: 'recruit', tier: 'blue', count }, serial, day, { keyLow: serial, keyHigh: 9 }, now);
      expect(r.ok).toBe(true);
      const cards = recruitCards(respond(r.nextState, r.detail), 'blue', count);
      expect(cards).toHaveLength(count);
      expect(cards.flatMap((c) => (c.kind === 'disciple' ? [c.unit.id] : []))).toEqual(
        r.nextState.disciples!.units.map((u) => u.id).filter((id) => !known.has(id)),
      );
      p = r.nextState;
    }
    expect(p.disciples!.units).toHaveLength(g.DISCIPLE_RULES.seats);
  });
  it('没有回执或快照已被后续操作覆盖时不演出', () => {
    const p = base();
    expect(recruitCards(undefined, 'blue', 1)).toEqual([]);
    expect(recruitCards(respond(p, { reward: { spiritStones: 120, items: [] } }, 8), 'blue', 1)).toEqual([]);
    expect(recruitCards(respond(p, { reward: { spiritStones: 120, items: [] } }), 'blue', 1)).toHaveLength(1);
  });
  it('概率合计为一，满席时道徒为零', () => {
    for (const full of [true, false]) {
      const o = recruitOdds(full);
      expect(o.disciple).toBe(full ? 0 : g.DISCIPLE_RULES.recruitChance);
      expect(o.disciple + o.loot.reduce((n, l) => n + l.chance, 0)).toBeCloseTo(1);
    }
  });
});
