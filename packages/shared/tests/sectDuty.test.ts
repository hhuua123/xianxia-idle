import { describe, expect, it } from 'vitest';
import {
  applyTimeTick,
  betraySect,
  cancelDutyChange,
  createInitialPlayerState,
  getRealmConfig,
  joinSect,
  migrateSectDuty,
  redeemSectManual,
  scheduleDutyChange,
  SECT_CONFIG,
  settleSectDutyTick,
  startSectDuty,
  validSectState,
} from '../index';
import { deepFreeze } from './deepFreeze';

function disciple() {
  const state = createInitialPlayerState();
  state.realm.realmId = 'qi';
  state.lifespan.base = getRealmConfig('qi').baseLifespan;
  return joinSect(state, 'qingyun').nextState;
}
const working = () => startSectDuty(disciple(), 'patrol').nextState;

describe('宗门差事', () => {
  it('多轮按整秒结算，分段和一次结算同额，保留余数与账目', () => {
    const original = working();
    deepFreeze(original);
    const once = settleSectDutyTick(original, 1223);
    const split = settleSectDutyTick(settleSectDutyTick(original, 655), 568);
    expect(once).toEqual(split);
    expect(once.sect.contribution).toBe(24);
    expect(once.sect.activeDuty).toMatchObject({
      completedRounds: 2,
      elapsedSec: 23,
      logs: [{ dutyId: 'patrol', rounds: 2, contribution: 24 }],
    });
    expect(original.sect.contribution).toBe(0);
    expect(settleSectDutyTick(once, -1)).toBe(once);
    expect(settleSectDutyTick(once, 0.5)).toBe(once);
    expect(startSectDuty(createInitialPlayerState(), 'patrol').reason).toBe('not_in_sect');
  });

  it('本轮后的切换恰在边界执行，剩余时间继续结算新差事，取消队列保持原差事', () => {
    const after400 = settleSectDutyTick(working(), 400);
    const queued = scheduleDutyChange(after400, {
      type: 'switch',
      nextDutyId: 'herb_care',
    }).nextState;
    const beforeBoundary = settleSectDutyTick(queued, 199);
    expect(beforeBoundary.sect.contribution).toBe(0);
    expect(beforeBoundary.sect.activeDuty).toMatchObject({
      dutyId: 'patrol',
      elapsedSec: 599,
    });
    const boundary = settleSectDutyTick(beforeBoundary, 1);
    expect(boundary.sect.activeDuty).toMatchObject({
      dutyId: 'herb_care',
      elapsedSec: 0,
      pendingAction: null,
    });
    expect(boundary.sect.contribution).toBe(12);
    const next = settleSectDutyTick(queued, 1120);
    expect(next.sect.contribution).toBe(30);
    expect(next.sect.activeDuty).toMatchObject({
      dutyId: 'herb_care',
      elapsedSec: 20,
      completedRounds: 1,
    });
    const cancelled = cancelDutyChange(queued).nextState;
    expect(settleSectDutyTick(cancelled, 200).sect.activeDuty?.dutyId).toBe('patrol');
  });

  it('本轮后停止保住当轮收益，立即停止或换差事只舍弃未满轮', () => {
    const partial = settleSectDutyTick(working(), 630);
    const queued = scheduleDutyChange(partial, { type: 'stop' }).nextState;
    expect(settleSectDutyTick(queued, 569).sect.activeDuty?.elapsedSec).toBe(599);
    const stopped = settleSectDutyTick(queued, 1100);
    expect(stopped.sect.activeDuty).toBeNull();
    expect(stopped.sect.contribution).toBe(24);
    expect(stopped.sect.dutyHistory).toEqual([
      { dutyId: 'patrol', rounds: 2, contribution: 24 },
    ]);
    const instant = scheduleDutyChange(partial, { type: 'stop' }, 'now').nextState;
    expect(instant.sect.activeDuty).toBeNull();
    expect(instant.sect.contribution).toBe(12);
    const switched = scheduleDutyChange(
      partial,
      { type: 'switch', nextDutyId: 'copy_scripture' },
      'now',
    ).nextState;
    expect(switched.sect.activeDuty).toMatchObject({
      dutyId: 'copy_scripture',
      elapsedSec: 0,
      completedRounds: 0,
    });
    expect(switched.sect.contribution).toBe(12);
    expect(settleSectDutyTick(switched, 1200).sect.contribution).toBe(36);
  });

  it.each([28800, 72000])('补算 %i 秒封顶 8 小时后暂停，恢复前无额外贡献', (seconds) => {
    const partial = settleSectDutyTick(working(), 127);
    const settled = applyTimeTick(partial, seconds).nextState;
    expect(settled.sect.contribution).toBe(576);
    expect(settled.sect.activeDuty).toMatchObject({
      completedRounds: 48,
      elapsedSec: 127,
      paused: 'offline_cap',
    });
    expect(applyTimeTick(settled, 3000).nextState.sect).toEqual(settled.sect);
    const resumed = startSectDuty(settled, 'patrol').nextState;
    expect(settleSectDutyTick(resumed, 473).sect.contribution).toBe(588);
  });

  it('叛门清除活动、排队与记录，老存档迁移保持其余宗门数据', () => {
    const active = scheduleDutyChange(settleSectDutyTick(working(), 850), {
      type: 'stop',
    }).nextState;
    const left = betraySect(active).nextState;
    expect(left.sect).toMatchObject({ activeDuty: null, dutyHistory: [], contribution: 0 });
    expect(settleSectDutyTick(left, 1200)).toBe(left);
    const old = disciple();
    Reflect.deleteProperty(old.sect, 'activeDuty');
    Reflect.deleteProperty(old.sect, 'dutyHistory');
    const migrated = migrateSectDuty(old);
    expect(migrated.sect).toMatchObject({
      activeDuty: null,
      dutyHistory: [],
      currentSectId: 'qingyun',
    });
    expect(validSectState(migrated.sect)).toBe(true);
    expect(migrateSectDuty(migrated)).toBe(migrated);
  });

  it('藏书兑换并研习原子扣贡献，已学、越级与非秘籍均不扣费', () => {
    const state = disciple();
    state.sect.contribution = 100;
    const bought = redeemSectManual(state, 'book_gf_qingyun_attack_green');
    expect(bought.ok).toBe(true);
    expect(bought.nextState.sect.contribution).toBe(76);
    expect(bought.nextState.skills.learned.gf_qingyun_attack_green?.level).toBe(1);
    expect(bought.nextState.inventory).toEqual(state.inventory);
    expect(redeemSectManual(bought.nextState, 'book_gf_qingyun_attack_green').nextState).toBe(bought.nextState);
    for (const id of [
      'book_gf_qingyun_origin_green',
      'book_gf_qingyun_origin_blue',
      'sect_formula',
      'healing_pill',
    ]) {
      expect(redeemSectManual(state, id).nextState).toBe(state);
    }
    expect(
      SECT_CONFIG.duties.entries.map(({ roundSeconds, contribution }) => [
        roundSeconds,
        contribution,
      ]),
    ).toEqual([
      [600, 12],
      [900, 18],
      [1200, 24],
    ]);
  });
});
