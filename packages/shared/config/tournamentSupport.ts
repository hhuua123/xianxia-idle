// 各队出战时按主将攻血分摊。双随从分摊同一份预算，灵兽另有物种技能。
export const TOURNAMENT_SUPPORT = {
  // 单带灵兽、单带傀儡概率相同，剩余为双随从。
  singleKindBp: {sect: 4000, chuanguo: 3000},
  playerPuppetBp: 3000,
  single: {leader: 9250, each: 1350},
  double: {leader: 9000, each: 850},
  tiers: {qi: 1, foundation: 1, jindan: 2},
} as const;
