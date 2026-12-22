import { useMusicScene } from '../../music/backgroundMusic';
import { GameButton } from '../game/GameButton';
import { PrizeReceipt } from './TournamentPrizes';
import { PhoneScrollArea, usePhone } from '../phone/PhonePages';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { tournamentSupport, tournamentMatchPower, replayTournamentPlayerBattle, type BattleResult, type TournamentRecord } from '@xianxia/shared';
import { BattleReportModal, SealButton } from '../game';
import type { BattleSceneRef } from '../../lib/battleScenes';
import { BracketMatch, TournamentBracket, type BracketReveal } from './TournamentBracket';
import { CHUANGUO_SCENE_ID, RANK_TOKENS, artBackground, tournamentArt } from './tournamentArt';
import {
  SCOPE_NAMES,
  TRACK_NAMES,
  describeEntrant,
  exitLabel,
  isFinished,
  matchesByRound,
  playerMatchIn,
  playerSlotOf,
  readProgress,
  rewardBandLabel,
  roundCount,
  roundName,
  topTen,
  upsetsIn,
  writeProgress,
  type EntrantView,
  type PlaybackProgress,
} from './tournamentModel';

const WIDE = '(min-width: 1024px)';
function useWide() {
  return useSyncExternalStore(
    (notify) => {
      const query = window.matchMedia(WIDE);
      query.addEventListener('change', notify);
      return () => query.removeEventListener('change', notify);
    },
    () => window.matchMedia(WIDE).matches,
  );
}
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function Portrait({ entrant, side }: { entrant: EntrantView; side: 'left' | 'right' }) {
  return (
    <div className={`ts-fighter is-${side}${entrant.isPlayer ? ' is-player' : ''}`}>
      {entrant.avatar ? <img src={entrant.avatar} alt="" /> : <span className="ts-fighter-blank" aria-hidden="true" />}
      <strong>{entrant.name}</strong>
      <small>{entrant.sectName} · {entrant.realm}</small>
      {entrant.style && <small>出招 · {entrant.style}</small>}
    </div>
  );
}

function PowerBar({ me, foe }: { me: EntrantView; foe: EntrantView }) {
  const share = Math.round((me.power / Math.max(1, me.power + foe.power)) * 100);
  return (
    <div className="ts-power" aria-label={`战力 ${me.power} 对 ${foe.power}`}>
      <span>{me.power.toLocaleString('zh-CN')}</span>
      <div className="ts-power-bar"><i style={{ width: `${share}%` }} /></div>
      <span>{foe.power.toLocaleString('zh-CN')}</span>
    </div>
  );
}

function DrawIntro({ record, onDone }: { record: TournamentRecord; onDone: () => void }) {
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    const timer = window.setTimeout(() => done.current(), reducedMotion() ? 0 : 2600);
    return () => window.clearTimeout(timer);
  }, []);
  const me = describeEntrant(record, playerSlotOf(record));
  const pot = artBackground('lotPot'), stick = artBackground('lotStick');
  const firstFoe = playerMatchIn(record, 0)!.slots.find((s) => s !== me.slot)!;
  return (
    <div className="ts-draw" role="status">
      <div className={`ts-draw-pot${pot.className}`} style={pot.style} aria-hidden="true">
        {Array.from({ length: 12 }, (_, i) => (
          <i key={i} className={stick.className} style={{ ...stick.style, ['--i' as string]: i }} />
        ))}
      </div>
      <p className="ts-draw-title">抽签定位 · {record.entrants.length} 人入场</p>
      <p className="ts-draw-result">
        你抽得第 <strong>{me.slot + 1}</strong> 签，首轮对手 <strong>{describeEntrant(record, firstFoe).name}</strong>
      </p>
      <SealButton variant="ink" onClick={onDone}>跳过</SealButton>
    </div>
  );
}

