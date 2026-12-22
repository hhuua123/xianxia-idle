import { useEffect, useRef, useState, type CSSProperties } from 'react';
import {
  FISHING, fishAt, fishConfig, fishingBand, fishingPaidLeft, fishingReward, fishingState, simulateFishing,
  type FishingCommand, type FishingReceipt, type FishingResult, type FishingScene, type FishingSession, type PlayerState,
} from '@xianxia/shared';
import { GameBackButton } from '../game/GameBackButton';
import { GameButton } from '../game/GameButton';
import { FishBook, fishArt, fishSize } from './FishBook';
import './fishing.css';

export interface FishingProps {
  player: PlayerState;
  now: () => number;
  /** 成功返回 null。 */
  run: (command: FishingCommand) => Promise<{ reason?: string; message: string } | null>;
  onBack: () => void;
}
const STEP = FISHING.feel.stepMs;
const OUTCOMES: Record<FishingResult, [string, string]> = {
  landed: ['上岸了', ''],
  early: ['惊了鱼', '浮漂只是轻晃，等它沉下去再提。'],
  late: ['晚了一步', '浮漂沉下去后要马上提竿。'],
  snapped: ['线断了', '拉力快满时先松手，等它回落再收。'],
  escaped: ['脱钩了', '线松太久鱼就跑了，多按一会儿。'],
  left: ['收竿离开', '上一竿中途离开，按未上岸结算。'],
};
const calmMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export function FishingGround({ player, now, run, onBack }: FishingProps) {
  const spot = FISHING.spots[0], state = fishingState(player), session = state.session;
  const band = FISHING.bands.find(b => b.id === fishingBand(now()))!;
  const paidLeft = fishingPaidLeft(player, now()), rate = fishingReward(player);
  const [book, setBook] = useState(false);
  const [casting, setCasting] = useState(false);
  const [notice, setNotice] = useState('');
  const [stuck, setStuck] = useState(false);
  const [shown, setShown] = useState<number | null>(null);
  /** 本页抛出的那一竿。刷新或换设备后不再认领，直接按离开结算。 */
  const own = useRef<number | null>(null), taps = useRef<number[]>([]), settling = useRef(false);
  const receipt = shown !== null && !session && state.receipt?.runId === shown ? state.receipt : null;
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const settle = async (runId: number, leave: boolean) => {
    if (settling.current) return;
    settling.current = true;
    setStuck(false);
    try {
      let failed: Awaited<ReturnType<FishingProps['run']>> = null;
      for (let tries = 0; tries < 6; tries++) {
        failed = await run({ type: 'finish', runId, taps: leave ? [] : [...taps.current], ...(leave ? { leave } : {}) });
        if (failed?.reason !== 'fishing_clock') break;
        await wait(400);
      }
      if (!alive.current) return;
      setShown(runId);
      setNotice(failed ? failed.message : '');
      setStuck(!!failed);
    } catch {
      if (alive.current) { setNotice('结果尚未确认，请重试。'); setStuck(true); }
    } finally { settling.current = false; }
  };
  const orphan = session && session.runId !== own.current ? session.runId : null;
  const settleRef = useRef(settle);
  settleRef.current = settle;
  useEffect(() => { if (orphan !== null) void settleRef.current(orphan, true); }, [orphan]);

  const cast = async () => {
    if (casting || session || settling.current) return;
    setCasting(true); setNotice(''); setShown(null); setStuck(false);
    const serial = state.serial + 1;
    own.current = serial; taps.current = [];
    try {
      const failed = await run({ type: 'cast', spotId: spot.id, serial, calm: calmMotion() });
      if (failed && alive.current) setNotice(failed.message);
    } catch { if (alive.current) setNotice('抛竿尚未确认，请稍候再试。'); }
    finally { if (alive.current) setCasting(false); }
  };
  const castRef = useRef(cast);
  castRef.current = cast;
  useEffect(() => {
    if (session || book) return;
    const press = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat || (e.target instanceof HTMLElement && e.target.closest('button,dialog,input'))) return;
      e.preventDefault();
      void castRef.current();
    };
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  }, [session, book]);
  const leave = () => {
    if (session && !stuck) void settle(session.runId, true);
    onBack();
  };

  return <main className="fishing" data-band={band.id}>
    <img className="fishing-bg" src={spot.scene} alt="" />
    <header className="fishing-header">
      <GameBackButton label="返回山河图" onClick={leave} />
      <h1>{spot.name}</h1>
      <GameButton fit className="fishing-book-entry" disabled={!!session} onClick={() => setBook(true)}>
        鱼谱 {spot.fish.filter(f => state.fish[f.id]).length}/{spot.fish.length}
      </GameButton>
    </header>
    <dl className="fishing-facts">
      <div><dt>时辰</dt><dd>{band.name}</dd></div>
      <div><dt>今日有奖</dt><dd>{paidLeft} 竿</dd></div>
      <div><dt>连续上岸</dt><dd>{state.streak}</dd></div>
    </dl>
    {session && orphan === null
      ? <CastView key={session.runId} session={session} now={now} taps={taps.current} onDone={() => void settle(session.runId, false)}
          stuck={stuck} notice={notice} onRetry={() => void settle(session.runId, false)} />
      : <>
        <div className="fishing-stage">
          <Tackle dip={0} tilt={0} idle={!casting} strain={0} />
          {receipt ? <ResultCard receipt={receipt} /> : <p className="fishing-hint" role="status">
            {orphan !== null ? '正在收起上一竿…' : notice || spot.text}</p>}
        </div>
        <footer className="fishing-controls">
          <p>{paidLeft > 0 ? `上岸得 ${rate.landed} 灵石，失手也有 ${rate.failed} · 新鱼另得 ${rate.landed * FISHING.firstCatchMultiplier}`
            : `今日有奖次数已用完，可继续垂钓 · 新鱼仍得 ${rate.landed * FISHING.firstCatchMultiplier} 灵石`}</p>
          <GameButton skin="primary" className="fishing-action" busy={casting || orphan !== null} onClick={() => void cast()}>
            {casting ? '抛竿中…' : receipt ? '再抛一竿' : '抛竿'}</GameButton>
        </footer>
      </>}
    <FishBook open={book} onClose={() => setBook(false)} state={state} spot={spot} here={fishAt(spot, band.id as never)} />
  </main>;
}

