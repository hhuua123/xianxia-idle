import { expect, it } from 'vitest';
import { GONGFA, getGongfaLevel, gongfaEffectName } from '@xianxia/shared';
import { describeGongfa } from '../components/gongfa/GongfaEffects';

it('所有功法各阶逐级显示实际基础属性和具名特效，满层不显示虚构增量', () => {
  const names = new Map<string, string>();
  for (const skill of GONGFA)
    for (const form of skill.forms)
      for (const row of form.levels) {
        const details = getGongfaLevel(skill.id, form.tier, row.level)!;
        const next = getGongfaLevel(skill.id, form.tier, row.level + 1);
        const result = describeGongfa(details, next);
        const text = JSON.stringify(result);
        expect(text, skill.id).not.toMatch(/undefined|NaN|Infinity|null/);
        expect(text, skill.id).not.toMatch(/\d\.\d/);
        expect(result.base.length, skill.id).toBeGreaterThan(0);
        expect(result.effects, skill.id).toHaveLength(skill.category === 'attack' ? 2 : 1);
        if (!next) expect(text).not.toContain('→');
        if (form.effect) {
          const { kind } = form.effect;
          const name = result.effects.at(-1)!.name;
          expect(name).toBe(gongfaEffectName(kind));
          expect(names.get(kind) ?? name).toBe(name);
          names.set(kind, name);
        }
      }
  expect(new Set(names.values()).size).toBe(names.size);
});