function Awards({
  record,
  onQualify,
  onClose,
}: {
  record: TournamentRecord;
  onQualify?: () => void;
  onClose: () => void;
}) {
  const top = topTen(record);
  const [first, second, third] = top;
  const dais = tournamentArt('championDais');
  const title = record.scope === 'sect' ? `${TRACK_NAMES[record.track]}魁首` : `${SCOPE_NAMES.chuanguo} · ${TRACK_NAMES[record.track]}魁首`;
  return (
    <section className="ts-awards" aria-label="颁奖">
      <div className={`ts-champion${dais ? ' has-dais' : ''}`}>
        {first.avatar && <img className="ts-champion-face" src={first.avatar} alt="" />}
        {dais && <img className="ts-dais" src={dais} alt="" aria-hidden="true" />}
        <span className="ts-champion-title">{title}</span>
        <strong>{first.name}</strong>
        <small>{first.sectName} · {first.realm}</small>
      </div>
      <div className="ts-mine" role="status">
        <strong>你：第 {record.playerRank} 名 · {rewardBandLabel(record)}</strong>
        {record.prize && <PrizeReceipt prize={record.prize} />}
      </div>
      {onQualify && (
        <div className="ts-qualify">
          <strong>川国大比 · 已获资格</strong>
          <small>当日有效，代表本宗出战六派同场。</small>
          <SealButton variant="gold" onClick={onQualify}>即刻报名</SealButton>
        </div>
      )}
      <ol className="ts-podium" aria-label="前三">
        {[second, first, third].map((entrant, i) => {
          const rank = [2, 1, 3][i];
          return (
            <li key={entrant.slot} className={`is-rank-${rank}${entrant.isPlayer ? ' is-player' : ''}`}>
              <span className={`ts-token${artBackground(RANK_TOKENS[rank - 1]).className}`} style={artBackground(RANK_TOKENS[rank - 1]).style}>
                {['', '魁', '亚', '季'][rank]}
              </span>
              <strong>{entrant.name}</strong>
              <small>{entrant.sectName}</small>
            </li>
          );
        })}
      </ol>
      <ol className="ts-ranklist" start={4} aria-label="第四至第十名">
        {top.slice(3).map((entrant, i) => (
          <li key={entrant.slot} className={entrant.isPlayer ? 'is-player' : undefined}>
            <span>第 {i + 4} 名</span>
            <strong>{entrant.name}</strong>
            <small>{entrant.sectName}</small>
          </li>
        ))}
      </ol>
      <SealButton variant="ink" onClick={onClose}>离开擂台</SealButton>
    </section>
  );
}

