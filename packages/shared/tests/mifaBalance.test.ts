import { expect, it } from 'vitest';
import * as g from '../index';
it('both gatekeepers are beatable within 12 turns with basic gear at the intended realm', () => {
  const now = 1800000000000;
  for (const tier of [1, 2]) {
    let p = g.enableManualTribulation(
      g.migrateQiEconomyV2(
        g.migrateCultivationRulesV2(g.migrateCultivationV3(g.createInitialPlayerState(), now), now),
        now,
        true,
      ),
    );
    p.realm.realmId = tier === 1 ? 'qi' : 'yuanying';
    p.realm.periodIndex = tier === 1 ? 2 : 0;
    p.qiV2!.rootTested = true;
    p = g.joinSect(p, 'qingyun').nextState;
    p.sect.rank = tier === 1 ? 1 : 3;
    p.trials.sectForbiddenFloor = 6;
    for (const item of tier === 1
      ? ['gift_sword', 'plain_armor', 'plain_helm', 'plain_ring', 'plain_boots', 'plain_necklace']
      : g.EQUIPMENT_SLOT_IDS.map((s) => 'starter_4_' + s)) {
      const r = g.addItem(p, item);
      if (!r.ok) throw new Error(r.reason);
      const equipped = g.equipGear(r.nextState, r.detail.instanceIds[0]);
      if (!equipped.ok) throw new Error(equipped.reason);
      p = equipped.nextState;
    }
    for (const id of ['pine', 'lotus'] as const) {
      if (tier === 2)
        p.mifa = { active: null, books: [{ id, tier: 1, level: 100, xp: 0, ms: 0 }], work: 0, gates: [] };
      let wins = 0,
        rounds = 0;
      for (let k = 1; k <= 20; k++) {
        const r = g.executeMifa(p, { type: 'mifaGuard', id, tier }, { keyLow: k, keyHigh: 2 });
        if (r.ok && 'report' in r.detail) {
          wins += +r.detail.won;
          rounds += r.detail.report.totalRounds;
        }
      }
      expect(wins).toBeGreaterThanOrEqual(10);
      expect(rounds / 20).toBeGreaterThanOrEqual(7);
      expect(rounds / 20).toBeLessThanOrEqual(12);
    }
  }
});
