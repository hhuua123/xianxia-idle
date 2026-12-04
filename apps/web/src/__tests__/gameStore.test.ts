/**
 * UI 逻辑层完整流程测试（复审 B2）：
 * 未测灵根 → 引导文案 + 拒绝突破 → 测灵根 → 引气入体成功 → 灵根可升级。
 * 覆盖 UI 状态仓库驱动的交互路径，无需 DOM。
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createInitialPlayerState,
  getBreakthroughStatus,
  getRealmConfig,
  expPerLayerMicro,
} from '@xianxia/shared';
import { useGameStore } from '../stores/gameStore';
import type { PlayerState } from '@xianxia/shared';

/** 凡人第十层满修为的演示存档（未测 / 已测灵根可选） */
function mortalFullState(tested: boolean): PlayerState {
  const player = createInitialPlayerState();
  player.realm = {
    realmId: 'mortal',
    periodIndex: 0,
    layer: 10,
    cultivationMicro: expPerLayerMicro(getRealmConfig('mortal')),
  };
  if (tested) {
    player.spiritRoots = {
      stages: { metal: 0, wood: 0, water: 0, fire: 0, earth: 0 },
      affinity: ['metal'],
      fateRemark: '金骨天成，锋芒内敛',
    };
  }
  return player;
}

describe('gameStore：测灵根前置与首次突破完整流程（复审 B2）', () => {
  beforeEach(() => {
    useGameStore.getState().resetPlayer();
  });

  it('未测灵根：凡人满层也无法引气入体，返回引导文案且存档不变', () => {
    useGameStore.setState({ player: mortalFullState(false) });
    expect(getBreakthroughStatus(useGameStore.getState().player).kind).toBe(
      'realm-instant',
    );

    const result = useGameStore.getState().realmBreakthrough();
    expect(result.ok).toBe(false);
    expect(result.message).toContain('测灵根');
    expect(useGameStore.getState().player.realm.realmId).toBe('mortal');
    expect(useGameStore.getState().player.realm.layer).toBe(10);
  });

  it('已测灵根：测灵根 → 引气入体成功进入锻体 → 灵根页可用', () => {
    useGameStore.setState({ player: mortalFullState(false) });

    const tested = useGameStore.getState().testRoots();
    expect(tested.ok).toBe(true);

    const breakthrough = useGameStore.getState().realmBreakthrough();
    expect(breakthrough.ok).toBe(true);
    const player = useGameStore.getState().player;
    expect(player.realm.realmId).toBe('body');
    expect(player.spiritRoots.fateRemark).not.toBe('');
    expect(player.spiritArrayLevel).toBe(1);
  });

  it('测灵根结果展示中文灵根名而非元素 ID（审核建议 4）', () => {
    const result = useGameStore.getState().testRoots();
    expect(result.ok).toBe(true);
    expect(result.message).not.toMatch(/\b(metal|wood|water|fire|earth)\b/);
    expect(result.message).toMatch(/灵根/);
  });

  it('死档恢复：重置演示存档后回到凡人初始态并可重新测灵根', () => {
    useGameStore.setState({ player: mortalFullState(true) });
    const breakthrough = useGameStore.getState().realmBreakthrough();
    expect(breakthrough.ok).toBe(true);

    useGameStore.getState().resetPlayer();
    const player = useGameStore.getState().player;
    expect(player.realm.realmId).toBe('mortal');
    expect(player.realm.layer).toBe(1);
    expect(player.spiritRoots.fateRemark).toBe('');
    const retest = useGameStore.getState().testRoots();
    expect(retest.ok).toBe(true);
  });

  it('本地推演 tick 驱动灵气与修为入账（整数秒契约）', () => {
    useGameStore.getState().tick();
    useGameStore.getState().tick();
    const player = useGameStore.getState().player;
    expect(player.spiritQi).toBe(8); // 一级聚灵阵 4/秒 × 2 秒
    expect(player.realm.cultivationMicro).toBe(0);
    expect(player.cultivationRoundProgressSec).toBe(2);
    for (let i = 0; i < 3; i++) useGameStore.getState().tick();
    expect(useGameStore.getState().player.realm.cultivationMicro).toBe(20 * 57600);
  });
});

// These cases exercise roles created before the cultivation and Qi cutovers.
vi.hoisted(() => vi.stubEnv('VITE_CULTIVATION_BALANCE_EFFECTIVE_AT','2099-01-01T00:00:00Z'));
