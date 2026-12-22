import { itemRegistration } from '../engine/itemRegistry';
import book from './soulStories.json';
export const SOUL_BOOK = book;
export const SOUL_RULES = {
  introMs: 600000,
  visitMs: 14400000,
  hours: [4, 8, 12, 24],
  lockMs: 86400000,
  slots: [1, 4, 8],
  unlockVisits: [0, 0, 6, 6, 18, 18],
  wish: 0.75,
  weights: [
    [45, 30, 20, 5],
    [35, 30, 25, 10],
  ],
  ink: 3,
  finalVisit: 5,
  letterVisit: 3,
  phases: [3, 5, 7, 9, 10],
  tiers: [2, 3, 5],
} as const;
export const escapeModes = {
  all: '任意渡劫',
  period: '跨期及以上',
  realm: '仅大境界',
  off: '暂不用遁法',
} as const;
export const soulArt = (volume: number, ending?: number) =>
  '/assets/soul/' +
  (ending === undefined ? 'scene-' : 'ending-') +
  String(volume + 1).padStart(2, '0') +
  (ending === undefined ? '' : ending ? 'b' : 'a') +
  '.webp';
export const soulRelic = (no: string) => itemRegistration('relic_' + no);
export const relicArt = (no: string) => soulRelic(no).icon;

// 每卷五件、三档成卷、一个陈列位。百分比与面板点数分别记录。
export const soulRewards = [
  [
    { xp: 10 },
    { xp: 15 },
    { xp: 20 },
    { xp: 25 },
    { xp: 30 },
    { xp: 10 },
    { xp: 20 },
    { base: 0.5 },
    { xp: 120 },
  ],
  [
    { beastHP: 1 },
    { beastAtk: 1 },
    { beastHP: 1 },
    { beastAtk: 1 },
    { beastHP: 1, beastAtk: 1 },
    { beastHP: 1 },
    { beastAtk: 1 },
    { beastHP: 1, beastAtk: 1 },
    { beastAtk: 5 },
  ],
  [
    { renown: 5 },
    { renown: 10 },
    { renown: 15 },
    { renown: 20 },
    { renown: 30 },
    { renown: 5 },
    { renown: 15 },
    { renown: 20 },
    { bounty: 3 },
  ],
  [
    { wood: 1 },
    { fire: 1 },
    { metal: 1 },
    { water: 1 },
    { earth: 1 },
    { array: 2 },
    { array: 4 },
    { roots: 1 },
    { petCost: 5 },
  ],
  [
    { farm: 1 },
    { forest: 1 },
    { mine: 1 },
    { garden: 1 },
    { farm: 1, forest: 1, mine: 1, garden: 1 },
    { building: 1 },
    { building: 1 },
    { building: 1 },
    { forest: 5 },
  ],
  [
    { attack: 60 },
    { attack: 90 },
    { attack: 120 },
    { attack: 180 },
    { attack: 250 },
    { attack: 100 },
    { attack: 200 },
    { crit: 1 },
    { speed: 1 },
  ],
  [
    { dan: 1 },
    { forge: 1 },
    { dan: 1 },
    { forge: 1 },
    { dan: 1, forge: 1 },
    { dan: 1 },
    { forge: 1 },
    { dan: 1, forge: 1 },
    { dan: 5, forge: 5 },
  ],
  [
    { spirit: 1 },
    { spirit: 2 },
    { spirit: 3 },
    { spirit: 4 },
    { spirit: 5 },
    { spirit: 2 },
    { spirit: 3 },
    { qiRecovery: 1 },
    { spirit: 12 },
  ],
  [
    { qi: 1 },
    { capacity: 1 },
    { qi: 1 },
    { capacity: 1 },
    { qi: 1 },
    { capacity: 1 },
    { capacity: 1 },
    { qi: 1 },
    { array: 6 },
  ],
  [
    { plot: 1 },
    { plot: 1 },
    { plot: 1 },
    { plot: 1 },
    { plot: 1 },
    { plot: 1 },
    { plot: 2 },
    { plot: 2 },
    { fruit: 5 },
  ],
  [
    { mifa: 1 },
    { mifa: 1 },
    { mifa: 1 },
    { mifa: 1 },
    { mifa: 1 },
    { xp: 10 },
    { xp: 10 },
    { base: 0.5 },
    { mifa: 10 },
  ],
  [
    { health: 400 },
    { health: 600 },
    { health: 900 },
    { health: 1100 },
    { health: 2000 },
    { physicalResist: 1 },
    { magicResist: 1 },
    { health: 1000 },
    { health: 4000 },
  ],
];
type RewardKeys<T> = T extends unknown ? keyof T : never;
export type SoulBonus = RewardKeys<(typeof soulRewards)[number][number]>;
