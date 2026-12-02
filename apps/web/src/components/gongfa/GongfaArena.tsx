import { BattleLogText } from '../game/BattleLogText';
import { formatAttribute, exactAttribute } from '../game/AttributeNumber';
import { AttributeNumber } from '../game/AttributeNumber';
import { useEffect, useRef, useState } from 'react';
import {
  createDummyCombatUnit,
  createPlayerCombatUnit,
  getGongfa,
  gongfaEffectName,
  runBattle,
  SKILL_CONFIG,
  type BattleResult,
  type PlayerState,
  type UnitSnapshot,
} from '@xianxia/shared';
import { BattleReportModal, JadeProgressBar, SealButton } from '../game';
import { LoadoutSlots } from './LoadoutSlots';
import { activeArenaSlot } from './arenaHighlight';

export function ArenaStatus({
  name,
  unit,
  hit,
}: {
  name: string;
  unit: UnitSnapshot;
  hit: number;
}) {
  return (
    <div className="arena-status">
      <div className="arena-status-heading">
        <strong>{name}</strong>
        {unit.shield > 0 && (
          <span>
            护盾 <AttributeNumber value={unit.shield} />
          </span>
        )}
      </div>
      <JadeProgressBar
        label="气血"
        ratio={unit.health / unit.maxHealth}
        valueText={`${formatAttribute(unit.health)} / ${formatAttribute(unit.maxHealth)}`}
        valueTitle={`${exactAttribute(unit.health)} / ${exactAttribute(unit.maxHealth)}`}
      />
      <JadeProgressBar
        label="神识"
        ratio={unit.maxSpirit ? unit.spirit / unit.maxSpirit : 0}
        valueText={`${formatAttribute(unit.spirit)} / ${formatAttribute(unit.maxSpirit)}`}
        valueTitle={`${exactAttribute(unit.spirit)} / ${exactAttribute(unit.maxSpirit)}`}
        className="arena-spirit"
      />
      {hit > 0 && (
        <span className="arena-hit" aria-label={`受创 ${formatAttribute(hit)}`}>
          <AttributeNumber value={hit} prefix="−" />
        </span>
      )}
      {unit.gongfa && <p className="gongfa-note">已历自身行动 {unit.gongfa.opportunity} 次</p>}
      {!!unit.gongfa?.statuses.length && <p className="gongfa-note arena-status-overlays">
        {unit.gongfa.statuses.map((status) =>
          <span key={status.sourceSkillId} title={getGongfa(status.sourceSkillId)?.name}>
            {gongfaEffectName(status.kind)} · 余{status.remaining}次{status.charges === undefined ? '' : ` / ${status.charges}次生效`}
          </span>)}
      </p>}
    </div>
  );
}

