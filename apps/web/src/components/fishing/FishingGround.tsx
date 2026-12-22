import { useEffect, useRef, useState } from 'react';
import {
  FISHING, fishAboutToDash, fishConfig, fishingBand, fishingFlow, fishingDay, fishingKingStones, fishingNews, fishingPaidLeft, fishingPrizesLeft, fishingReward,
  fishingSpot, fishingState, fishingUnlocked, simulateFishing,
  type FishingCommand, type FishingReceipt, type FishingResult, type FishingScene, type FishingSession, type PlayerState,
} from '@xianxia/shared';
import { GameBackButton } from '../game/GameBackButton';
import { GameButton } from '../game/GameButton';
import { FishBook, bandNames, fishArt, fishSize } from './FishBook';
import { ReelArc, Tackle } from './Tackle';
import { useFishingSound, type FishingSound } from './useFishingSound';
import './fishing.css';

export interface FishingProps {
  player: PlayerState;
  now: () => number;
  /** 成功返回 null。 */
  run: (command: FishingCommand) => Promise<{ reason?: string; message: string } | null>;
  onBack: () => void;
  backLabel?: string;
}
const STEP = FISHING.feel.stepMs;
const OUTCOMES: Record<FishingResult, [string, string]> = {
  landed: ['上岸了', ''],
  early: ['惊了鱼', '浮漂只是轻晃，等它沉下去再提。'],
  late: ['晚了一步', '浮漂沉下去后要马上提竿。'],
  escaped: ['脱钩了', '玉钩离开金圈，进度就会往下掉。鱼要冲时先看水花。'],
  left: ['收竿离开', '上一竿中途离开，按未上岸结算。'],
};
const calmMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export function FishingGround({ player, now, run, onBack, backLabel = '返回山河图' }: FishingProps) {
  const state = fishingState(player), session = state.session;
  const [spotId, setSpotId] = useState(() => state.receipt?.spotId ?? FISHING.spots[0].id);
  const spot = fishingSpot(session?.spotId ?? spotId)!;
  const band = FISHING.bands.find(b => b.id === fishingBand(now()))!;
  const paidLeft = fishingPaidLeft(player, now()), rate = fishingReward(player), prizesLeft = fishingPrizesLeft(player, now());
  const news = fishingNews(spot, fishingDay(now()));
  const newsLine = <>今日鱼讯：<b>{news.name}</b> · {news.bands.includes(fishingBand(now())) ? '此时可钓' : `${bandNames(news)}出没`}</>;
  const [book, setBook] = useState(false);
  const [casting, setCasting] = useState(false);
  const [notice, setNotice] = useState('');
  const [stuck, setStuck] = useState(false);
  const [shown, setShown] = useState<number | null>(null);
  /** 本页抛出的那一竿。刷新或换设备后不再认领，直接按离开结算。 */
  const own = useRef<number | null>(null), taps = useRef<number[]>([]), settling = useRef(false);
  /** 收场时手指常还在按，稍候再接受抛竿。 */
  const restUntil = useRef(0);
  const receipt = shown !== null && !session && state.receipt?.runId === shown ? state.receipt : null;
  const sound = useFishingSound();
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
      restUntil.current = performance.now() + 700;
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
    if (casting || session || settling.current || performance.now() < restUntil.current) return;
    setCasting(true); setNotice(''); setShown(null); setStuck(false);
    const serial = state.serial + 1;
    own.current = serial; taps.current = [];
    sound('cast');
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

  return <main className="fishing" data-band={band.id} data-spot={spot.id}>
    <img key={spot.id} className="fishing-bg" src={spot.scene} alt="" />
    <header className="fishing-header">
      <GameBackButton label={backLabel} onClick={leave} />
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
      ? <CastView key={session.runId} session={session} now={now} taps={taps.current} sound={sound} onDone={() => void settle(session.runId, false)}
          stuck={stuck} notice={notice} onRetry={() => void settle(session.runId, false)} />
      : <>
        <div className="fishing-stage">
          <Tackle line={false} />
          {receipt ? <ResultCard receipt={receipt} /> : orphan !== null || notice || state.landed > 0
            ? <p className="fishing-hint" role="status">{orphan !== null ? '正在收起上一竿…' : notice || <>{spot.text}<span className="fishing-news">{newsLine}，更易上钩，也更易遇见鱼王</span></>}</p>
            : <ol className="fishing-steps" aria-label="垂钓步骤">
              <li><b>一</b>鱼漂轻晃别动，猛地沉下去再提竿</li>
              <li><b>二</b>按住，玉钩往右；松开，玉钩往左</li>
              <li><b>三</b>让玉钩留在金圈里，直到金线走满</li>
              <li className="fishing-news">{newsLine}</li>
            </ol>}
        </div>
        <footer className="fishing-controls">
          <div className="fishing-spots" role="group" aria-label="垂钓地点">{FISHING.spots.map(s => {
            const open = fishingUnlocked(player, s);
            return <GameButton skin="custom" key={s.id} aria-pressed={s.id === spot.id} disabled={!open || casting || orphan !== null}
              onClick={() => { setSpotId(s.id); setShown(null); setNotice(''); }}>{s.name}{!open && <small>练气后期开放</small>}</GameButton>;
          })}</div>
          <p className="fishing-prize">{receipt ? newsLine : paidLeft > 0 ? `上岸 ${rate.landed} 灵石 · 失手 ${rate.failed} · 新鱼另加 ${rate.landed * FISHING.firstCatchMultiplier}`
            : `今日有奖已用完 · 新鱼仍得 ${rate.landed * FISHING.firstCatchMultiplier} 灵石`}<br />
            <b>{prizesLeft > 0 ? `鱼王大奖 ${fishingKingStones(player)} 灵石 + 洗髓丹 ${FISHING.king.marrow} · 今日还剩 ${prizesLeft} 次` : '今日鱼王大奖已领完，明日再来'}</b></p>
          <GameButton skin="custom" className="fishing-action" busy={casting || orphan !== null} onClick={() => void cast()}>
            {casting ? '抛竿中' : receipt ? '再抛' : '抛竿'}</GameButton>
        </footer>
      </>}
    <FishBook open={book} onClose={() => setBook(false)} state={state} spot={spot} band={fishingBand(now())} dayKey={fishingDay(now())} />
  </main>;
}

