import { expect, it } from 'vitest';
import {
  addItem,
  createInitialPlayerState,
  replayAction,
  clientActionSchema,
  syncRequestSchema,
  getRealmConfig,
  CULTIVATION_MICROS_PER_POINT,
  BREAKTHROUGH_PILLS,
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

it('渡劫成功与失败均只消费一枚实际丹药，锁定与缺失丹药不能使用', () => {
  let p = createInitialPlayerState();
  p.realm = {
    realmId: 'qi',
    periodIndex: 2,
    layer: 10,
    cultivationMicro: getRealmConfig('qi').expPerLayer * CULTIVATION_MICROS_PER_POINT,
  };
  p.lifespan.base = getRealmConfig('qi').baseLifespan;
  const pill = BREAKTHROUGH_PILLS.find((x) => x.targetRealmId === 'foundation')!;
  const action = { kind: 'realmBreakthrough', pillId: pill.id } as const;
  expect(replayAction(p, action, { keyLow: 0, keyHigh: 0 }).ok).toBe(false);
  p = addItem(p, pill.id, 2).nextState;
  const successes = new Set<boolean>();
  for (let i = 0; i < 100 && successes.size < 2; i++) {
    const seed = { keyLow: i, keyHigh: 1 };
    const result = replayAction(deepFreeze(structuredClone(p)), action, seed);
    expect(result.ok).toBe(true);
    expect(result.nextState.inventory.find((x) => x.itemId === pill.id)?.quantity).toBe(
      1,
    );
    successes.add((result.detail as { success: boolean }).success);
  }
  expect(successes).toEqual(new Set([true, false]));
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
