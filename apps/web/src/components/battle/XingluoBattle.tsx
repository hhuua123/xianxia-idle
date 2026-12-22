import { useMusicScene } from '../../music/backgroundMusic';
import { GameButton } from '../game/GameButton';
import { PhonePanel } from '../phone/PhonePanel';
import { usePhone } from '../phone/PhonePages';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { usePlayerProfile } from '../../hooks/usePlayerName';
import { playerAvatarPath, SKILL_CONFIG, getMonster, getMonsterAbility, type BattleResult, type BattleSide } from '@xianxia/shared';
import { exactAttribute, formatAttribute } from '../game/AttributeNumber';
import { BattleLogText } from '../game/BattleLogText';
import type { BattleSceneView } from '../../lib/battleScenes';
import { BattleClock, BEAT_PHASES } from './battleClock';
import { BATTLE_RATES, setBattleRate, useBattleMotion, useBattleRate } from './battlePrefs';
import { buildSchedule, playbackAt, type PlaybackState } from './battleSchedule';
import {
  buildTimeline, openingQueue, pendingActors,
  type BattleBeat, type BattleTimeline, type BattleUnitView, type UnitVitals,
} from './battleTimeline';
import { formationFor, STAR_DOTS } from './formations';
import './xingluo.css';

export interface XingluoBattleProps {
  report: BattleResult;
  scene: BattleSceneView;
  /** 当前展示到的战报下标变化时回调（演武配招高亮等）。 */
  onProgress?: (logIndex: number) => void;
  onDone?: () => void;
  /** 仅自动连战使用。隐藏时按当前倍速继续计时，手动暂停和详情仍生效。 */
  continueInBackground?: boolean;
  /** 展示战报全文折叠区。 */
  showFullLog?: boolean;
  /** 宽屏弹窗将完整战报固定在战场右侧。 */
  dockLog?: boolean;
  logFooter?: ReactNode;
  /** 外部要求直接收势（例如已在弹窗中重看同一战报），避免两处同时演出。 */
  ended?: boolean;
}

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
const cubic = (t: number) => 1 - Math.pow(1 - t, 3);
const sameState = (a: PlaybackState, b: PlaybackState) =>
  a.beatIndex === b.beatIndex && a.phase === b.phase && a.applied === b.applied && a.settled === b.settled && a.done === b.done;

type Meter = { percent: number; label: string; state: 'available' | 'empty' | 'na' | 'unknown' };
function meter(value: number | null | undefined, max: number | null | undefined, spirit: boolean): Meter {
  if (spirit && value === null) return { percent: 0, label: '无独立神识池', state: 'na' };
  if (typeof value !== 'number' || typeof max !== 'number' || !Number.isFinite(value) || !Number.isFinite(max) || max <= 0)
    return { percent: 0, label: '未记录', state: 'unknown' };
  const v = clamp(value, 0, max);
  return { percent: (100 * v) / max, label: `${formatAttribute(v)} / ${formatAttribute(max)}`, state: v > 0 ? 'available' : 'empty' };
}
const exactLabel = (value: number | null | undefined, max: number | null | undefined, spirit: boolean) =>
  spirit && value === null ? '无独立神识池（灵兽不耗神识）'
    : typeof value === 'number' && typeof max === 'number' && max > 0 ? `${exactAttribute(value)} / ${exactAttribute(max)}` : '未记录';

function Gauge({ m, kind }: { m: Meter; kind: 'health' | 'spirit' }) {
  const absent = m.state === 'na' || m.state === 'unknown';
  return (
    <span className={`xl-meter xl-${kind}`} data-state={m.state}>
      <i style={{ width: `${m.percent}%` }} />
      {absent && <b className="xl-unset">—</b>}
    </span>
  );
}

function Face({ unit, size }: { unit: BattleUnitView; size?: 'q' }) {
  const src = size === 'q' ? unit.thumb ?? unit.portrait : unit.portrait;
  return src
    ? <img src={src} alt="" draggable={false} decoding="async" />
    : <span className={`xl-glyph${size ? ' xl-glyph-q' : ''}`} aria-hidden="true">{Array.from(unit.name)[0]}</span>;
}

const kindName: Record<BattleUnitView['kind'], string> = { cultivator: '修士', pet: '灵兽', monster: '妖物', puppet: '傀儡' };

