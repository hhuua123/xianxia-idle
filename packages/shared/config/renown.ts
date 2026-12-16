/** 川国声望永久累计。名望待遇按账户总声望判断，不要求佩戴称号。 */
export const RENOWN_RANKS = [
  { at: 0, title: '无名小卒', benefit: '初入川国，可从宗门悬赏与论剑扬名。', visits: 0 },
  { at: 100, title: '初露锋芒', benefit: '商盟普通灵石商品享九八折。', visits: 0 },
  { at: 300, title: '小有名气', benefit: '每日一封洞府拜帖，可预览明日拍品。', visits: 1 },
  { at: 600, title: '声名鹊起', benefit: '每日两封拜帖，天川拍卖会增拍一件。', visits: 2 },
  { at: 1200, title: '名动一方', benefit: '可登记求购品类，商盟优先寻访。', visits: 2 },
  { at: 2500, title: '威震川国', benefit: '每日三封拜帖，获邀参加珍品专拍。', visits: 3 },
  { at: 5000, title: '名满天下', benefit: '可委托商盟寻访指定拍品。', visits: 3 },
  { at: 10000, title: '一代宗师', benefit: '每日四封拜帖，商盟优先呈上珍品。', visits: 4 },
] as const;
export const RENOWN = {
  discountPercent: 98,
  rareAuctionStepPerGrade: 65,
  bounties: { qi: 2, foundation: 3, jindan: 4, yuanying: 5 },
  tournament: { sect: [5, 15, 30], chuanguo: [15, 40, 100] },
  bosses: [10, 12, 15, 18, 20, 25, 30, 35, 40, 45, 50],
  forbidden: [30, 40, 50, 60, 80, 100],
  tower: [20, 30, 40, 50, 60, 70, 80, 90, 100],
} as const;
export const AUCTION_PRIVILEGES = [
  { at: RENOWN_RANKS[2].at, label: '明日预告', id: 'preview' },
  { at: RENOWN_RANKS[3].at, label: '每日增拍一件', id: 'vip' },
  { at: RENOWN_RANKS[4].at, label: '求购品类', id: 'category' },
  { at: RENOWN_RANKS[5].at, label: '破境丹专拍', id: 'rare' },
  { at: RENOWN_RANKS[6].at, label: '指定拍品', id: 'exact' },
  { at: RENOWN_RANKS[7].at, label: '优先呈上珍品', id: 'master' },
] as const;
export function renownRank(points: number) {
  return RENOWN_RANKS.filter((r) => points >= r.at).length - 1;
}
export function tournamentRenown(scope: 'sect' | 'chuanguo', rank: number) {
  return RENOWN.tournament[scope][rank === 1 ? 2 : rank <= 8 ? 1 : 0];
}
export function towerRenown(floor: number) {
  return RENOWN.tower[floor / 10 - 1] ?? 0;
}
