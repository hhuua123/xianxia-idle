import { useState } from 'react';
import {
  GONGFA_CONDITIONS,
  SKILL_CONFIG,
  getGongfaLevel,
  gongfaEffectName,
  getLearnedGongfa,
  type GongfaDefinition,
  type GongfaLevel,
  type PlayerState,
} from '@xianxia/shared';
import { GameButton, ScrollModal } from '../game';
import './gongfa-effects.css';

type Details = NonNullable<ReturnType<typeof getGongfaLevel>>;
type ValueKey = keyof NonNullable<GongfaLevel['effectValues']>;

// 固定属性为整数。特效和面板联动只在此处取整，避免把非零的小幅收益写成 0。
const whole = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 0 });
function amountText(n: number) {
  if (n > 0 && n < 1) return '不足1';
  return (Math.abs(n - Math.round(n)) > 1e-7 ? '约' : '') + whole.format(n);
}
export function gongfaDelta(n: number) {
  return (n < 0 ? '−' : '+') + amountText(Math.abs(n));
}
function value(a: number, b?: number, unit = '%') {
  const before = amountText(a);
  const after = b === undefined ? before : amountText(b);
  return before + unit + (after === before ? '' : ' → ' + after + unit);
}

export function describeGongfa(current: Details, next?: Details) {
  const { form, row } = current;
  const effect = form.effect;
  const attribute = (id: string) => SKILL_CONFIG.statMeta.find((s) => s.id === id)!.name;
  const base = SKILL_CONFIG.statMeta.flatMap(({ id, name, percent }) => {
    const n = row.flatStats[id];
    return n === undefined ? [] : [name + ' +' + value(n, next?.row.flatStats[id], percent ? '%' : '')];
  });
  const effects: { name: string; text: string }[] = [];
  if (row.originPercent) {
    const { stat, pp } = row.originPercent;
    effects.push({
      name: stat === 'health' ? '生生不息' : '元气化锋',
      text: `主修时，${attribute(stat)}额外提高 ${value(pp, next?.row.originPercent?.pp)}。`,
    });
  }
  if (form.damageWeights && row.damageCoefficient !== undefined) {
    const { physical, magic } = form.damageWeights;
    const ratio = value(
      row.damageCoefficient * 100,
      next?.row.damageCoefficient === undefined ? undefined : next.row.damageCoefficient * 100,
    );
    const channel =
      physical && magic
        ? `混合伤害（物理 ${amountText(physical * 100)}%，仙术 ${amountText(magic * 100)}%）`
        : physical
          ? '物理伤害'
          : '仙术伤害';
    effects.push({
      name: physical && magic ? '法武合击' : physical ? '劲击' : '灵击',
      text: `造成攻击力 ${ratio} 的${channel}。`,
    });
  }
  if (effect) {
    const e = effect;
    const amount = (key: ValueKey, unit = '%') =>
      value(row.effectValues![key]!, next?.row.effectValues?.[key], unit);
    const channels = e.channels?.map((c) => (c === 'physical' ? '物理' : '仙术')).join('和');
    const resist = e.channels?.map((c) => (c === 'physical' ? '物抗' : '仙抗')).join('和');
    const hit = () =>
      row.effectValues?.chancePp === undefined ? '命中后，' : `命中后有 ${amount('chancePp')} 概率`;
    const ward = () => `获得相当于自身最大生命 ${amount('shieldPctMaxHp')} 的护盾`;
    const cleanse = () => `有 ${amount('chancePp')} 概率净化自身 ${e.cleanseCount} 个负面效果`;
    function describe(): string {
      switch (e.kind) {
        case 'spirit_refund_on_hit':
          return `命中后返还 ${amount('amount', '')} 点神识，最多返还本招消耗。`;
        case 'next_accuracy':
        case 'next_crit':
          return `命中后，自身接下来 ${e.windowOwnOpportunities} 回合内，下一次攻击的${e.kind === 'next_crit' ? '暴击率' : '命中率'}提高 ${amount('pp', ' 个百分点')}。`;
        case 'resist_down':
        case 'attack_down':
        case 'accuracy_down':
        case 'evade_down':
        case 'crit_resist_down': {
          const label = {
            resist_down: resist,
            attack_down: '攻击',
            accuracy_down: '命中率',
            evade_down: '闪避率',
            crit_resist_down: '抗暴率',
          }[e.kind];
          const change = row.effectValues?.pp === undefined ? amount('pct') : amount('pp', ' 个百分点');
          return `${hit()}使目标${label}降低 ${change}，持续目标 ${e.durationTargetOpportunities} 回合。`;
        }
        case 'attack_up':
        case 'resist_up':
        case 'evade_up': {
          const label = { attack_up: '攻击', resist_up: resist, evade_up: '闪避率' }[e.kind];
          return `命中后，自身${label}提高 ${e.kind === 'evade_up' ? amount('pp', ' 个百分点') : amount('pct')}，持续 ${e.durationOwnOpportunities} 回合。`;
        }
        case 'conditional_damage': {
          const condition = GONGFA_CONDITIONS[e.predicate!];
          const test =
            condition.sample === 'before_cast'
              ? `施放前目标生命不高于 ${condition.targetHpPp}%`
              : '伤害结算前目标已被破甲或物抗降低';
          return `${test}时，本招伤害提高 ${amount('pct')}。`;
        }
        case 'penetration':
          return `本招无视目标 ${amount('pct')} 的${resist}。`;
        case 'life_steal':
          return `回复本招实际造成生命伤害的 ${amount('pctActualHpDamage')}。单次最多回复自身最大生命的 ${amount('castCapPctMaxHp')}，每场最多 ${e.battleHealCapPctMaxHp}%。`;
        case 'spirit_mark':
          return `命中后标记目标 ${e.windowTargetOpportunities} 回合。自身下一次命中该目标时伤害提高 ${amount('nextDamagePct')}，伙伴攻击不消耗印记。`;
        case 'outgoing_damage_down':
          return `命中后，目标接下来 ${e.windowTargetOpportunities} 回合内的 ${e.charges} 次攻击伤害降低 ${amount('pct')}。`;
        case 'shield_on_hit':
          return `命中后${ward()}，持续敌方 ${e.shieldLifetimeEnemyOpportunities} 回合。每场累计护盾上限为自身最大生命的 ${e.battleShieldGeneratedCapPctMaxHp}%。`;
        case 'cast_accuracy':
          return `本招命中率提高 ${amount('pp', ' 个百分点')}。`;
        case 'start_shield':
          return `开战时${ward()}。`;
        case 'opening_reduction':
          return `开战后前 ${e.charges} 次受到敌方本体攻击时，${channels}伤害降低 ${amount('pct')}。`;
        case 'crit_extra_reduction':
          return `遭受${channels}暴击时，暴击造成的额外伤害降低 ${amount('pct')}。`;
        case 'cleanse_start':
          return `自身回合开始时，回神后、判定受控前，${cleanse()}。`;
        case 'threshold_shield':
          return `受到生命伤害后仍存活且生命不高于 ${e.thresholdHpPp}% 时，${ward()}。`;
        case 'opening_heal':
          return `自身第 ${e.opportunities!.join('、')} 回合结束时，各回复最大生命的 ${amount('healPctMaxHp')}。`;
        case 'constant_reduction':
          return `受到的${channels}伤害降低 ${amount('pct')}。`;
        case 'reflect':
          return `受击存活时，将本次生命损失的 ${amount('pctActualHpDamage')} 以物理伤害反震。反震基础伤害不超过自身攻击的 ${amount('capPctSelfAttack')} 和敌方最大生命的 ${e.enemyMaxHpCapPp}%。`;
        case 'mana_on_damage':
          return `受到生命伤害后仍存活时，回复 ${amount('amount', '')} 点神识。`;
        case 'mana_condition_reduction':
          return `神识不低于上限的 ${e.thresholdSpiritPp}% 时，受到的${channels}伤害降低 ${amount('pct')}。`;
        case 'constant_evade':
          return `护持期间，闪避率提高 ${amount('pp', ' 个百分点')}。`;
        case 'shield_on_evade':
          return `闪避敌方本体攻击后${ward()}，持续敌方 ${e.shieldLifetimeEnemyOpportunities} 回合。`;
        case 'cleanse_on_evade':
          return `闪避敌方本体攻击后，${cleanse()}。`;
      }
    }
    effects.push({
      name: gongfaEffectName(e.kind),
      text: describe() + (e.uses && e.kind !== 'opening_heal' ? `每场最多 ${e.uses} 次。` : ''),
    });
  }
  return { base, effects };
}

