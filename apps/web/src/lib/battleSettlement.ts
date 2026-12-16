import { MAP_CONFIG, type ExploreDetail } from '@xianxia/shared';

type MapOutcome = Pick<ExploreDetail, 'reputationGained' | 'domination' | 'chain' | 'setback'>;

// 有战报的历练只在最后一场结算栏呈现这些信息，回看时也不再创建飘字。
export function explorationSettlement(detail: Partial<MapOutcome>): string | undefined {
  const notes: string[] = [];
  if (detail.reputationGained) notes.push(`声望 +${detail.reputationGained}`);
  if (detail.domination) notes.push('气势碾压');
  if (detail.chain?.completed) notes.push('奇遇链圆满 · 下一品装备入戒');
  if (detail.setback) notes.push(`负伤 · 退回 ${detail.setback.toExploration}/${MAP_CONFIG.explorationMax}`);
  return notes.join(' · ') || undefined;
}
