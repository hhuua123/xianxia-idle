import { deepFreeze } from '../engine/configValidate';
import { EQUIPMENT_SLOT_IDS, type PlayerState, type RealmId } from '../types/player';

export const ENHANCEMENT_CAPS = deepFreeze({
  mortal: [0],
  body: [0, 0, 0],
  qi: [0, 0, 0],
  foundation: [0, 0, 5],
  jindan: [6, 7, 8, 9, 10],
  yuanying: [11, 12, 15, 18, 20],
} satisfies Record<RealmId, number[]>);

export const RESONANCE_STAGES = deepFreeze([
  { level: 0, name: '凡器', title: '灵光未显', bonus: 0 },
  { level: 5, name: '淬形', title: '青芒初现', bonus: 5 },
  { level: 10, name: '铭纹', title: '灵纹交辉', bonus: 10 },
  { level: 15, name: '凝魄', title: '器魄相融', bonus: 15 },
  { level: 20, name: '通玄', title: '六器通玄', bonus: 25 },
]);

export const SHA_FIRST_CLEAR_BONUS = 18;
export const ADVANCED_ENHANCE_MATERIALS = ['secret_immortal_wood', 'secret_rainbow_stone'] as const;
export type AdvancedEnhanceMaterial = (typeof ADVANCED_ENHANCE_MATERIALS)[number];
export const ADVANCED_DROPS: Readonly<Record<number, number>> = deepFreeze({ 3: 1, 6: 2 });

export function enhancementCap(p: Pick<PlayerState, 'realm'>) {
  return ENHANCEMENT_CAPS[p.realm.realmId]?.[p.realm.periodIndex] ?? 0;
}

export function resonanceStage(level: number) {
  return RESONANCE_STAGES.reduce((best, s) => (s.level <= level ? s : best), RESONANCE_STAGES[0]);
}

/** 每组独立取最高档，空位按零级。 */
export function gearResonance(p: Pick<PlayerState, 'equipmentSlots'>) {
  const levels = EQUIPMENT_SLOT_IDS.map((slot) => p.equipmentSlots[slot]?.enhanceLevel ?? 0).sort(
    (a, b) => b - a,
  );
  const three = resonanceStage(levels[2]),
    six = resonanceStage(levels[5]);
  return { three, six, bonus: three.bonus + six.bonus };
}
