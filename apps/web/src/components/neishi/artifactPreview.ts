import {
  CRAFTING_CONFIG, computeCombatStats, feedNatalArtifact, getGearConfig, getMaterialAmount, type PlayerState,
} from '@xianxia/shared';

export function getArtifactProgress(artifact: PlayerState['natalArtifact']) {
  const thresholds = CRAFTING_CONFIG.artifact.experienceThresholds;
  const start = thresholds[artifact.level - 1];
  const next = thresholds[artifact.level];
  return { current: artifact.experience - start, goal: next === undefined ? 0 : next - start, max: next === undefined };
}

export function previewArtifact(player: PlayerState, ids: number[], rawIron: string, includeEnhanced: boolean) {
  const iron = rawIron.trim() === '' ? 0 : /^\d+$/.test(rawIron) ? Number(rawIron) : NaN;
  if (!Number.isSafeInteger(iron) || iron < 0) return {ok:false, reason:'请输入非负整数玄铁数量'} as const;
  if (iron > getMaterialAmount(player, 'iron')) return {ok:false, reason:'玄铁数量超过当前持有量'} as const;
  if (!ids.length && iron === 0) return {ok:false, reason:'请选择装备或投入玄铁'} as const;
  const materials = ids.map((id) => player.inventory.find((entry) => entry.instanceId === id));
  if (materials.some((entry) => !entry || entry.locked || !getGearConfig(entry.itemId)))
    return {ok:false, reason:'所选装备已离开纳戒、被锁定或无法温养，请重新选择'} as const;
  const entries = materials.filter((entry) => entry !== undefined);
  if (!includeEnhanced && entries.some((entry) => entry.enhanceLevel > 0))
    return {ok:false, reason:'选择中有受保护的强化装备，请重新选择'} as const;
  const result = feedNatalArtifact(player, ids, iron);
  if (!result.ok) {
    const labels: Record<string, string> = { artifact_realm_required:'达到解锁境界后可温养', artifact_max_level:'本命法宝已满阶', resource_overflow:'器灵经验超出可结算范围' };
    return {ok:false, reason:labels[result.reason] ?? '当前状态无法温养，请核对所选材料'} as const;
  }
  return {
    ok:true, iron, entries, detail:result.detail,
    ironRemaining:getMaterialAmount(result.nextState,'iron'),
    before:computeCombatStats(player), after:computeCombatStats(result.nextState),
    current:player.natalArtifact, next:result.nextState.natalArtifact,
    signature:JSON.stringify([player.natalArtifact, [...entries].sort((a,b)=>a.instanceId-b.instanceId), result.detail]),
  } as const;
}
export type ArtifactPreview = Extract<ReturnType<typeof previewArtifact>, {ok:true}>;
