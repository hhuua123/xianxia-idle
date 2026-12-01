import {
  DECAY, getSpiritArrayLevel, getSpiritGradeOfStage, getSpiritResonance,
  RESONANCE_THRESHOLDS, RESOURCE_MICROS_PER_UNIT, resourceUnits, SKILL_CONFIG, SPIRIT_ELEMENTS,
  type ElementId, type PlayerState,
} from '@xianxia/shared';

export const equipmentMaterials = [
  {id:'wood', label:'灵木', facility:'forest', element:'wood'},
  {id:'iron', label:'玄铁', facility:'mine', element:'metal'},
  {id:'herb', label:'灵草', facility:'garden', element:'wood'},
] as const;
export const elementName = (id: ElementId) => SPIRIT_ELEMENTS.find((element)=>element.id === id)!.name;
export const stageName = (stage: number) => {
  const grade = getSpiritGradeOfStage(stage);
  return grade ? `${grade.name}第 ${stage} 阶` : '未觉醒';
};
export const number = new Intl.NumberFormat('zh-CN',{maximumFractionDigits:8});
export const pct = (factor: number) => `${number.format(factor*100)}%`;
export const directEffects = (element: ElementId, before: number, after: number) =>
  SKILL_CONFIG.statMeta.flatMap((meta) => {
    const gain = SKILL_CONFIG.rootPerStage[element]?.[meta.id];
    return gain ? [{...meta,before: before*gain,after: after*gain,delta: (after-before)*gain}] : [];
  });

export function arrayPlan(player: PlayerState) {
  const current = getSpiritArrayLevel(player.spiritArrayLevel);
  const cost = current.upgradeCost;
  const next = cost ? getSpiritArrayLevel(player.spiritArrayLevel+1) : null;
  const factor = player.age >= player.lifespan.base + player.lifespan.bonusYears
    ? DECAY.cultivationEfficiencyRate : 1;
  const materials = cost ? equipmentMaterials.map((material) => {
    const needed = cost[material.id] * RESOURCE_MICROS_PER_UNIT;
    const holding = player.resources[material.id];
    return {...material, holding, needed, missing: Math.max(0,needed-holding)};
  }) : [];
  return {current,next,factor,materials,missing:materials.filter((item)=>item.missing>0),
    full:player.spiritQi>=current.poolCapacity, rate:current.qiPerSecond*factor};
}

export function getResonancePlan(player: PlayerState, requested?: string) {
  const active = getSpiritResonance(player);
  const achieved = (stage: number) => SPIRIT_ELEMENTS.every(({id})=>player.spiritRoots.stages[id]>=stage);
  const target = RESONANCE_THRESHOLDS.find(({id})=>id===requested) ??
    RESONANCE_THRESHOLDS.find(({minStage})=>!achieved(minStage)) ?? RESONANCE_THRESHOLDS.at(-1)!;
  const missing = SPIRIT_ELEMENTS.filter(({id})=>player.spiritRoots.stages[id]<target.minStage);
  return {target, active, missing, count:SPIRIT_ELEMENTS.length-missing.length,
    complete:active?.thresholdId===RESONANCE_THRESHOLDS.at(-1)?.id};
}
export const materialCount = (micros: number) => number.format(resourceUnits(micros));