/** 从抛竿到收场。用本机单调时钟推进，后台同步校时不会让浮漂跳动。 */
function CastView({ session, now, taps, sound, onDone, stuck, notice, onRetry }: {
  session: FishingSession; now: () => number; taps: number[]; sound: (name: FishingSound) => void; onDone: () => void;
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
  const fish = fishConfig(session.fishId)!, style = FISHING.styles[fish.style];
  const spot = fishingSpot(session.spotId)!;
  const fightMs = scene.phase === 'fighting' ? elapsed - taps[0] : 0;
  const fighting = scene.phase === 'fighting' || (over && scene.progress > 0);
  const feint = scene.phase === 'waiting' && session.feints.some(at => elapsed >= at && elapsed < at + FISHING.feel.feintMs);
  const warn = scene.phase === 'fighting' && fishAboutToDash(session, fightMs, 420);
  const power = scene.powerMs > 0 && !over;
  /** 暗流提前半秒现形，留出应对的时间。 */
  const flow = scene.phase === 'fighting' && spot.flow ? scene.flow || fishingFlow(session, fightMs + 500) : 0;
  const facing = useRef({ fish: 50, left: true });
  if (Math.abs(scene.fish - facing.current.fish) > 0.4) facing.current = { fish: scene.fish, left: scene.fish < facing.current.fish };
  const { left } = facing.current;
  const cue: FishingSound | null = over ? scene.result === 'landed' ? scene.flawless ? 'perfect' : 'land' : 'lose'
    : scene.phase === 'biting' ? session.king ? 'king' : 'bite' : feint ? 'nibble' : power ? 'power' : warn || scene.dashing ? 'dash' : null;
  const play = useRef(sound);
  play.current = sound;
  useEffect(() => {
    if (!cue) return;
    play.current(cue);
    if (cue === 'bite' || cue === 'king') navigator.vibrate?.(60);
  }, [cue]);
  const [hint, tone] = over ? [notice || (scene.result === 'landed' ? '鱼出水了' : OUTCOMES[scene.result!][0]), '']
    : elapsed < 0 ? ['抛竿…', '']
    : scene.phase === 'biting' && session.calm ? ['咬钩了，提竿！', 'alert']
    : scene.phase !== 'fighting' ? [feint && session.calm ? '鱼漂轻晃，再等等' : '静候鱼漂沉下去', '']
    : session.king && fightMs < 1600 ? ['鱼王！沉住气', 'king']
    : flow ? [flow < 0 ? '暗流往左，多按一会儿' : '暗流往右，多松一会儿', 'flow']
    : power ? ['灵竿发动，收得更快', 'power']
    : warn || scene.dashing ? ['鱼要冲了！', 'alert']
    : fightMs < 2000 ? [`${scene.sharp ? '妙手提竿 · ' : ''}${style.name}：${style.tip}`, scene.sharp ? 'power' : '']
    : scene.inside ? ['稳住，留在金圈里', ''] : [scene.hook < scene.fish ? '按住，往右追' : '松开，往左放', ''];
  return <>
    <div className="fishing-stage" data-power={power || undefined} onPointerDown={e => { if (e.isPrimary && e.button === 0) toggle(true); }}
      onContextMenu={e => e.preventDefault()}>
      <Tackle {...pose(session, scene, elapsed, feint, warn, left)} cast={elapsed < 0} />
      <p className="fishing-hint" role="status" data-tone={tone || undefined}>{hint}</p>
    </div>
    <footer className="fishing-controls" data-live={fighting || undefined}>
      {fighting && <ReelArc scene={scene} left={left} flow={flow} />}
      {over && stuck
        ? <GameButton skin="custom" className="fishing-action" onClick={onRetry}>重新确认</GameButton>
        : <GameButton skin="custom" className="fishing-action" data-held={scene.held || undefined} disabled={over || elapsed < 0}
            onPointerDown={e => { if (e.isPrimary && e.button === 0) toggle(true); }} onContextMenu={e => e.preventDefault()}>
            {over ? '收竿中' : scene.phase === 'fighting' ? '收线' : '提竿'}</GameButton>}
    </footer>
  </>;
}

/** 鱼影大小透露几分稀有度，但要留神看。 */
const SHADOW = { common: 0.72, fine: 0.95, rare: 1.05, legend: 1.4 };
function pose(session: FishingSession, scene: FishingScene, elapsed: number, feint: boolean, warn: boolean, left: boolean) {
  const scale = SHADOW[fishConfig(session.fishId)!.rarity] * (session.king ? 1.55 : 1);
  if (scene.phase === 'fighting') {
    const x = 190 + (scene.fish - 50) * 1.7, tug = scene.dashing ? 7 : 3;
    return { x: x + (left ? 14 : -14), sink: 26 + Math.sin(elapsed / 80) * tug, lean: left ? -16 : 16,
      strain: Math.min(1, 0.45 + (scene.dashing ? 0.35 : 0) + (scene.held ? 0.15 : 0)),
      splash: (scene.dashing || warn ? 'hard' : 'soft') as 'hard' | 'soft', shadow: { x, y: 266, scale, left, opacity: 0.62 } };
  }
  if (scene.phase === 'biting') return { sink: 38, strain: 0.3, splash: 'hard' as const,
    shadow: { x: 196, y: 262, scale, left: true, opacity: 0.6 } };
  // 鱼影在漂边打转，越近咬钩越贴近，试探时碰一下就退开。
  const near = Math.max(0, Math.min(1, elapsed / session.biteMs)), angle = elapsed / 900;
  const reach = feint ? 16 : 26 + (1 - near) * 96;
  return { sink: feint ? 5 + Math.sin(elapsed / 42) * 6 : Math.sin(elapsed / 460) * 1.6,
    lean: feint ? Math.sin(elapsed / 60) * 9 : Math.sin(elapsed / 700) * 3, splash: feint ? 'soft' as const : undefined,
    shadow: { x: 190 + Math.cos(angle) * reach, y: 270 + Math.sin(angle) * 10, scale, left: Math.sin(angle) > 0, opacity: 0.28 + near * 0.4 } };
}

function ResultCard({ receipt }: { receipt: FishingReceipt }) {
  const fish = receipt.fishId ? fishConfig(receipt.fishId)! : null;
  const [title, tip] = OUTCOMES[receipt.result];
  return <section className="fishing-result" data-rarity={fish?.rarity} data-king={receipt.king || undefined} role="status" aria-label="本竿结果">
    {fish ? <>
      <small>{FISHING.rarities[fish.rarity].name}{receipt.isNew ? ' · 首次钓到' : receipt.isRecord ? ' · 新纪录' : ''}</small>
      <img src={fishArt(fish.id)} alt="" />
      {(receipt.news || receipt.king || receipt.flawless || receipt.sharp) && <div className="fishing-marks">
        {receipt.king && <b className="king-seal">鱼王</b>}{receipt.news && <b className="news-seal">鱼讯</b>}{receipt.flawless && <b>无瑕</b>}{receipt.sharp && <b>妙手提竿</b>}</div>}
      <h2>{fish.name}<span>{fishSize(receipt.size)}</span></h2>
      <p>{fish.text}</p>
    </> : <><h2>{title}</h2><p>{tip}</p></>}
    {receipt.titles.map(t => <strong key={t} className="fishing-title">{FISHING.spots.some(s => s.kingTitle === t) ? '鱼王' : '鱼谱'}集齐，得称号「{t}」</strong>)}
    {receipt.prize && <strong className="fishing-title">鱼王大奖</strong>}
    {receipt.stones > 0 && <strong>灵石 +{receipt.stones}{receipt.marrow > 0 && ` · 洗髓丹 +${receipt.marrow}`}</strong>}
    {receipt.prize && !receipt.marrow && <em>背包已满，洗髓丹已折成灵石</em>}
    {fish && receipt.streak > 1 && <em>连续上岸 {receipt.streak}</em>}
  </section>;
}
