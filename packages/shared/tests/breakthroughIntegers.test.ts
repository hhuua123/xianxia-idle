import { legacyCultivationAmount } from '../engine/cultivationMoney';
import { expect, it } from 'vitest';
import {
  attemptRealmBreakthrough,
  createInitialPlayerState,
  CULTIVATION_MICROS_PER_POINT as M,
  getRealmConfig,
} from '../index';
import { deepFreeze } from './deepFreeze';

it.each([
  ['foundation', 93209, 65246],
  ['foundation', 93210, 65247],
  ['foundation', 93211, 65247],
  ['jindan', 187200, 131040],
  ['jindan', 187201, 131040],
  ['jindan', 187209, 131046],
  ['jindan', 187210, 131047],
  ['jindan', 187211, 131047],
] as const)('%s 持有%s点，失败扣30%%后精确保留%s点', (realmId, balance, remaining) => {
  const p = createInitialPlayerState(),
    cfg = getRealmConfig(realmId);
  p.realm = {
    realmId,
    periodIndex: cfg.periodNames.length - 1,
    layer: cfg.layersPerPeriod,
    cultivationMicro: balance * M,
  };
  p.lifespan.base = cfg.baseLifespan;
  const r = attemptRealmBreakthrough(deepFreeze(p), { authoritativeRoll: 0.99 });
  expect(r.ok).toBe(true);
  expect(r.detail).toMatchObject({
    kind: 'realm-tribulation',
    success: false,
    consumedCultivationMicro: (balance - remaining) * M,
  });
  expect(r.nextState.realm.cultivationMicro).toBe(remaining * M);
  expect(legacyCultivationAmount(r.nextState.realm.cultivationMicro) % M).toBe(0);
  expect(p.realm.cultivationMicro).toBe(balance * M);
});
it('金丹门槛前一整点仍然拒绝，不误扣余额', () => {
  const p = createInitialPlayerState(),
    cfg = getRealmConfig('jindan');
  p.realm = {
    realmId: 'jindan',
    periodIndex: cfg.periodNames.length - 1,
    layer: cfg.layersPerPeriod,
    cultivationMicro: (cfg.expPerLayer - 1) * M,
  };
  const r = attemptRealmBreakthrough(deepFreeze(p), { authoritativeRoll: 0.99 });
  expect(r.ok).toBe(false);
  expect(r.reason).toBe('cultivation_not_full');
  expect(r.nextState).toBe(p);
});
