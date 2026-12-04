import {
  DECAY, getSpiritArrayUpgradePlan, getSpiritGradeOfStage, getSpiritResonance, getQiArrayLevel, getQiCultivationBonusBp,
  computeCombatStats, computeCombatStatsWithBreakdown, QI_ECONOMY, spiritResonanceTiers,
  resourceUnits, SKILL_CONFIG, SPIRIT_ELEMENTS,
  type ElementId, type PlayerState,
} from '@xianxia/shared';
import { formatGameNumber } from '../../utils/formatNumber';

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
export const materialCount = (micros: number) => formatGameNumber(resourceUnits(micros));
export const materialShortage = (micros: number) => number.format(Math.ceil(resourceUnits(micros)));
export function directEffects(element: ElementId, before: number, after: number, player?: PlayerState) {
  if (player?.qiEconomyRulesVersion) {
    const withStage = (stage: number) => ({...player, spiritRoots: {...player.spiritRoots,
      stages: {...player.spiritRoots.stages, [element]: stage}}});
    if (player.qiV2) {
      const value = (stage: number, stat: typeof SKILL_CONFIG.statMeta[number]['id']) => {
        const {steps} = computeCombatStatsWithBreakdown(withStage(stage),stat);
        const root = steps.find(step=>step.kind==='root'&&step.sourceId===element);
        const final = steps.find(step=>step.kind==='multiplier'&&step.sourceId==='final');
        return root ? (root.after-root.before)*(final?.factor??1) : 0;
      };
      const ids: readonly string[] = QI_ECONOMY.rootAttributes[element];
      return SKILL_CONFIG.statMeta.filter(meta=>ids.includes(meta.id)).map(meta=>{
        const old=value(before,meta.id), next=value(after,meta.id);
        return {...meta,before:old,after:next,delta:next-old};
      });
    }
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
  const array = player.qiEconomyRulesVersion === 1 ? getQiArrayLevel(plan.level) : null;
  const nextArray = player.qiEconomyRulesVersion === 1 && plan.next ? getQiArrayLevel(plan.next.level) : null;
  const baseFull = player.spiritQi >= plan.current.poolCapacity;
  const reserve = player.qiEconomy?.reserve ?? 0;
  const reserveCapacity = array?.reserveCapacity ?? 0;
  const reserveUnlocked = reserveCapacity > 0;
  const reserveFull = reserveUnlocked && reserve >= reserveCapacity;
  const storageTitle = !baseFull ? '灵气汇聚中'
    : !array ? '已达储量上限'
    : reserveFull ? '基础池与灵池已满'
    : reserveUnlocked ? '基础池已满，灵池继续收集'
    : '基础池已满，灵池尚未开启';
  const storageHint = !baseFull ? '本轮灵气优先进入基础池。'
    : reserveUnlocked && !reserveFull ? '基础池溢出的灵气流入灵池。'
    : '后续溢出的灵气会损失。';
  return {...plan, factor, materials, array, nextArray, baseFull, reserve, reserveCapacity, reserveUnlocked,
    storageTitle, storageHint,
    bonusBp: getQiCultivationBonusBp(player),
    nextBonusBp: plan.next ? getQiCultivationBonusBp({...player, spiritArrayLevel: plan.next.level}) : null,
    missing: materials.filter(item => item.missing > 0 || item.capacityShortage > 0),
    rate: plan.current.qiPerSecond * factor};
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