/** 大比舞台：按存档记录逐轮播放；不结算，只读。 */
export function TournamentStage({
  record,
  onClose,
  onQualify,
}: {
  record: TournamentRecord;
  onClose: () => void;
  /** 内部大比取得川国资格且尚未参赛时提供 */
  onQualify?: () => void;
}) {
  const wide = useWide();
  const phone = usePhone();
  useMusicScene('battle');
  const [progress, setProgressState] = useState<PlaybackProgress>(() => readProgress(record));
  const [summaryRound, setSummaryRound] = useState<number | null>(null);
  const [waveRound, setWaveRound] = useState<number | undefined>();
  const [faceoff, setFaceoff] = useState(false);
  const [battle, setBattle] = useState<BattleResult | null>(null);
  const [autoPlay, setAutoPlay] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const [tab, setTab] = useState<number | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const size = record.entrants.length;
  const total = roundCount(size);
  const rounds = matchesByRound(record);
  const recordRef = useRef(record);
  recordRef.current = record;
  const setProgress = useCallback((next: PlaybackProgress) => {
    setProgressState(next);
    writeProgress(recordRef.current, next);
  }, []);
  const finished = isFinished(record, progress);
  const current = Math.min(progress.resolvedRounds, total - 1);
  const shownRound = tab ?? (summaryRound ?? current);
  const myMatch = finished ? undefined : playerMatchIn(record, progress.resolvedRounds);
  const me = describeEntrant(record, playerSlotOf(record));

  const resolveRound = useCallback((round: number) => {
    setProgress({ drawn: true, resolvedRounds: round + 1, playerDone: false });
    setWaveRound(round);
    setSummaryRound(round);
    setTab(null);
  }, [setProgress]);

  useEffect(() => root.current?.focus(), []);
  // 「观看后续」：其余轮次自动揭晓
  useEffect(() => {
    if (!autoPlay || finished) return;
    const timer = window.setTimeout(() => resolveRound(progress.resolvedRounds), reducedMotion() ? 0 : 900);
    return () => window.clearTimeout(timer);
  }, [autoPlay, finished, progress.resolvedRounds, resolveRound]);
  // 存档每次自动保存都会换新的记录对象，计时只依赖对局编号，避免被反复重置。
  const latest = useRef({ record, myMatch });
  latest.current = { record, myMatch };
  const faceoffMatch = faceoff ? myMatch?.index : undefined;
  useEffect(() => {
    if (faceoffMatch === undefined) return;
    const timer = window.setTimeout(() => {
      const { record: current, myMatch: match } = latest.current;
      setFaceoff(false);
      if (match) setBattle(replayTournamentPlayerBattle(current, match));
    }, reducedMotion() ? 0 : 1200);
    return () => window.clearTimeout(timer);
  }, [faceoffMatch]);

  const upsetSet = useMemo(() => {
    const list = summaryRound !== null ? upsetsIn(record, summaryRound) : [];
    return new Set(list.map((u) => u.match.index));
  }, [record, summaryRound]);
  const reveal: BracketReveal = { ...progress, waveRound, upsets: upsetSet };
  const skipAll = () => {
    setAutoPlay(false);
    setSummaryRound(null);
    setProgress({ drawn: true, resolvedRounds: total, playerDone: false });
  };
  const closeBattle = () => {
    setBattle(null);
    resolveRound(progress.resolvedRounds);
  };
  const scene: BattleSceneRef = record.scope === 'sect'
    ? { id: `swordArena.${record.sectId}`, kind: 'arena', subtitle: `${SCOPE_NAMES.sect} · ${roundName(size, current)}` }
    : { id: CHUANGUO_SCENE_ID, kind: 'arena', subtitle: `${SCOPE_NAMES.chuanguo} · ${roundName(size, current)}` };

  let panel: ReactNode;
  if (!finished && summaryRound !== null) {
    const myResult = playerMatchIn(record, summaryRound);
    const lostHere = !!myResult && myResult.loser === me.slot && !playerMatchIn(record, summaryRound + 1);
    const upsets = upsetsIn(record, summaryRound);
    panel = (
      <div className="ts-panel" role="status">
        <div className="ts-panel-head">
          <span className="ts-panel-kicker">{roundName(size, summaryRound)} · 已揭晓</span>
          {myResult && (
            <span
              className={`ts-seal ${myResult.winner === me.slot ? 'is-advance' : 'is-stop'}${artBackground('sealBlank').className}`}
              style={artBackground('sealBlank').style}
            >
              {myResult.winner === me.slot ? '晋' : '止'}
            </span>
          )}
        </div>
        {upsets.length > 0 && (
          <ul className="ts-upsets" aria-label="本轮看点">
            {upsets.map((u) => {
              const w = describeEntrant(record, u.match.winner), l = describeEntrant(record, u.match.loser);
              return (
                <li key={u.match.index}>
                  {w.sectName} · {w.name}（{w.power.toLocaleString('zh-CN')}）爆冷击败 {l.sectName} · {l.name}（{l.power.toLocaleString('zh-CN')}）
                </li>
              );
            })}
          </ul>
        )}
        {lostHere && !autoPlay ? (
          <>
            <p className="ts-exit">{exitLabel(record)}</p>
            <div className="ts-actions">
              <SealButton onClick={() => { setSummaryRound(null); setAutoPlay(true); }}>观看后续</SealButton>
              <SealButton variant="gold" onClick={skipAll}>直达颁奖</SealButton>
            </div>
          </>
        ) : !autoPlay ? (
          <SealButton onClick={() => setSummaryRound(null)}>下一轮 · {roundName(size, summaryRound + 1)}</SealButton>
        ) : null}
      </div>
    );
  } else if (!finished && myMatch && !progress.playerDone) {
    const foe = describeEntrant(record, myMatch.slots.find((s) => s !== me.slot)!);
    const support = tournamentSupport(record, myMatch.index, foe.slot);
    const names = [support.pet?.name, support.puppet && '营造傀儡'].filter(Boolean);
    foe.power = tournamentMatchPower(record, myMatch.index, foe.slot);
    panel = (
      <div className="ts-panel">
        <span className="ts-panel-kicker">
          {myMatch.bronze ? '季军赛' : roundName(size, myMatch.round)} · 本轮对手
        </span>
        <div className="ts-foe">
          {foe.avatar && <img src={foe.avatar} alt="" />}
          <div>
            <strong>{foe.name}</strong>
            <small>{foe.sectName} · {foe.realm}</small>
            {foe.style && <small>出招 · {foe.style}</small>}
            <small className="ts-support">随行 · {names.join('、')}</small>
          </div>
        </div>
        <PowerBar me={{...me,power:tournamentMatchPower(record,myMatch.index,me.slot)}} foe={foe} />
        <SealButton variant="gold" onClick={() => setFaceoff(true)}>登台</SealButton>
      </div>
    );
  } else if (!finished) {
    panel = (
      <div className="ts-panel">
        <span className="ts-panel-kicker">{roundName(size, progress.resolvedRounds)} · 同场对局</span>
        <p>{autoPlay ? '后续对局依次揭晓……' : '本轮你未出场，其余对局将依次揭晓。'}</p>
        {!autoPlay && <SealButton onClick={() => resolveRound(progress.resolvedRounds)}>揭晓本轮</SealButton>}
      </div>
    );
  }

  const roundList = (round: number) => {
    const list = [...rounds[round]].sort((a, b) =>
      Number(b.slots.includes(me.slot)) - Number(a.slots.includes(me.slot)) || a.index - b.index);
    return (
      <div className="ts-roundlist">
        {list.map((m, i) => <BracketMatch key={m.index} record={record} match={m} reveal={reveal} order={i} />)}
      </div>
    );
  };

  return createPortal(
    <div
      ref={root}
      className="ts-stage"
      role="dialog"
      aria-modal="true"
      aria-label={`${SCOPE_NAMES[record.scope]} · ${TRACK_NAMES[record.track]}`}
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !battle) onClose();
      }}
    >
      <header className="ts-head">
        <div className="ts-title">
          <h2>{SCOPE_NAMES[record.scope]} · {TRACK_NAMES[record.track]}</h2>
          <small>{size} 人 · {total} 轮 · 单败 · 随机抽签</small>
        </div>
        <ol className="ts-seals" aria-label="赛程">
          {rounds.map((_, round) => (
            <li
              key={round}
              className={round < progress.resolvedRounds ? 'is-done' : round === progress.resolvedRounds ? 'is-now' : undefined}
              aria-current={round === progress.resolvedRounds ? 'step' : undefined}
            >
              {size / 2 ** round}
            </li>
          ))}
        </ol>
        <div className="ts-head-actions">
          {!finished && progress.drawn && <SealButton variant="ink" onClick={skipAll}>跳过至颁奖</SealButton>}
          <SealButton variant="ink" onClick={onClose} aria-label="暂离擂台">暂离</SealButton>
        </div>
      </header>
      {!progress.drawn ? (
        <DrawIntro record={record} onDone={() => setProgress({ ...progress, drawn: true })} />
      ) : finished ? (
        <PhoneScrollArea label="颁奖"><Awards record={record} onQualify={onQualify} onClose={onClose} /></PhoneScrollArea>
      ) : (
        <div className={`ts-body${wide ? ' is-wide' : ''}`}>
          <aside className="ts-side">
            <PhoneScrollArea label="我的赛程"><div className="ts-me">
              <span>你的赛程</span>
              <strong>
                {!myMatch
                  ? exitLabel(record)
                  : `进行中 · ${roundName(size, progress.resolvedRounds)}`}
              </strong>
            </div>
            {panel}</PhoneScrollArea>
          </aside>
          <div className="ts-main">
            {wide || mapOpen ? (
              <>
                {!wide && <SealButton variant="ink" onClick={() => setMapOpen(false)}>收起全图</SealButton>}
                {phone ? <PhoneScrollArea label="全部对阵">
                  <section aria-label="对阵图">
                    {rounds.map((_, round) => <section key={round}>
                      <h3>{roundName(size, round)}</h3>
                      {roundList(round)}
                    </section>)}
                  </section>
                </PhoneScrollArea> : <div className="ts-scroll"><TournamentBracket record={record} reveal={reveal} /></div>}
              </>
            ) : (
              <>
                <nav className="ts-tabs" aria-label="轮次">
                  {rounds.map((_, round) => (
                    <GameButton skin="custom"
                      key={round}
                      type="button"
                      aria-pressed={round === shownRound}
                      disabled={round > progress.resolvedRounds}
                      onClick={() => setTab(round)}
                    >
                      {roundName(size, round)}
                    </GameButton>
                  ))}
                  <GameButton skin="custom" type="button" onClick={() => setMapOpen(true)}>全图</GameButton>
                </nav>
                <PhoneScrollArea label={roundName(size, shownRound)}>{roundList(shownRound)}</PhoneScrollArea>
              </>
            )}
          </div>
        </div>
      )}
      {faceoff && myMatch && (
        <div className="ts-faceoff" role="status" aria-label="对峙">
          <Portrait entrant={me} side="left" />
          {tournamentArt('inkClash')
            ? <img className="ts-clash-art" src={tournamentArt('inkClash')} alt="" aria-hidden="true" />
            : <span className="ts-clash" aria-hidden="true" />}
          <Portrait entrant={describeEntrant(record, myMatch.slots.find((s) => s !== me.slot)!)} side="right" />
        </div>
      )}
      <BattleReportModal
        report={battle}
        onClose={closeBattle}
        title={`${SCOPE_NAMES[record.scope]} · ${myMatch?.bronze ? '季军赛' : roundName(size, current)}`}
        scene={scene}
      />
    </div>,
    document.body,
  );
}