/** 从抛竿到收场。用本机单调时钟推进，后台同步校时不会让浮漂跳动。 */
function CastView({ session, now, taps, onDone, stuck, notice, onRetry }: {
  session: FishingSession; now: () => number; taps: number[]; onDone: () => void;
  stuck: boolean; notice: string; onRetry: () => void;
}) {
  const [start] = useState(() => performance.now() - (now() - session.castAtMs));
  const clock = () => Math.floor((performance.now() - start) / STEP) * STEP;
  const [elapsed, setElapsed] = useState(clock);
  const done = useRef(false), finish = useRef(onDone);
  finish.current = onDone;
  const scene = simulateFishing(session, taps, Math.max(0, elapsed));
  const over = scene.phase === 'done';
  useEffect(() => {
    let frame = 0;
    const draw = () => {
      const ms = clock();
      setElapsed(ms);
      if (simulateFishing(session, taps, Math.max(0, ms)).phase === 'done') {
        if (!done.current) { done.current = true; finish.current(); }
        return;
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
    // 每竿以 key 重新挂载，只需启动一次。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const toggle = (down: boolean) => {
    const ms = clock();
    if (done.current || ms < STEP || (taps.length % 2 === 1) === down || taps.length >= FISHING.feel.maxTaps) return;
    // 同一步内先按后松也要留下先后。
    taps.push(Math.max(ms, (taps.at(-1) ?? 0) + STEP));
  };
  const toggleRef = useRef(toggle);
  toggleRef.current = toggle;
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || done.current) return;
      e.preventDefault();
      if (!e.repeat) toggleRef.current(e.type === 'keydown');
    };
    const release = () => toggleRef.current(false);
    window.addEventListener('keydown', key);
    window.addEventListener('keyup', key);
    window.addEventListener('blur', release);
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    return () => {
      window.removeEventListener('keydown', key);
      window.removeEventListener('keyup', key);
      window.removeEventListener('blur', release);
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
    };
  }, []);
  const rarity = FISHING.rarities[fishConfig(session.fishId)!.rarity];
  const fighting = scene.phase === 'fighting' || (over && scene.progress > 0);
  const feint = scene.phase === 'waiting' && session.feints.some(at => elapsed >= at && elapsed < at + FISHING.feel.feintMs);
  return <>
    <div className="fishing-stage" onPointerDown={e => { if (e.isPrimary && e.button === 0) toggle(true); }}
      onContextMenu={e => e.preventDefault()}>
      <Tackle {...pose(scene, elapsed, feint)} cast={elapsed < 0} splash={scene.phase === 'biting' || scene.pulling} />
      <p className="fishing-hint" role="status" data-alert={scene.phase === 'biting' && session.calm || scene.pulling || undefined}>
        {over ? notice || (scene.result === 'landed' ? '鱼出水了…' : OUTCOMES[scene.result!][0])
          : elapsed < 0 ? '抛竿…'
          : scene.phase === 'fighting' ? scene.pulling ? '鱼在挣扎，松一松' : scene.tension > rarity.high ? '太紧了，松手'
            : scene.tension < rarity.low ? '太松了，按住收线' : '稳住，保持在绿区'
          : scene.phase === 'biting' && session.calm ? '咬钩了，提竿！' : feint && session.calm ? '浮漂轻晃，再等等' : '静候浮漂沉下去'}</p>
    </div>
    <footer className="fishing-controls">
      <div className="fishing-line" data-live={fighting || undefined}
        style={{ '--low': rarity.low + '%', '--span': rarity.high - rarity.low + '%', '--at': scene.tension + '%' } as CSSProperties}>
        <div className="fishing-tension" role="meter" aria-label="鱼线拉力" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(scene.tension)}><i /><b /></div>
        <div className="fishing-reel" role="progressbar" aria-label="收线进度" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(scene.progress * 100)}>
          <i style={{ width: `${scene.progress * 100}%` }} /></div>
      </div>
      {over && stuck
        ? <GameButton skin="primary" className="fishing-action" onClick={onRetry}>重新确认这一竿</GameButton>
        : <GameButton skin="primary" className="fishing-action" data-held={scene.held || undefined} disabled={over || elapsed < 0}
            onPointerDown={e => { if (e.isPrimary && e.button === 0) toggle(true); }} onContextMenu={e => e.preventDefault()}>
            {over ? '收竿中…' : scene.phase === 'fighting' ? '按住收线' : '提竿'}</GameButton>}
    </footer>
  </>;
}

