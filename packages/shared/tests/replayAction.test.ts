import { expect, it } from 'vitest';
import {
  addItem,
  createInitialPlayerState,
  replayAction,
  clientActionSchema,
  syncRequestSchema,
  getRealmConfig,
  CULTIVATION_MICROS_PER_POINT,
  enableManualTribulation,
  migrateCultivationRulesV2,
  migrateCultivationV3,
  getCultivationLayer,
} from '../index';
import { deepFreeze } from './deepFreeze';

it('动作重放保持输入不可变，测灵根同种子同结果并拒绝重复测定', () => {
  const p = deepFreeze(createInitialPlayerState());
  const seed = { keyLow: 42, keyHigh: 123 };
  const a = { kind: 'testRoots' } as const;
  const first = replayAction(p, a, seed);
  expect(first.ok).toBe(true);
  expect(replayAction(p, a, seed)).toEqual(first);
  expect(p.spiritRoots.affinity).toEqual([]);
  expect(replayAction(first.nextState, a, seed).ok).toBe(false);
});

it('渡劫成功与失败都按所选数量消耗破境丹，锁定与不足的丹药不能使用', () => {
  let p = enableManualTribulation(migrateCultivationRulesV2(migrateCultivationV3(createInitialPlayerState(), 1), 1));
  p.realm = { realmId: 'qi', periodIndex: 2, layer: 10, cultivationMicro: '0' };
  p.lifespan.base = getRealmConfig('qi').baseLifespan;
  const step = getCultivationLayer(p.realm, 2);
  p.realm.cultivationMicro = (BigInt(step.nextCostPoints!) * BigInt(CULTIVATION_MICROS_PER_POINT) * 2n).toString();
  p.cultivationV3!.ledger.openingMicro = p.realm.cultivationMicro;
  const action = { kind: 'realmBreakthrough', pillCount: 2 } as const;
  expect(replayAction(p, action, { keyLow: 0, keyHigh: 0 })).toMatchObject({ ok: false, reason: 'pill_missing' });
  p = addItem(p, 'pojing_pill_1', 3).nextState;
  const successes = new Set<boolean>();
  for (let i = 0; i < 200 && successes.size < 2; i++) {
    const seed = { keyLow: i, keyHigh: 1 };
    const result = replayAction(deepFreeze(structuredClone(p)), action, seed);
    expect(result.ok).toBe(true);
    expect(result.nextState.inventory.find((x) => x.itemId === 'pojing_pill_1')?.quantity).toBe(1);
    expect(result.detail).toMatchObject({ pillUsedId: 'pojing_pill_1', pillsUsed: 2, pillBonusApplied: 0.2 });
    successes.add((result.detail as { success: boolean }).success);
  }
  expect(successes).toEqual(new Set([true, false]));
  expect(replayAction(p, { kind: 'realmBreakthrough', pillCount: 7 }, { keyLow: 1, keyHigh: 1 }).ok).toBe(false);
  p.inventory[0].locked = true;
  expect(replayAction(p, action, { keyLow: 1, keyHigh: 1 }).ok).toBe(false);
});

it('协议拒绝额外状态、随机结果、负数量、重复以外的越界输入', () => {
  expect(
    syncRequestSchema.safeParse({ clientAttributeRulesVersion: 1, baseVersion: 1, actions: [], stateJson: {} }).success,
  ).toBe(false);
  for (const action of [
    { kind: 'realmBreakthrough', authoritativeRoll: 0 },
    { kind: 'refineOre', amount: -1 },
    { kind: 'growth', command: { type: 'artifact', instanceIds: [], iron: NaN } },
    { kind: 'map', command: { type: 'choice', choiceIndex: 2 } },
    { kind: 'sect', command: { type: 'join', sectId: 'unknown' } },
  ])
    expect(clientActionSchema.safeParse(action).success).toBe(false);
});
