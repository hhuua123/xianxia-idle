import {
  DECAY, getSpiritArrayUpgradePlan, getSpiritGradeOfStage, getSpiritResonance, getQiArrayLevel, getQiCultivationBonusBp,
  computeCombatStats, QI_ECONOMY, spiritResonanceTiers,
  resourceUnits, SKILL_CONFIG, SPIRIT_ELEMENTS,
  type ElementId, type PlayerState,
} from '@xianxia/shared';

export const equipmentMaterials = [
  {id:'wood', label:'灵木', facility:'forest', element:'wood'},
  {id:'iron', label:'玄铁', facility:'mine', element:'metal'},
  {id:'herb', label:'灵草', facility:'garden', element:'wood'},
] as const;
export const elementName = (id: ElementId) => SPIRIT_ELEMENTS.find((element)=>element.id === id)!.name;
export const stageName = (stage: number, rules?: PlayerState['qiEconomyRulesVersion']) => {
  const grade = getSpiritGradeOfStage(stage, rules);
  return grade ? `${grade.name}第 ${rules ? stage - grade.stageFrom + 1 : stage} 阶` : '未觉醒';
};
export const number = new Intl.NumberFormat('zh-CN',{maximumFractionDigits:8});
export const pct = (factor: number) => `${number.format(factor*100)}%`;
export function directEffects(element: ElementId, before: number, after: number, player?: PlayerState) {
  if (player?.qiEconomyRulesVersion) {
    const withStage = (stage: number) => ({...player, spiritRoots: {...player.spiritRoots,
      stages: {...player.spiritRoots.stages, [element]: stage}}});
    const current = computeCombatStats(withStage(before));
    const next = computeCombatStats(withStage(after));
    const affected: readonly string[] = QI_ECONOMY.rootAttributes[element];
    return SKILL_CONFIG.statMeta.filter(meta => affected.includes(meta.id)).map(meta => ({
      ...meta, before: current[meta.id], after: next[meta.id], delta: next[meta.id] - current[meta.id],
    }));
  }
  return SKILL_CONFIG.statMeta.flatMap((meta) => {
    const gain = SKILL_CONFIG.rootPerStage[element]?.[meta.id];
    return gain ? [{...meta,before: before*gain,after: after*gain,delta: (after-before)*gain}] : [];
  });
}

export function arrayPlan(player: PlayerState) {
  const plan = getSpiritArrayUpgradePlan(player);
  const factor = player.age >= player.lifespan.base + player.lifespan.bonusYears
    ? DECAY.cultivationEfficiencyRate : 1;
  const materials = plan.materials.map(item => ({
    ...equipmentMaterials.find(material => material.id === item.material)!,
    holding: item.held, needed: item.required, missing: item.shortage,
    capacity: item.capacity, capacityShortage: item.capacityShortage, minimumLevel: item.minimumLevel,
  }));
  const array = player.qiEconomyRulesVersion ? getQiArrayLevel(plan.level) : null;
  const nextArray = player.qiEconomyRulesVersion && plan.next ? getQiArrayLevel(plan.next.level) : null;
  return {...plan, factor, materials, array, nextArray,
    bonusBp: getQiCultivationBonusBp(player),
    nextBonusBp: plan.next ? getQiCultivationBonusBp({...player, spiritArrayLevel: plan.next.level}) : null,
    missing: materials.filter(item => item.missing > 0 || item.capacityShortage > 0),
    full: player.spiritQi >= plan.current.poolCapacity, rate: plan.current.qiPerSecond * factor};
}

export function getResonancePlan(player: PlayerState, requested?: string) {
  const active = getSpiritResonance(player);
  const tiers = spiritResonanceTiers(player);
  const achieved = (stage: number) => SPIRIT_ELEMENTS.every(({id})=>player.spiritRoots.stages[id]>=stage);
  const target = tiers.find(({id})=>id===requested) ??
    tiers.find(({minStage})=>!achieved(minStage)) ?? tiers.at(-1)!;
  const missing = SPIRIT_ELEMENTS.filter(({id})=>player.spiritRoots.stages[id]<target.minStage);
  return {target, active, missing, tiers, count:SPIRIT_ELEMENTS.length-missing.length,
    complete:active?.thresholdId===tiers.at(-1)?.id};
}
export const materialCount = (micros: number) => number.format(resourceUnits(micros));
