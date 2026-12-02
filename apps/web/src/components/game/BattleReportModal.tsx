import { BattleLogText } from './BattleLogText';
import { AttributeNumber } from './AttributeNumber';
import { formatAttribute, exactAttribute } from './AttributeNumber';
import { useEffect, useRef, useState } from 'react';
import { SKILL_CONFIG, type BattleResult, type UnitSnapshot } from '@xianxia/shared';
import { ScrollModal } from './ScrollModal';
import { JadeProgressBar } from './JadeProgressBar';
import { SealBadge } from './SealBadge';
import { SealButton } from './SealButton';
import { GongfaStatusList } from './GongfaStatusList';
function UnitHud({ unit }: { unit: UnitSnapshot }) {
  return (
    <section className="battle-unit" aria-label={unit.name}>
      <h3>{unit.name}</h3>
      <JadeProgressBar
        label={`${unit.name}生命`}
        ratio={unit.health / unit.maxHealth}
        valueText={`${formatAttribute(unit.health)} / ${formatAttribute(unit.maxHealth)}`}
        valueTitle={`${exactAttribute(unit.health)} / ${exactAttribute(unit.maxHealth)}`}
        variant="cinnabar"
      />
      <JadeProgressBar
        label={`${unit.name}神识`}
        ratio={unit.maxSpirit ? unit.spirit / unit.maxSpirit : 0}
        valueText={`${formatAttribute(unit.spirit)} / ${formatAttribute(unit.maxSpirit)}`}
        valueTitle={`${exactAttribute(unit.spirit)} / ${exactAttribute(unit.maxSpirit)}`}
        className="spirit-progress"
      />
      <div className="battle-buffs">
        {unit.shield > 0 && (
          <SealBadge variant="gold">
            护盾 <AttributeNumber value={unit.shield} />
          </SealBadge>
        )}
        {unit.buffs
          .filter((b) => b.id !== 'shield')
          .map((b) => (
            <SealBadge
              key={b.id}
              variant={b.id === 'stun' || b.id === 'armorBreak' ? 'cinnabar' : 'jade'}
            >
              {SKILL_CONFIG.buffNames[b.id]} · {b.remainingTurns}
            </SealBadge>
          ))}
      </div>
      <GongfaStatusList unit={unit} />
    </section>
  );
}
function BattlePlayback({
  report,
  settlementNote,
}: {
  report: BattleResult;
  settlementNote?: string;
}) {
  const [visible, setVisible] = useState(() =>
      window.matchMedia('(prefers-reduced-motion: reduce)').matches ? report.logs.length : 1,
    ),
    [speed, setSpeed] = useState(1),
    [paused, setPaused] = useState(false);
  const ref = useRef<HTMLDivElement>(null),
    done = visible >= report.logs.length;
  useEffect(() => {
    if (done || paused) return;
    const timer = window.setTimeout(
      () => setVisible((n) => Math.min(report.logs.length, n + 1)),
      SKILL_CONFIG.battle.replayIntervalMs / speed,
    );
    return () => window.clearTimeout(timer);
  }, [visible, speed, paused, done, report]);
  useEffect(() => {
    if (ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [visible]);
  const current = report.logs[Math.max(0, visible - 1)];
  if (!current) return <p>本次演武暂无战报。</p>;
  return (
    <div className="battle-report">
      <div className="battle-huds">
        <UnitHud unit={current.player} />
        <UnitHud unit={current.enemy} />
      </div>
      <div className="battle-round">
        <SealBadge variant="gold">第 {current.round} 回合</SealBadge>
        <span>上限 {SKILL_CONFIG.battle.maxRounds} 回合</span>
      </div>
      <div
        ref={ref}
        className="battle-logs"
        aria-label="逐回合战报"
        role="log"
        aria-live="polite"
      >
        {report.logs.slice(0, visible).map((log, i) => (
          <p key={i} className={`battle-log log-${log.kind}`}>
            <span className="battle-log-round">
              {log.round.toString().padStart(2, '0')}
            </span>
            <span>
              <strong>{log.skillName}</strong> · <BattleLogText text={log.text} />
            </span>
          </p>
        ))}
      </div>
      <div className="battle-controls">
        {SKILL_CONFIG.battle.speeds.map((value) => (
          <SealButton
            key={value}
            variant={speed === value ? 'jade' : 'ink'}
            aria-pressed={speed === value}
            onClick={() => setSpeed(value)}
          >
            {value}x
          </SealButton>
        ))}
        <SealButton variant="ink" disabled={done} onClick={() => setPaused((p) => !p)}>
          {paused ? '继续回放' : '暂停回放'}
        </SealButton>
        <SealButton
          variant="gold"
          disabled={done}
          onClick={() => setVisible(report.logs.length)}
        >
          跳过直达结算
        </SealButton>
      </div>
      {done && (
        <div className="battle-settlement" role="status">
          <h3>
            {report.winner === current.player.id
              ? '胜出 · 收势'
              : report.winner === current.enemy.id
                ? '惜败 · 再整招式'
                : '平局 · 收势'}
          </h3>
          <p>
            共 {report.totalRounds} 回合{settlementNote ? ` · ${settlementNote}` : ''}
          </p>
        </div>
      )}
    </div>
  );
}
/** 无战斗结算副作用，只消费引擎不可变战报；关闭卸载时清理唯一回放定时器。 */
export function BattleReportModal({
  report,
  onClose,
  title = '战斗纪要',
  settlementNote,
}: {
  report: BattleResult | null;
  onClose: () => void;
  title?: string;
  settlementNote?: string;
}) {
  return (
    <ScrollModal open={report !== null} title={title} onClose={onClose}>
      {report && <BattlePlayback report={report} settlementNote={settlementNote} />}
    </ScrollModal>
  );
}
