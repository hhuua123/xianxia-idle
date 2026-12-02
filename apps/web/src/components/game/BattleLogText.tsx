import { AttributeNumber } from './AttributeNumber';
import type { BattleLog } from '@xianxia/shared';

// Only current engine quantity phrases are formatted. Names, rounds and buff durations stay literal.
const amounts =
  /(?:回神 \+|神识 \+|护盾吸收 |护盾增加 |护盾 |受创 |生命恢复 |恢复生命 |恢复神识 )(\d+(?:\.\d+)?)(?=，|。|$)/g;

export function BattleLogText({ text, mitigation }: { text: string; mitigation?: BattleLog['mitigation'] }) {
  text = text.replace(/凝神，神识 \+0(?:\.0+)?(?=，|。|$)/g, '凝神，神识未回复');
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
