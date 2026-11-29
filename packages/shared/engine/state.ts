/**
 * 玩家存档工厂与纯函数辅助：所有引擎模块通过 clonePlayerState
 * 保证「输入 state 绝不被原地修改」的纯函数红线。
 */

import { INITIAL, getRealmConfig } from './config';
import type { PlayerState } from '../types/player';

/** 创建全新玩家存档（凡人 · 第 1 层 · 16 岁） */
export function createInitialPlayerState(): PlayerState {
  return {
    version: 1,
    worldLayer: 'chuanguo',
    reincarnationCount: 0,
    realm: {
      realmId: 'mortal',
      periodIndex: 0,
      layer: 1,
      cultivationMicro: 0,
    },
    age: INITIAL.startAge,
    lifespan: { base: getRealmConfig('mortal').baseLifespan, bonusYears: 0 },
    injury: { active: false, healAtAge: 0 },
    breakthroughFailCount: 0,
    pillsUsedByRealm: {},
    lastSyncAt: 0,
  };
}

/** 深拷贝存档（所有嵌套字段均为扁平对象，浅层展开即等价深拷贝） */
export function clonePlayerState(state: PlayerState): PlayerState {
  return {
    ...state,
    realm: { ...state.realm },
    lifespan: { ...state.lifespan },
    injury: { ...state.injury },
    pillsUsedByRealm: { ...state.pillsUsedByRealm },
  };
}