function highlight(text: string) {
  return text
    .split(/([+]?(?:约|不足)?\d[\d,]*%?)/g)
    .map((part, i) => (i % 2 ? <b key={i}>{part}</b> : part));
}

export function GongfaEffects({ current, next }: { current: Details; next?: Details }) {
  const { form, skill } = current;
  const { base, effects } = describeGongfa(current, next);
  const cooldown = form.cooldown ?? form.effect?.icd;
  return (
    <section className="gf-summary" aria-label="功法效果">
      <dl>
        <div>
          <dt>基础效果</dt>
          <dd>
            {base.map((s) => (
              <span key={s}>{highlight(s)}</span>
            ))}
          </dd>
        </div>
        <div>
          <dt>神识消耗</dt>
          <dd>{form.spiritCost ? <b>{form.spiritCost} 点</b> : '不消耗'}</dd>
        </div>
        <div>
          <dt>冷却回合</dt>
          <dd>
            {cooldown ? (
              <>
                <b>{cooldown} 回合</b>
                {form.effect?.icd ? '（触发后）' : ''}
              </>
            ) : (
              '无冷却'
            )}
          </dd>
        </div>
      </dl>
      <h4>
        功法效果
        <small>
          {skill.category === 'attack'
            ? '主动施放'
            : skill.category === 'defense'
              ? '被动护持'
              : '主修生效'}
        </small>
      </h4>
      <ol>
        {effects.map(({ name, text }) => (
          <li key={name}>
            <strong>{name}</strong>
            {highlight(text)}
          </li>
        ))}
      </ol>
    </section>
  );
}

export function BookEffects({ skill, player }: { skill: GongfaDefinition; player: PlayerState }) {
  const [open, setOpen] = useState(false);
  const current = getLearnedGongfa(player, skill.id) ?? getGongfaLevel(skill.id, skill.manualTier, 1);
  if (!current) return null;
  return (
    <>
      <GameButton skin="link" fit type="button" onClick={() => setOpen(true)}>
        查看功法效果
      </GameButton>
      <ScrollModal
        open={open}
        title={skill.name + ' · 第 ' + current.row.level + ' 层'}
        onClose={() => setOpen(false)}
      >
        <GongfaEffects current={current} />
      </ScrollModal>
    </>
  );
}
