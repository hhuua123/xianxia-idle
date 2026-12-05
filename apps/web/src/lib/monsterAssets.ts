import { getMonster } from '@xianxia/shared';

const BASE = '/assets/monsters';

/** 怪物库头像：512 主图用于阵中头像与详情，128 缩略图用于出手次序等小尺寸位置。 */
export function monsterPortrait(monsterId: string | undefined) {
  if (!monsterId || !getMonster(monsterId)) return undefined;
  return { battle: `${BASE}/battle/${monsterId}.webp`, thumb: `${BASE}/thumb/${monsterId}.webp` };
}
