/** 山门纳徒的开卷展示。只整理服务端回执，不参与结算。 */
import { DISCIPLE_RULES as R, type Disciple, type SyncResponse } from '@xianxia/shared';

export type RecruitCard =
  | { kind: 'loot'; itemId: string; amount: number }
  | { kind: 'disciple'; unit: Disciple };

/**
 * 把一次招募的回执还原成逐张卡片：物资在前，新道徒压轴。
 * 回执只有合计，每卷物资的份数固定，可以按份拆回；对不上张数时返回空，页面只留文字结果。
 */
export function recruitCards(response: SyncResponse | undefined, tier: Disciple['tier'], count: number): RecruitCard[] {
  // 之后的快照可能已含其他设备的操作，只认本次回执对应的版本。
  if (!response || response.qiActionCommit?.version !== response.version) return [];
  const receipt = response.actionResults.at(-1) as
    | { reward?: { spiritStones: number; items: { itemId: string; quantity: number }[] } }
    | undefined;
  if (!receipt?.reward) return [];
  const { spiritStones, items } = receipt.reward;
  const cards: RecruitCard[] = [];
  for (const { itemId, amount } of R.loot) {
    const total = itemId ? (items.find((i) => i.itemId === itemId)?.quantity ?? 0) : spiritStones;
    for (let n = 0; n < Math.floor(total / amount); n++) cards.push({ kind: 'loot', itemId, amount });
  }
  const fresh = count - cards.length;
  if (fresh < 0) return [];
  const units = (response.state.disciples?.units ?? []).filter((u) => u.tier === tier);
  if (fresh > units.length) return [];
  for (const unit of fresh ? units.slice(-fresh) : []) cards.push({ kind: 'disciple', unit });
  return cards;
}

/** 本次每卷的出率。席位已满时不再出道徒。 */
export function recruitOdds(full: boolean) {
  const chance = full ? 0 : R.recruitChance;
  let from = 0;
  const loot = R.loot.map((l) => {
    const share = l.until - from;
    from = l.until;
    return { itemId: l.itemId as string, amount: l.amount as number, chance: share * (1 - chance) };
  });
  return { disciple: chance, loot };
}