export function GongfaArena({
  player,
  onLoadout,
}: {
  player: PlayerState;
  onLoadout: () => void;
}) {
  const [targetId, setTargetId] = useState(SKILL_CONFIG.dummies[0].id);
  const dummy = SKILL_CONFIG.dummies.find((item) => item.id === targetId)!;
  const [run, setRun] = useState<{ battle: BattleResult; player: PlayerState } | null>(
    null,
  );
  const [index, setIndex] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [report, setReport] = useState<BattleResult | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearTimer = () => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  };
  const battle = run?.battle;
  const last = battle ? battle.logs.length - 1 : 0;
  const playing = !!battle && index < last;
  const visiblePlayer = run?.player ?? player;
  const currentUnit = createPlayerCombatUnit(visiblePlayer);
  const opponent = createDummyCombatUnit(dummy);
  const event = battle?.logs[index];
  const previous = battle?.logs[index - 1];
  const fallbackSnapshot = (unit: typeof currentUnit): UnitSnapshot => ({
    id: unit.id,
    name: unit.name,
    health: unit.health,
    spirit: unit.spirit,
    maxHealth: unit.stats.health,
    maxSpirit: unit.stats.spirit,
    shield: unit.shield,
    buffs: unit.buffs,
  });
  const left = event?.player ?? fallbackSnapshot(currentUnit);
  const right = event?.enemy ?? fallbackSnapshot(opponent);
  const highlighted = playing ? activeArenaSlot(battle.logs, index, currentUnit.id) : null;
  const start = () => {
    clearTimer();
    const battle = runBattle(
      createPlayerCombatUnit(player),
      createDummyCombatUnit(dummy),
      SKILL_CONFIG.battle.trainingSeed,
      [],
      { recordCastDetails: true },
    );
    setRun({ battle, player });
    setIndex(0);
  };

  useEffect(() => {
    if (!playing) return;
    timer.current = setTimeout(() => setIndex((previous) => previous + 1), 480 / speed);
    return clearTimer;
  }, [battle, index, playing, speed]);

  const origin = visiblePlayer.skills.originSkillId;
  return (
    <div className="arena-layout">
      <aside className="gongfa-surface arena-targets" aria-labelledby="arena-target-title">
        <h2 id="arena-target-title">选择木人</h2>
        <fieldset className="arena-target-list">
          <legend className="sr-only">演武目标</legend>
          {SKILL_CONFIG.dummies.map((item) => (
            <label key={item.id}>
              <input
                type="radio"
                name="arena-target"
                checked={item.id === targetId}
                onChange={() => {
                  clearTimer();
                  setRun(null);
                  setIndex(0);
                  setTargetId(item.id);
                }}
              />
              <span>
                <strong>{item.name}</strong>
                <small>
                  <span>
                    气血 <AttributeNumber value={item.stats.health} />
                  </span>
                  <span>
                    攻击 <AttributeNumber value={item.stats.attack} />
                  </span>
                  <span>
                    神识 <AttributeNumber value={item.stats.spirit} />
                  </span>
                </small>
              </span>
            </label>
          ))}
        </fieldset>
        <p className="gongfa-note">每场重置生命与神识，不消耗资源、不获得奖励。</p>
      </aside>
      <section className="arena-field" aria-label="青云演武场">
        <div className="arena-stage">
          <img
            src="/assets/ui/arena_stage_bg.webp"
            alt="修士与木人相对而立的水墨演武场"
            width="1280"
            height="560"
          />
          <div className="arena-statuses">
            <ArenaStatus
              name={left.name}
              unit={left}
              hit={
                playing && previous ? Math.max(0, previous.player.health - left.health) : 0
              }
            />
            <ArenaStatus
              name={right.name}
              unit={right}
              hit={
                playing && previous ? Math.max(0, previous.enemy.health - right.health) : 0
              }
            />
          </div>
        </div>
        <div className="gongfa-surface arena-controls">
          <div className="gongfa-line">
            <h2>当前配招</h2>
            <span>主修 {origin ? getGongfa(origin)?.name : '未设主修'}</span>
          </div>
          <LoadoutSlots player={visiblePlayer} highlighted={highlighted} status={left.gongfa} />
          {!visiblePlayer.skills.activeSkillIds.length && (
            <p className="gongfa-note">尚未装配出战招式，将以普攻演武。</p>
          )}
          {playing && (
            <p className="arena-event" aria-live="off">
              第 {event?.round} 回合 · <BattleLogText text={event?.text ?? ''} />
            </p>
          )}
          <div className="gongfa-actions arena-buttons">
            <SealButton onClick={start} disabled={playing}>
              {playing ? '演武进行中' : battle ? '再演一次' : '开始演武'}
            </SealButton>
            {playing && (
              <>
                {[1, 2].map((value) => (
                  <SealButton
                    key={value}
                    variant={speed === value ? 'jade' : 'ink'}
                    aria-pressed={speed === value}
                    onClick={() => setSpeed(value)}
                  >
                    {value}x
                  </SealButton>
                ))}
                <SealButton
                  variant="ink"
                  onClick={() => {
                    clearTimer();
                    setIndex(last);
                  }}
                >
                  瞬间跳过
                </SealButton>
              </>
            )}
            {battle && <SealButton variant="ink" onClick={() => {
              clearTimer();
              setIndex(last);
              setReport(battle);
            }}>演武战报回放</SealButton>}
            <SealButton variant="ink" onClick={onLoadout}>
              回到配招
            </SealButton>
          </div>
        </div>
        {battle && !playing && <ArenaDiagnosis battle={battle} left={left} right={right} />}
        {report && <BattleReportModal report={report} title="演武战报" onClose={() => setReport(null)} />}
      </section>
    </div>
  );
}

export function ArenaDiagnosis({
  battle,
  left,
  right,
}: {
  battle: BattleResult;
  left: UnitSnapshot;
  right: UnitSnapshot;
}) {
  const winner = battle.winner;
  const playerCasts = battle.logs.filter((log) => log.actor === left.id && log.cast);
  return (
    <section
      className="gongfa-surface arena-diagnosis"
      aria-labelledby="arena-result-title"
    >
      <h2 id="arena-result-title">实战诊断</h2>
      <dl className="gongfa-effects">
        <div>
          <dt>结果</dt>
          <dd>{winner === left.id ? '胜利' : winner === right.id ? '落败' : '平局'}</dd>
        </div>
        <div>
          <dt>总回合</dt>
          <dd>{battle.totalRounds}</dd>
        </div>
        <div>
          <dt>剩余气血</dt>
          <dd>
            <AttributeNumber value={left.health} /> / <AttributeNumber value={left.maxHealth} />
          </dd>
        </div>
        <div>
          <dt>总神识消耗</dt>
          <dd>
            <AttributeNumber
              value={playerCasts.reduce(
                (sum, log) => sum + (log.cast?.spiritSpent ?? 0),
                0,
              )}
            />
          </dd>
        </div>
        <div>
          <dt>无可用功法转为普攻</dt>
          <dd>{playerCasts.filter((log) => log.cast?.fallback).length} 次</dd>
        </div>
      </dl>
      <details>
        <summary>详细演武记录</summary>
        <ol className="arena-history">
          {battle.logs.map((log, i) => (
            <li key={i}>
              第 {log.round} 回合 · <BattleLogText text={log.text} />
            </li>
          ))}
        </ol>
      </details>
    </section>
  );
}
