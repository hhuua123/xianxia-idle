import { GameChoice } from '../game/GameFields';
import { GameButton } from '../game/GameButton';
import { PhonePanel } from '../phone/PhonePanel';
import { BattleLogText } from '../game/BattleLogText';
import { GongfaStatusList } from '../game/GongfaStatusList';
import { formatAttribute, exactAttribute } from '../game/AttributeNumber';
import { AttributeNumber } from '../game/AttributeNumber';
import { useCallback, useMemo, useState } from 'react';
import { usePlayerName } from '../../hooks/usePlayerName';
import {
  createDummyCombatUnit,
  createPlayerCombatUnit,
  canEquipGongfa,
  getGongfa,
  getSkillCapacity,
  runBattle,
  SKILL_CONFIG,
  type BattleResult,
  type PlayerState,
  type UnitSnapshot,
} from '@xianxia/shared';
import { BattleReportModal, JadeProgressBar, SealButton } from '../game';
import { XingluoBattle } from '../battle/XingluoBattle';
import { resolveBattleScene } from '../../lib/battleScenes';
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
      {unit.gongfa && <p className="gongfa-note">{unit.gongfa.phase === 'acting'
        ? `自身第 ${unit.gongfa.opportunity} 次行动`
        : `已历自身行动 ${unit.gongfa.opportunity} 次`}</p>}
      <GongfaStatusList unit={unit} />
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
  const [finished, setFinished] = useState(false);
  const [report, setReport] = useState<BattleResult | null>(null);
  const scene = useMemo(() => resolveBattleScene({ id: 'arena', kind: 'arena' }), []);
  const onProgress = useCallback((i: number) => setIndex(i), []);
  const onDone = useCallback(() => setFinished(true), []);
  const battle = run?.battle;
  const last = battle ? battle.logs.length - 1 : 0;
  const playing = !!battle && !finished;
  const visiblePlayer = run?.player ?? player;
  const playerName = usePlayerName();
  // 演武只在本地推演、不参与权威结算，战报与面板用角色道号代替引擎默认的「无名散修」。
  const namedUnit = (state: PlayerState) => ({ ...createPlayerCombatUnit(state), name: playerName });
  const currentUnit = namedUnit(visiblePlayer);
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
    const battle = runBattle(
      namedUnit(player),
      createDummyCombatUnit(dummy),
      SKILL_CONFIG.battle.trainingSeed,
      [],
      { recordCastDetails: true },
    );
    setRun({ battle, player });
    setIndex(0);
    setFinished(false);
  };

  const origin = visiblePlayer.skills.originSkillId;
  return (
    <div className="arena-layout">
      <PhonePanel title="演武目标" trigger={'选择木人 · '+SKILL_CONFIG.dummies.find(d=>d.id===targetId)?.name}>
      <aside className="gongfa-surface arena-targets"  aria-labelledby="arena-target-title">
        <h2 id="arena-target-title">选择木人</h2>
        <fieldset className="arena-target-list">
          <legend className="sr-only">演武目标</legend>
          {SKILL_CONFIG.dummies.map((item) => (
            <label key={item.id}>
              <GameChoice
                type="radio"
                name="arena-target"
                checked={item.id === targetId}
                onChange={() => {
                  setRun(null);
                  setFinished(false);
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
      </aside></PhonePanel>
      <section className="arena-field" aria-label="青云演武场">
        {battle ? (
          <XingluoBattle report={battle} scene={scene}
            onProgress={onProgress} onDone={onDone} showFullLog={false} ended={finished} />
        ) : <div className="arena-stage">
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
        </div>}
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
              第 {event?.round} 回合 · <BattleLogText text={event?.text ?? ''} mitigation={event?.mitigation} kind={event?.kind} skillName={event?.skillName} />
            </p>
          )}
          <div className="gongfa-actions arena-buttons">
            <SealButton onClick={start} disabled={playing}>
              {playing ? '演武进行中' : battle ? '再演一次' : '开始演武'}
            </SealButton>
            {battle && <SealButton variant="ink" onClick={() => {
              setIndex(last);
              setFinished(true);
              setReport(battle);
            }}>演武战报回放</SealButton>}
            <SealButton variant="ink" onClick={onLoadout}>
              回到配招
            </SealButton>
          </div>
        </div>
        {battle && !playing && <PhonePanel title="实战诊断" trigger="实战诊断"><ArenaDiagnosis battle={battle} left={left} right={right} player={visiblePlayer} onLoadout={onLoadout} /></PhonePanel>}
        {report && <BattleReportModal report={report} title="演武战报" scene={{ id: 'arena', kind: 'arena' }} onClose={() => setReport(null)} />}
      </section>
    </div>
  );
}

export function ArenaDiagnosis({
  battle,
  left,
  right,
  player,
  onLoadout,
}: {
  battle: BattleResult;
  left: UnitSnapshot;
  right: UnitSnapshot;
  player?: PlayerState;
  onLoadout?: () => void;
}) {
  const winner = battle.winner;
  const playerCasts = battle.logs.filter((log) => log.actor === left.id && log.cast);
  const fallback = playerCasts.filter((log) => log.cast?.fallback).length;
  const attackSlots = player?.skills.activeSkillIds ?? [];
  const empty = player ? getSkillCapacity(player).attack - attackSlots.length : 0;
  const tiers = ['white', 'green', 'blue', 'purple'] as const;
  const tierIndex = (id: string) => tiers.indexOf(player?.skills.learned[id]?.manualTier ?? 'white');
  const lowestTier = Math.min(...attackSlots.map(tierIndex), tiers.length);
  const stronger = player && Object.keys(player.skills.learned).find((id) =>
    !attackSlots.includes(id) && tierIndex(id) > lowestTier && canEquipGongfa(player, id, 'attack'));
  const advice = [
    winner === right.id && '别气馁，试着升级灵根和功法，突破境界后再来切磋。',
    empty > 0 && `还有 ${empty} 个出战槽可装配功法`,
    stronger && `试试已习的更高阶功法「${getGongfa(stronger)?.name}」`,
    playerCasts.length > 0 && fallback / playerCasts.length >= 0.3 && '至少三成出招转为普攻，可调整出战顺序或尝试冷却较短、耗神较少的功法',
  ].filter(Boolean);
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
          <dd>{fallback} 次</dd>
        </div>
      </dl>
      {onLoadout && advice.length > 0 && <section className="arena-advice" aria-label="配招建议">
        <h3>配招建议</h3>
        <ul>{advice.map((item) => <li key={String(item)}>
          <GameButton skin="link" fit type="button" className="gongfa-link" onClick={onLoadout}>{item}</GameButton>
        </li>)}</ul>
      </section>}
      <details>
        <summary>详细演武记录</summary>
        <ol className="arena-history">
          {battle.logs.map((log, i) => (
            <li key={i}>
              第 {log.round} 回合 · <BattleLogText text={log.text} mitigation={log.mitigation} kind={log.kind} skillName={log.skillName} />
            </li>
          ))}
        </ol>
      </details>
    </section>
  );
}