function beatSummary(t: BattleTimeline, beat: BattleBeat | undefined) {
  if (!beat) return '双方就位';
  const actor = t.byId[beat.actorId]?.name ?? '';
  const target = beat.targetId ? t.byId[beat.targetId]?.name : undefined;
  const o = beat.outcome;
  const result = o.kind === 'damage' ? ` −${formatAttribute(o.amount)}${o.critical ? '（暴击）' : ''}${o.absorbed ? `，护盾吸收 ${formatAttribute(o.absorbed)}` : ''}`
    : o.kind === 'miss' ? ' 闪避' : o.kind === 'heal' ? ` +${formatAttribute(o.amount)} 气血` : o.kind === 'shield' ? ` 护盾 ${formatAttribute(o.amount)}` : '';
  if (beat.kind === 'stun') return `${actor} · 受缚停滞`;
  return `${actor} · ${beat.skillName}${target && beat.strikes ? ` → ${target}` : ''}${result}`;
}

export function XingluoBattle({ report, scene, onProgress, onDone, continueInBackground = false, showFullLog = true, dockLog = false, logFooter, ended = false }: XingluoBattleProps) {
  const phone = usePhone();
  useMusicScene(!ended && 'battle');
  const [wideLog, setWideLog] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);
  const followLogRef = useRef(true);
  useEffect(() => {
    const query = window.matchMedia('(min-width: 1024px)');
    const update = () => setWideLog(dockLog && query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, [dockLog]);
  const profile = usePlayerProfile();
  const timeline = useMemo(() => {
    const result = buildTimeline(report, profile?.displayName);
    const self = result.byId.player;
    if (self && profile) {
      const avatar = playerAvatarPath(profile.avatarId);
      Object.assign(self, { portrait: avatar, thumb: avatar });
    }
    return result;
  }, [report, profile]);
  const rate = useBattleRate();
  const { reduced } = useBattleMotion();
  const schedule = useMemo(() => buildSchedule(timeline, reduced), [timeline, reduced]);
  const clockRef = useRef<BattleClock | null>(null);
  if (!clockRef.current) clockRef.current = new BattleClock(rate);
  const clock = clockRef.current;
  const [state, setState] = useState<PlaybackState>(() => playbackAt(timeline, schedule, 0));
  const [paused, setPaused] = useState(false);
  const [detail, setDetail] = useState<string | 'order' | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const geoRef = useRef<Geometry | null>(null);
  const scheduleRef = useRef(schedule);
  const doneRef = useRef(false);

  // 新战报：重置时钟。
  useEffect(() => {
    clock.seek(0);
    doneRef.current = false;
    setState(playbackAt(timeline, scheduleRef.current, 0));
  }, [timeline, clock]);
  useEffect(() => { clock.setRate(rate); }, [rate, clock]);
  useEffect(() => { if (ended) clock.seek(scheduleRef.current.total); }, [ended, clock, timeline]);
  // 切换减少动效时，保持当前动作与进度不跳招。
  useEffect(() => {
    const prev = scheduleRef.current;
    if (prev === schedule) return;
    const s = playbackAt(timeline, prev, clock.now());
    scheduleRef.current = schedule;
    if (s.done) clock.seek(schedule.total);
    else if (s.beatIndex >= 0) clock.seek(schedule.starts[s.beatIndex] + s.progress * schedule.durations[s.beatIndex]);
  }, [schedule, timeline, clock]);
  useEffect(() => {
    const onVisible = () => {
      if (document.hidden && !continueInBackground) clock.pause('hidden');
      else clock.resume('hidden');
    };
    onVisible();
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [clock, continueInBackground]);

  const tickRef = useRef<() => void>(() => {});
  tickRef.current = () => {
    const t = clock.now();
    const s = playbackAt(timeline, scheduleRef.current, t);
    setState((prev) => (sameState(prev, s) ? prev : s));
    drawMotion(layerRef.current, geoRef.current, s, timeline);
  };
  useEffect(() => {
    let raf = 0;
    const loop = () => {
      tickRef.current();
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  // 窗口被遮挡或最小化时可能没有动画帧。只在预计结束时唤醒一次，
  // 与前台共用演出时钟和 doneRef，避免切回时重复续战或提前公布战果。
  useEffect(() => {
    if (!continueInBackground || state.done || paused || detail) return;
    let timer: number | undefined;
    const checkEnd = () => {
      if (clock.paused) return;
      const remaining = (schedule.total - clock.now()) / clock.rate;
      if (remaining > 0) timer = window.setTimeout(checkEnd, Math.ceil(remaining));
      else tickRef.current();
    };
    checkEnd();
    return () => window.clearTimeout(timer);
  }, [clock, continueInBackground, schedule, rate, paused, detail, state.done]);

  useEffect(() => { onProgress?.(state.applied); }, [state.applied, onProgress]);
  useEffect(() => {
    if (state.done && !doneRef.current) {
      doneRef.current = true;
      onDone?.();
    }
  }, [state.done, onDone]);

  const beat = state.beatIndex >= 0 ? timeline.beats[state.beatIndex] : undefined;
  const flying = !!beat && beat.strikes && !reduced && !state.done && state.phase !== 'rest' && state.phase !== 'idle';

  // 新动作开始时测量突进路径（布局变化时重测）。
  useLayoutEffect(() => {
    geoRef.current = flying && beat ? measure(stageRef.current, beat, timeline, state.applied) : null;
    drawMotion(layerRef.current, geoRef.current, state, timeline);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flying, beat?.index]);
  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (geoRef.current && beat) geoRef.current = measure(el, beat, timeline, state.applied);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [beat, timeline, state.applied]);

  useLayoutEffect(() => {
    const el = logRef.current;
    if (wideLog && el && followLogRef.current) el.scrollTop = el.scrollHeight;
  }, [wideLog, state.applied]);

  const frame = timeline.frames[state.applied] ?? {};
  const settledBeat = state.settled >= 0 ? timeline.beats[state.settled] : undefined;
  const summary = beatSummary(timeline, settledBeat);
  const sides: BattleSide[] = ['ally', 'enemy'];
  const bySide = (side: BattleSide) => timeline.units.filter((u) => u.side === side);
  const leaderName = (side: BattleSide) => bySide(side)[0]?.name ?? '';
  const sideLabel = (side: BattleSide) => scene.label(side, leaderName(side), bySide(side).length);
  const queue = state.done ? [] : beat ? [beat.actorId, ...pendingActors(timeline, state.beatIndex)] : openingQueue(timeline);
  const round = beat?.round ?? (state.done ? timeline.totalRounds : 1);
  const impacted = !!beat && state.settled === state.beatIndex && !state.done;
  const vacated = flying && state.phase !== 'windup';

  const togglePause = () => {
    if (clock.isPausedFor('manual')) clock.resume('manual');
    else clock.pause('manual');
    setPaused(clock.isPausedFor('manual'));
  };
  const skip = () => {
    clock.seek(scheduleRef.current.total);
    tickRef.current();
  };
  const openDetail = useCallback((id: string | 'order') => {
    clock.pause('detail');
    setDetail(id);
  }, [clock]);
  const closeDetail = useCallback(() => {
    clock.resume('detail');
    setDetail(null);
  }, [clock]);
  useEffect(() => {
    if (!detail) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); closeDetail(); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [detail, closeDetail]);

  const announce = settledBeat ? beatSummary(timeline, settledBeat) : '';
  const winner = timeline.winnerSide;

  const logBook = showFullLog && (
    <div ref={logRef} className="battle-logs" role="log" aria-label="逐回合战报"
      onScroll={(event) => {
        const el = event.currentTarget;
        followLogRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 32;
      }}>
      {timeline.logs.slice(0, state.applied + 1).map((log, i) => (
        <p key={i} className={`battle-log log-${log.kind}`}>
          <span className="battle-log-round">{log.round.toString().padStart(2, '0')}</span>
          <span>{log.kind !== 'cast' && !log.mitigation && <><strong>{log.kind === 'end' ? '战斗结束' : log.skillName}</strong> · </>}<BattleLogText text={log.text} mitigation={log.mitigation} kind={log.kind} skillName={log.skillName} /></span>
        </p>
      ))}
    </div>
  );
  return (
    <div className={`xl-wrap${wideLog ? ' xl-log-docked' : ''}`}>
      <div data-scene={scene.id} ref={stageRef} className={`xl-stage${flying ? ' xl-fx-on' : ''}`} data-reduced={reduced || undefined}>
        <section className="xl-scene" aria-label={`${scene.name}战斗演出`}>
          <header className="xl-head">
            <div className="xl-headmain">
              <i aria-hidden="true" className="xl-headmark" />
              <h2>{scene.name}</h2>
              <span className="xl-place">{scene.subtitle}</span>
            </div>
            <div className="xl-legend" aria-label="头像下方状态条：上为气血，下为神识">
              <span><i className="xl-hp-key" />气血</span>
              <span><i className="xl-sp-key" />神识</span>
            </div>
            <div className="xl-round">第 {round} 回合</div>
          </header>
          <div className="xl-field">
            <img className="xl-night" alt="" draggable={false} src={scene.background}
              onError={(e) => { if (e.currentTarget.src.indexOf(scene.fallbackBackground) < 0) e.currentTarget.src = scene.fallbackBackground; }} />
            <div className="xl-stars" aria-hidden="true">
              {STAR_DOTS.map((s, i) => (
                <i key={i} className={s.cross ? 'xl-cross' : ''}
                  style={{ left: `${s.x}%`, top: `${s.y}%`, width: s.size, height: s.size, opacity: s.alpha }} />
              ))}
            </div>
            <div className="xl-atlas" aria-hidden="true"><div className="xl-dial" /><div className="xl-rings" /></div>
            {sides.map((side) => {
              const list = bySide(side), enemy = side === 'enemy';
              const f = formationFor(list.length, enemy);
              const alive = list.filter((u) => (frame[u.id]?.health ?? 1) > 0).length;
              return (
                <section key={side} className={`xl-sector${enemy ? ' xl-enemy' : ''}`} data-count={list.length} aria-label={sideLabel(side)}>
                  <div className="xl-sector-label">{sideLabel(side)}<small>{alive} / {list.length}</small></div>
                  {(['desk', 'phone'] as const).map((mode) => f.links.length > 0 && (
                    <svg key={mode} className={`xl-constellation xl-${mode}-constellation`} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" focusable="false">
                      {f.links.map(([a, b]) => <line key={`${a}-${b}`} x1={f[mode][a][0]} y1={f[mode][a][1]} x2={f[mode][b][0]} y2={f[mode][b][1]} />)}
                    </svg>
                  ))}
                  {list.map((u, i) => (
                    <Seal key={u.id} unit={u} vitals={frame[u.id]} enemy={enemy}
                      pos={[...f.desk[i], ...f.phone[i]] as [number, number, number, number]}
                      actor={beat?.actorId === u.id && !state.done}
                      target={impacted && !!beat?.strikes && beat.targetId === u.id}
                      vacated={vacated && beat?.actorId === u.id}
                      struck={flying && state.phase === 'impact' && beat?.targetId === u.id}
                      onOpen={() => openDetail(u.id)} />
                  ))}
                </section>
              );
            })}
            {!state.done && (
              <div className="xl-eyecenter">
                <i aria-hidden="true" className="xl-compass" />
                <span className="xl-eye-label">{beat ? (beat.kind === 'assist' ? '助战' : beat.kind === 'stun' ? '受制' : beat.basic ? '出手' : '施展功法') : '全场先手'}</span>
                <h3 className="xl-skill">{beat ? beat.skillName : '候星待发'}</h3>
                <div className="xl-cast">
                  {beat
                    ? <><b>{timeline.byId[beat.actorId]?.name}</b>{beat.targetId && beat.strikes && <><span className="xl-arrow">→</span>{timeline.byId[beat.targetId]?.name}</>}
                      {impacted && beat.outcome.kind === 'damage' && <strong> −{formatAttribute(beat.outcome.amount)}</strong>}
                      {impacted && beat.outcome.kind === 'miss' && <strong> 闪避</strong>}</>
                    : <><b>{queue[0] ? timeline.byId[queue[0]]?.name : ''}</b> 将先行出手</>}
                </div>
              </div>
            )}
            {state.done && (
              <div className="xl-win" role="status">
                <b>{winner ? `${sideLabel(winner)}获胜` : '平局收势'}</b>
                <span>第 {timeline.totalRounds} 回合 · 战斗结束</span>
              </div>
            )}
          </div>
          <footer className="xl-tail">
            <div className="xl-turnbar">
              <h3 className="xl-turntitle">出手次序<small>本回合</small></h3>
              <div className="xl-nextline">
                {queue.map((id, i) => {
                  const u = timeline.byId[id];
                  if (!u) return null;
                  return (
                    <GameButton skin="custom" key={`${id}-${i}`} type="button" className={`xl-q xl-${u.side}${i === 0 ? ' xl-first' : ''}`}
                      aria-label={`${i === 0 ? '当前出手' : `第 ${i + 1} 位`}：${u.name}`} onClick={() => openDetail(id)}>
                      <span className="xl-qface"><Face unit={u} size="q" /></span>
                      <span>{u.name}</span>
                    </GameButton>
                  );
                })}
              </div>
              <GameButton skin="custom" type="button" className="xl-order" onClick={() => openDetail('order')} aria-label="查看全场出手顺序">全序<span aria-hidden="true"> ›</span></GameButton>
            </div>
          </footer>
        </section>
        <div ref={layerRef} className={`xl-fx${beat && timeline.byId[beat.actorId]?.side === 'enemy' ? ' xl-foe' : ''}`} aria-hidden="true" hidden={!flying}>
          <svg className="xl-trail"><path className="xl-broad" pathLength={100} /><path className="xl-line" pathLength={100} /><path className="xl-thread" pathLength={100} transform="translate(0,-3)" /></svg>
          <div className="xl-wake"><i /><i /><i /></div>
          <div className="xl-avatar">{beat && timeline.byId[beat.actorId] && <Face unit={timeline.byId[beat.actorId]} />}</div>
          <div className="xl-ring" />
          <div className="xl-label"><small>{beat ? `${timeline.byId[beat.actorId]?.name ?? ''} · ${beat.basic ? '出手' : '施展'}` : ''}</small><strong>{beat?.skillName}</strong></div>
          <b className="xl-damage">{beat?.outcome.kind === 'damage' ? `−${formatAttribute(beat.outcome.amount)}` : beat?.outcome.kind === 'miss' ? '闪避' : ''}</b>
        </div>
        {detail && <DetailPanel id={detail} timeline={timeline} state={state} scene={scene} sideLabel={sideLabel} onClose={closeDetail} />}
        <div className="xl-controls">
          <div className="xl-report"><span className="xl-report-label">战报</span><span className="xl-last" title={summary}>{summary}</span></div>
          <div className="xl-actions">
            <div className="xl-rate" role="group" aria-label="战斗倍速">
              <span className="xl-rate-label">倍速</span>
              <div className="xl-rate-choices">
                {BATTLE_RATES.map((value) => (
                  <GameButton skin="custom" key={value} type="button" aria-pressed={rate === value} aria-label={`${value} 倍速`} onClick={() => setBattleRate(value)}>{value}×</GameButton>
                ))}
              </div>
            </div>
            <GameButton skin="custom" type="button" className="xl-ctl" disabled={state.done} aria-label={paused ? '继续回放' : '暂停回放'} onClick={togglePause}>{paused ? '继续' : '暂停'}</GameButton>
            <GameButton skin="custom" type="button" className="xl-ctl" disabled={state.done} aria-label="跳过直达结算" onClick={skip}>跳过</GameButton>
          </div>
        </div>
        <span className="sr-only" aria-live="polite">{announce}</span>
      </div>
      {showFullLog && (
        <div className="xl-log-panel">
        {phone ? (
          <PhonePanel title="逐回合战报" trigger={`战报全文 · 第 ${round} 回合`} className="phone-battle-log">
            {logBook}
          </PhonePanel>
        ) : <details className="xl-fulllog" open={wideLog || undefined}>
          <summary onClick={(event) => { if (wideLog) event.preventDefault(); }}>战报全文（已演至第 {round} 回合）</summary>
          {logBook}
        </details>}
        {logFooter}
        </div>
      )}
    </div>
  );
}

function Seal({ unit, vitals, enemy, pos, actor, target, vacated, struck, onOpen }: {
  unit: BattleUnitView; vitals?: UnitVitals; enemy: boolean; pos: [number, number, number, number];
  actor: boolean; target: boolean; vacated: boolean; struck: boolean; onOpen: () => void;
}) {
  const hp = meter(vitals?.health, vitals?.maxHealth, false);
  const sp = meter(vitals?.spirit, vitals?.maxSpirit, true);
  const down = !!vitals && vitals.health <= 0;
  const mark = down ? '退场' : actor ? '出手' : target ? '受击' : '';
  const label = `${unit.name}，${enemy ? '敌方' : '我方'}${unit.kind === 'pet' ? '灵兽' : ''}，气血 ${hp.label}，神识 ${sp.label}${down ? '，已退场' : ''}`;
  return (
    <div className={`xl-pos${actor ? ' xl-now' : ''}${target ? ' xl-hit' : ''}${down ? ' xl-down' : ''}${struck ? ' xl-struck' : ''}`}
      style={{ ['--x' as string]: pos[0], ['--y' as string]: pos[1], ['--mx' as string]: pos[2], ['--my' as string]: pos[3] }}>
      <GameButton skin="custom" type="button" className="xl-seal" data-unit={unit.id} aria-label={label} title={label} onClick={onOpen}>
        <span className={`xl-portrait${vacated ? ' xl-vacated' : ''}`}><Face unit={unit} />{mark && <span className="xl-unitmark">{mark}</span>}</span>
        <span className="xl-unitname">{unit.name}</span>
        <span className="xl-vitals" aria-hidden="true"><Gauge m={hp} kind="health" /><Gauge m={sp} kind="spirit" /></span>
      </GameButton>
    </div>
  );
}

function DetailPanel({ id, timeline, state, scene, sideLabel, onClose }: {
  id: string; timeline: BattleTimeline; state: PlaybackState; scene: BattleSceneView;
  sideLabel: (side: BattleSide) => string; onClose: () => void;
}) {
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => { close.current?.focus(); }, []);
  const frame = timeline.frames[state.applied] ?? {};
  const beat = state.beatIndex >= 0 ? timeline.beats[state.beatIndex] : undefined;
  const round = beat?.round ?? (state.done ? timeline.totalRounds : 1);
  let body;
  if (id === 'order') {
    const order = timeline.rounds[round - 1] ?? [];
    const pending = new Set(beat ? pendingActors(timeline, state.beatIndex) : openingQueue(timeline));
    body = (
      <>
        <p className="xl-order-note">第 {round} 回合 · 存活者按本回合有效速度从高到低出手；同速我方在前。</p>
        <ol className="xl-order-list">
          {order.map((uid, i) => {
            const u = timeline.byId[uid];
            if (!u) return null;
            const s = (frame[uid]?.health ?? 1) <= 0 ? '已退场' : uid === beat?.actorId && !state.done ? '本次出手' : pending.has(uid) ? '待出手' : '已出手';
            return <li key={uid}><span>{i + 1}</span><span className="xl-qface"><Face unit={u} size="q" /></span><span>{u.name}</span><small>{s}</small></li>;
          })}
        </ol>
      </>
    );
  } else {
    const u = timeline.byId[id];
    const v = frame[id];
    const snap = timeline.logs[state.applied]?.units?.find((s) => s.id === id) ??
      [timeline.logs[state.applied]?.player, timeline.logs[state.applied]?.enemy].find((s) => s?.id === id);
    const owner = u?.ownerId ? timeline.byId[u.ownerId]?.name : undefined;
    const signature=u?.monsterId&&u.monsterSkillVersion?getMonster(u.monsterId)?.signature:undefined;
    const statuses=[...(snap?.buffs.filter(b=>b.id!=='shield').map(b=>`${SKILL_CONFIG.buffNames[b.id]} · ${b.remainingTurns}`)??[]),
      ...(snap?.monster?.statuses.map(s=>`${s.label} · ${s.remaining}${s.charges?`（${s.charges}次）`:''}`)??[])];
    body = u && (
      <>
        <div className="xl-bio"><span className="xl-bioface"><Face unit={u} /></span><div><h3>{u.name}</h3><p>{sideLabel(u.side)} · {kindName[u.kind]}{owner ? ` · ${owner}的灵兽` : ''}</p></div></div>
        <dl className="xl-bio-data">
          <dt>气血</dt><dd>{exactLabel(v?.health, v?.maxHealth, false)}{v && v.health <= 0 ? '（已退场）' : ''}</dd>
          <dt>神识</dt><dd>{exactLabel(v?.spirit, v?.maxSpirit, true)}</dd>
          <dt>护盾</dt><dd>{v?.shield ? exactAttribute(v.shield) : '无'}</dd>
          <dt>状态</dt><dd>{statuses.join('、') || '无'}</dd>
          {signature && <><dt>招牌神通</dt><dd>{signature.name}<br/>{signature.effect}{snap?.monster&&<><br/>{u.monsterId&&getMonsterAbility(u.monsterId)?.mode==='passive'?'被动神通 · 每场一次':`下次可用：第${snap.monster.nextSignatureAt}次行动`}</>}</dd></>}
          {u.attached && <><dt>出手</dt><dd>旧战报：附属主人助战，无独立回合</dd></>}
        </dl>
      </>
    );
  }
  return (
    <div className="xl-detail" role="dialog" aria-modal="false" aria-label={id === 'order' ? '全场出手次序' : `${timeline.byId[id]?.name ?? ''}详情`}>
      <div className="xl-detail-top"><span>{id === 'order' ? '全场出手次序' : `${scene.name} · 阵中人物`}</span><GameButton skin="custom" ref={close} type="button" onClick={onClose}>关闭</GameButton></div>
      {body}
    </div>
  );
}

interface Point { x: number; y: number; d: number }
interface Geometry { start: Point; end: Point; bend: { x: number; y: number }; target: Point; radius: number; scale: number; w: number; h: number; sign: number; mobile: boolean }

function measure(stage: HTMLDivElement | null, beat: BattleBeat, timeline: BattleTimeline, applied: number): Geometry | null {
  if (!stage || !beat.targetId) return null;
  const anchor = (id: string) => stage.querySelector<HTMLElement>(`.xl-seal[data-unit="${CSS.escape(id)}"] .xl-portrait`);
  const src = anchor(beat.actorId), dst = anchor(beat.targetId);
  if (!src || !dst) return null;
  const box = stage.getBoundingClientRect();
  const point = (el: HTMLElement): Point => {
    const r = el.getBoundingClientRect();
    return { x: r.x - box.x + r.width / 2, y: r.y - box.y + r.height / 2, d: Math.min(r.width, r.height) };
  };
  const w = box.width, h = box.height, start = point(src), target = point(dst), radius = start.d / 2;
  const mobile = w <= 660, sign = timeline.byId[beat.actorId]?.side === 'enemy' ? -1 : 1;
  const scale = clamp((mobile ? 113 : 165) / Math.max(start.d, 1), 1.32, 1.82);
  const overlap = target.d * 0.43 + radius * scale * 0.74;
  const field = (dst.closest('.xl-sector') as HTMLElement).getBoundingClientRect();
  const minX = Math.max(radius * scale + 5, field.left - box.left + 4), maxX = Math.min(w - radius * scale - 5, field.right - box.left - 4);
  const minY = Math.max(radius * scale + 5, field.top - box.top + 4), maxY = Math.min(h - radius * scale - 5, field.bottom - box.top - 4);
  const openSide = target.x > w * 0.54 ? -1 : 1;
  const offsets = mobile
    ? [[openSide, 0.25 * sign], [-openSide, 0.25 * sign], [0.6 * openSide, 0.83 * sign], [-0.6 * openSide, 0.83 * sign], [0, sign], [openSide, -0.5 * sign]]
    : [[-sign, -0.16], [-0.78 * sign, -0.7], [-0.78 * sign, 0.7], [0, -1], [0, 1], [sign, -0.18]];
  const frame = timeline.frames[applied] ?? {};
  const side = timeline.byId[beat.actorId]?.side;
  const neighbours = timeline.units.filter((u) => u.side !== side && u.id !== beat.targetId && (frame[u.id]?.health ?? 0) > 0)
    .map((u) => anchor(u.id)).filter((el): el is HTMLElement => !!el).map(point);
  const end = offsets.map(([dx, dy], i) => {
    const pos = { x: clamp(target.x + dx * overlap, minX, maxX), y: clamp(target.y + dy * overlap, minY, maxY) };
    const gap = (q: Point) => Math.hypot(q.x - pos.x, q.y - pos.y);
    const score = i * 2 + 5 * Math.max(0, radius * scale + target.d * 0.32 - gap(target)) +
      neighbours.reduce((sum, q) => sum + 1.3 * Math.max(0, radius * scale + q.d * 0.44 - gap(q)), 0);
    return { pos, score };
  }).sort((a, b) => a.score - b.score)[0].pos;
  const bend = { x: (start.x + end.x) / 2 + (mobile ? 41 * sign : 0), y: (start.y + end.y) / 2 + (mobile ? 0 : -46) };
  return { start, end: { ...end, d: start.d }, bend, target, radius, scale, w, h, sign, mobile };
}

/** 每帧更新突进层：只写 transform/opacity，不触发 React 渲染。 */
function drawMotion(layer: HTMLDivElement | null, g: Geometry | null, s: PlaybackState, timeline: BattleTimeline) {
  if (!layer || !g || layer.hidden) return;
  const p = s.progress, P = BEAT_PHASES;
  const forward = clamp((p - P.windup) / (P.landing - P.windup), 0, 1);
  const back = clamp((p - P.hold) / (1 - P.hold), 0, 1);
  const t = p <= P.hold ? cubic(forward) : 1 - back * back * (3 - 2 * back);
  const q = 1 - t;
  const pos = { x: q * q * g.start.x + 2 * q * t * g.bend.x + t * t * g.end.x, y: q * q * g.start.y + 2 * q * t * g.bend.y + t * t * g.end.y };
  const zoom = p < P.windup ? 1 + 0.18 * (p / P.windup) : p <= P.hold ? 1.18 + (g.scale - 1.18) * t : 1 + (g.scale - 1) * t;
  const avatar = layer.querySelector<HTMLElement>('.xl-avatar')!;
  avatar.style.width = avatar.style.height = `${g.start.d}px`;
  avatar.style.transform = `translate(${pos.x - g.radius}px,${pos.y - g.radius}px) scale(${zoom})`;
  const angle = (Math.atan2(q * (g.bend.y - g.start.y) + t * (g.end.y - g.bend.y), q * (g.bend.x - g.start.x) + t * (g.end.x - g.bend.x)) * 180) / Math.PI;
  const wake = layer.querySelector<HTMLElement>('.xl-wake')!;
  wake.style.transform = `translate(${pos.x}px,${pos.y}px) rotate(${angle}deg) scale(${zoom})`;
  wake.style.opacity = p > 0.12 && p < P.landing ? String(Math.sin(Math.PI * forward)) : '0';
  const svg = layer.querySelector<SVGSVGElement>('.xl-trail')!;
  svg.setAttribute('viewBox', `0 0 ${g.w} ${g.h}`);
  const d = `M ${g.start.x} ${g.start.y} Q ${g.bend.x} ${g.bend.y} ${g.end.x} ${g.end.y}`;
  svg.querySelectorAll('path').forEach((path) => {
    if (path.getAttribute('d') !== d) path.setAttribute('d', d);
    path.style.strokeDasharray = `${t * 100} 110`;
  });
  const label = layer.querySelector<HTMLElement>('.xl-label')!;
  label.style.opacity = p > P.label && p < P.labelOff ? String(Math.min(1, (p - P.label) * 15, (P.labelOff - p) * 15)) : '0';
  const tw = label.offsetWidth / 2, th = label.offsetHeight / 2;
  const upper = Math.min(g.end.y - g.radius * g.scale, g.target.y - g.target.d / 2) - th - 9;
  const lower = Math.max(g.end.y + g.radius * g.scale, g.target.y + g.target.d / 2) + th + 9;
  const enemyActor = g.sign < 0;
  const preferred = g.mobile && enemyActor ? [lower, upper] : [upper, lower];
  const top = preferred.find((y) => y >= th + 46 && y <= g.h - th - 70) ?? clamp(preferred[0], th + 46, g.h - th - 70);
  label.style.left = `${clamp((g.end.x + g.target.x) / 2, tw + 7, g.w - tw - 7)}px`;
  label.style.top = `${top}px`;
  const hit = p >= P.impact && p < P.hitOff;
  const beat = clamp((p - P.impact) / (P.hitOff - P.impact), 0, 1);
  const ring = layer.querySelector<HTMLElement>('.xl-ring')!;
  ring.style.left = `${g.target.x}px`;
  ring.style.top = `${g.target.y}px`;
  ring.style.transform = `translate(-50%,-50%) scale(${0.55 + 0.95 * beat})`;
  ring.style.opacity = hit ? String(1 - beat) : '0';
  const damage = layer.querySelector<HTMLElement>('.xl-damage')!;
  damage.style.left = `${clamp(g.target.x + (g.mobile ? 0 : g.sign * g.target.d * 0.38), 36, g.w - 36)}px`;
  damage.style.top = `${clamp(g.target.y + g.target.d * 0.39, 25, g.h - 18)}px`;
  damage.style.transform = `translate(-50%,-50%) translateY(${-beat * 14}px)`;
  damage.style.opacity = hit ? '1' : '0';
  void timeline;
}