function pose(scene: FishingScene, elapsed: number, feint: boolean) {
  if (scene.phase === 'fighting') return {
    dip: 16 + Math.sin(elapsed / 90) * (scene.pulling ? 5 : 2), tilt: Math.sin(elapsed / 260) * (scene.pulling ? 26 : 12),
    strain: scene.tension / 100, idle: false,
  };
  if (scene.phase === 'biting') return { dip: 21, tilt: 0, strain: 0.25, idle: false };
  if (feint) return { dip: 3.5 + Math.sin(elapsed / 45) * 3, tilt: 0, strain: 0, idle: false };
  return { dip: Math.sin(elapsed / 420) * 1.2, tilt: 0, strain: 0, idle: false };
}

/** 竿、线、浮漂。strain 为拉力，竿梢随之下弯。 */
function Tackle({ dip, tilt, strain, idle, cast, splash }: {
  dip: number; tilt: number; strain: number; idle: boolean; cast?: boolean; splash?: boolean;
}) {
  const x = 190 + tilt, y = 250 + dip, tipX = 262 - strain * 16, tipY = 86 + strain * 44;
  return <svg className="fishing-tackle" viewBox="0 0 400 400" aria-hidden="true" data-cast={cast || undefined}>
    <path className="fishing-rod" d={`M680 640 Q ${372 + strain * 10} ${212 - strain * 24} ${tipX} ${tipY}`} />
    {!idle && <g className="fishing-float">
      <path className="fishing-thread" d={`M${tipX} ${tipY} Q ${(tipX + x) / 2 - 10} ${(tipY + y) / 2 + (1 - Math.min(1, strain * 2.4)) * 46} ${x} ${y - 20}`} />
      <g className="fishing-rings" data-splash={splash || undefined}>
        <ellipse cx={x} cy="254" rx="17" ry="4.5" /><ellipse cx={x} cy="254" rx="30" ry="8" />
      </g>
      {/* 水面以下的部分不画，浮漂下沉时只露出漂尖。 */}
      <clipPath id="fishing-water"><rect x="0" y="0" width="400" height="255" /></clipPath>
      <g clipPath="url(#fishing-water)"><g transform={`translate(${x} ${y})`}>
        <path d="M0 -25V-12" stroke="#a32f24" strokeWidth="3.4" strokeLinecap="round" />
        <path d="M0 -14C6 -9 7 0 0 11C-7 0 -6 -9 0 -14Z" fill="#fbf3dd" stroke="#5a4326" strokeWidth="1" />
        <path d="M-5.4 -5C-5 -9 -3 -12 0 -14C3 -12 5 -9 5.4 -5Z" fill="#c23a2b" />
      </g></g>
    </g>}
  </svg>;
}

function ResultCard({ receipt }: { receipt: FishingReceipt }) {
  const fish = receipt.fishId ? fishConfig(receipt.fishId)! : null;
  const [title, tip] = OUTCOMES[receipt.result];
  return <section className="fishing-result" data-rarity={fish?.rarity} role="status" aria-label="本竿结果">
    {fish ? <>
      <small>{FISHING.rarities[fish.rarity].name}{receipt.isNew ? ' · 首次钓到' : receipt.isRecord ? ' · 新纪录' : ''}</small>
      <img src={fishArt(fish.id)} alt="" />
      <h2>{fish.name}<span>{fishSize(receipt.size)}</span></h2>
      <p>{fish.text}</p>
    </> : <><h2>{title}</h2><p>{tip}</p></>}
    {receipt.stones > 0 && <strong>灵石 +{receipt.stones}</strong>}
    {fish && receipt.streak > 1 && <em>连续上岸 {receipt.streak}</em>}
  </section>;
}
