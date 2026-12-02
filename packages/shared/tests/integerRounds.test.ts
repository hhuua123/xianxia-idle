import { legacyCultivationAmount } from '../engine/cultivationMoney';
import { describe, expect, it } from 'vitest';
import * as g from '../index';
import { deepFreeze } from './deepFreeze';
const M = g.CULTIVATION_MICROS_PER_POINT;
describe('T4.4：整数修为与5秒轮次', () => {
  it.each(g.REALMS)('$id 数值为整数且保持历史现实停留时长', (cfg) => {
    expect(Number.isInteger(cfg.cultivationPerRound)).toBe(true);
    expect(Number.isInteger(cfg.expPerLayer)).toBe(true);
    expect(cfg.expPerLayer * cfg.legacyCultivationPerYear).toBe(
      cfg.legacyExpPerLayer * cfg.cultivationPerYear,
    );
    const p = g.createInitialPlayerState();
    p.realm.realmId = cfg.id;
    p.lifespan.base = cfg.baseLifespan;
    const four = g.applyTimeTick(deepFreeze(p), 4);
    expect(four.summary.cultivationGainedMicro).toBe(0);
    expect(four.nextState.cultivationRoundProgressSec).toBe(4);
    const five = g.applyTimeTick(JSON.parse(JSON.stringify(four.nextState)), 1);
    expect(five.summary.cultivationGainedMicro).toBe(cfg.cultivationPerRound * M);
    expect(five.nextState.cultivationRoundProgressSec).toBe(0);
    expect(five.nextState.cultivationRoundWork).toBe(0);
    expect(g.applyTimeTick(p, 5).nextState).toEqual(five.nextState);
  });
  it('未完成轮保留跨Buff/重伤/衰朽/潮汐边界的加权贡献；整批与任意整数分批相同', () => {
    for (const cfg of g.REALMS)
      for (const level of [1, 5, 9])
        for (const decaying of [false, true])
          for (const injured of [false, true]) {
            let p = g.createInitialPlayerState();
            p.realm.realmId = cfg.id;
            p.lifespan.base = cfg.baseLifespan;
            if (cfg.id !== 'mortal') {
              p = g.joinSect(p, 'qingyun').nextState;
              if (p.skills.originSkillId)
                p.skills.learned[p.skills.originSkillId].level = level;
            }
            p.age = decaying
              ? cfg.baseLifespan - 2 / g.TIME.realSecondsPerGameYear
              : 21 - 2 / g.TIME.realSecondsPerGameYear;
            p.injury = injured
              ? {
                  active: true,
                  healAtAge: p.age + 7 / g.TIME.realSecondsPerGameYear,
                }
              : { active: false, healAtAge: 0 };
            p.cultivationBuff = { efficiencyRate: 1.25, remainingSeconds: 3 };
            const whole = g.applyTimeTick(deepFreeze(p), 37);
            let split = p,
              gain = 0;
            for (const sec of [1, 3, 2, 8, 1, 22]) {
              const r = g.applyTimeTick(split, sec);
              split = r.nextState;
              gain += legacyCultivationAmount(r.summary.cultivationGainedMicro);
            }
            expect(split.realm).toEqual(whole.nextState.realm);
            expect(split.cultivationRoundProgressSec).toBe(2);
            expect(split.cultivationRoundWork).toBe(whole.nextState.cultivationRoundWork);
            expect(gain).toBe(whole.summary.cultivationGainedMicro);
            expect(gain % M).toBe(0);
            expect(g.validNumericState(split)).toBe(true);
          }
  });
  it('每轮向下取整，衰朽+重伤下2.5点仅发放2点；已结算小数不累积刷取', () => {
    const p = g.createInitialPlayerState();
    p.age = 90;
    p.injury = { active: true, healAtAge: 99 };
    expect(g.applyTimeTick(p, 5).summary.cultivationGainedMicro).toBe(2 * M);
    expect(g.applyTimeTick(p, 10).summary.cultivationGainedMicro).toBe(4 * M);
  });
  it.each(g.REALMS)('$id 旧存档保留层数比例、灵石取整，迁移幂等且不修改输入', (cfg) => {
    const legacy = JSON.parse(JSON.stringify(g.createInitialPlayerState()));
    delete legacy.numericVersion;
    delete legacy.cultivationRoundProgressSec;
    delete legacy.cultivationRoundWork;
    legacy.realm.realmId = cfg.id;
    legacy.realm.cultivationMicro = (cfg.legacyExpPerLayer * M) / 2;
    legacy.resources.spiritStone = g.unitsToMicros(12.75);
    deepFreeze(legacy);
    const next = g.migrateNumericState(legacy);
    expect(next.realm.cultivationMicro).toBe(Math.floor(cfg.expPerLayer / 2) * M);
    expect(next.resources.spiritStone).toBe(g.unitsToMicros(12));
    expect(g.migrateNumericState(JSON.parse(JSON.stringify(next)))).toEqual(next);
    expect(g.validNumericState(next)).toBe(true);
    expect(legacy.numericVersion).toBeUndefined();
  });
  it('成功破境清空未完成轮，失败不会偷走已累积秒数', () => {
    const p = g.createInitialPlayerState();
    p.realm.realmId = 'qi';
    p.realm.layer = 10;
    p.realm.cultivationMicro = g.expPerLayerMicro(g.getRealmConfig('qi'));
    const partial = g.applyTimeTick(p, 4).nextState;
    const mid = g.attemptMidStageBreakthrough(partial);
    expect(mid.ok).toBe(true);
    expect(mid.nextState.cultivationRoundProgressSec).toBe(0);
    expect(mid.nextState.cultivationRoundWork).toBe(0);
    partial.realm.periodIndex = 2;
    const failed = g.attemptRealmBreakthrough(partial, { authoritativeRoll: 0.99 });
    expect(failed.ok).toBe(true);
    expect(failed.detail?.kind).toBe('realm-tribulation');
    if (failed.detail?.kind === 'realm-tribulation')
      expect(failed.detail.success).toBe(false);
    expect(failed.nextState.cultivationRoundProgressSec).toBe(4);
    expect(legacyCultivationAmount(failed.nextState.realm.cultivationMicro) % M).toBe(0);
  });
});
