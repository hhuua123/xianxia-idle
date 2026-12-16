export const MAKEUP_LIMIT = 3;
export const MAKEUP_COST = 5;
const stones = (amount: number) => ({ kind: 'spiritStone', amount } as const);
const fate = (amount: number) => ({ kind: 'fate', amount } as const);
const core = (slot: string) => ({ kind: 'material', itemId: `forge_${slot}_core`, amount: 1 } as const);

// 按自然月日号发放。六种铸材均在二月内轮完，月底奖励随当月天数截取。
export const CHECKIN_REWARDS = [
  stones(300), core('weapon'), stones(400), fate(5), stones(500), core('armor'), fate(10),
  stones(400), core('helm'), stones(500), fate(5), stones(600), core('ring'), fate(10),
  stones(500), core('boots'), stones(600), fate(5), stones(700), core('necklace'), fate(15),
  stones(600), core('weapon'), stones(700), fate(5), stones(800), core('armor'), fate(20),
  stones(900), fate(10), stones(1000),
] as const;
