import { AttributeNumber } from './AttributeNumber';
import { SKILL_CONFIG, type BattleLog } from '@xianxia/shared';

export const isBasicAttackLog = (log: {kind?: BattleLog['kind']; skillName?: string}) =>
  log.kind === 'cast' && (log.skillName === SKILL_CONFIG.basicAttack.name || log.skillName === '灵兽普攻');

/** Presentation only: keep combat results and effect durations, omit scheduling diagnostics. */
export function conciseBattleText(text: string, kind?: BattleLog['kind']) {
  if (kind === 'cast') text = text.replace(/^跳过[^。]*。/, '').replace(/^(?:神识不足，)?回退普攻。/, '');
  return text.replace('净化未成功，进入内置冷却。', '净化未生效。')
    .replace('分量减伤', '伤害减免').replace('额外暴伤削减', '暴击伤害减免')
    .replace('灵契印触发，本次伤害', '灵契印：伤害')
    .replace('蓄势的灵光清晰可见，下一次行动释放', '正在蓄势，下次行动释放')
    .replace(/凝神，神识 \+0(?:\.0+)?(?=，|。|$)/g, '神识未回复');
}

// Only current engine quantity phrases are formatted. Names, rounds and buff durations stay literal.
const amounts =
  /(?:回神 \+|神识 \+|护盾吸收 |护盾增加 |护盾 |受创 |生命恢复 |恢复生命 |恢复神识 )(\d+(?:\.\d+)?)(?=，|。|$)/g;

export function BattleLogText({ text, mitigation, kind, skillName }: { text: string; mitigation?: BattleLog['mitigation']; kind?: BattleLog['kind']; skillName?: string }) {
  if (isBasicAttackLog({kind,skillName})) return <>发动普通攻击</>;
  text = conciseBattleText(text, kind);
  let cursor = 0;
  const parts = Array.from(text.matchAll(amounts), ({ 0: match, 1: amount, index }) => {
    // The match includes its label, so only swap out the trailing number.
    const at = index + match.length - amount.length;
    const label = text.slice(cursor, at);
    cursor = at + amount.length;
    return (
      <span key={index}>
        {label}
        <AttributeNumber value={Number(amount)} />
      </span>
    );
  });
  return (
    <>
      {mitigation && <>{mitigation.sources.map(({ name }) => name).join('、')} · </>}
      {parts}
      {text.slice(cursor)}
    </>
  );
}
