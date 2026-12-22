import { GameButton } from '../game/GameButton';
import { PuzzleResult } from './PuzzleResult';
import { RecordLine, loadPracticeRecords, savePracticeRecords } from './PuzzleRecords';
import { syncClient } from '../../services/syncClient';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import {
  TRAVEL as C,
  connected,
  cueDuration,
  createPuzzle,
  elements,
  goal,
  memoryPreviewStart,
  playPuzzle,
  recordPuzzle,
  type Puzzle,
  type Wave,
} from '@xianxia/shared';
import { useAudioSettings } from '../../stores/audioSettings';
import { useBoardMotion, usePuzzleMotion, type PuzzleMotion } from './puzzleMotion';
import './travel.css';

export function targetText(game: number, tier: number) {
  const n = C.games[game].targets[tier];
  return ['合成 ' + n, '合成 ' + n, n + ' 枚起', n + ' × ' + n, n + ' 道', n + ' 次', n + ' 换'][game];
}
export function Tiers({
  game,
  tier,
  select,
  locked = () => false,
}: {
  game: number;
  tier: number;
  select: (n: number) => void;
  locked?: (n: number) => boolean;
}) {
  return (
    <div className="ct-tiers">
      {C.tiers.map((label, i) => (
        <GameButton skin="custom" key={label} disabled={locked(i)} aria-pressed={tier === i} onClick={() => select(i)}>
          {label}
          <small>{locked(i) ? '前档胜 ' + C.unlocks[i] + ' 次' : targetText(game, i)}</small>
        </GameButton>
      ))}
    </div>
  );
}
export function PuzzleArt() {
  return <img className="ct-preload" src="/assets/cloud-travel/board.webp" alt="" aria-hidden="true" />;
}
const symbols = Array.from('山水风雷日月天地星');

function Pipe({ mask }: { mask: number }) {
  return (
    <svg viewBox="0 0 40 40" aria-hidden="true">
      {['20,0', '40,20', '20,40', '0,20'].map((end, i) =>
        mask & (1 << i) ? (
          <line
            key={i}
            x1={20}
            y1={20}
            x2={end.split(',')[0]}
            y2={end.split(',')[1]}
            stroke="currentColor"
            strokeWidth={5}
          />
        ) : null,
      )}
      <circle cx="20" cy="20" r="5" fill="currentColor" />
    </svg>
  );
}
export function PuzzleBoard({
  p,
  now,
  busy = false,
  input,
  motion,
}: {
  p: Puzzle;
  now: number;
  busy?: boolean;
  input: (i: number) => void;
  motion?: PuzzleMotion;
}) {
  const g = p.game,
    n = goal(p),
    clock = Math.min(C.durationMs / 1000, Math.max(0, Math.ceil((p.deadline - now) / 1000))),
    b = p.board;
  const [rules, setRules] = useState(false);
  const boardRef = useRef<HTMLDivElement>(null);
  const muted = useAudioSettings((s) => s.muted);
  const [hint, showHint] = useState('');
  const memory = g === 2,
    cups = g === 6;
  const elapsed = Math.max(0, now - p.showAt);
  const faceEnd = memoryPreviewStart(p) + C.memoryFaceMs;
  const preview = memory ? faceEnd + C.memoryTurnMs : 0;
  const viewing = elapsed < cueDuration(p);
  const frame = Math.floor(((elapsed - preview) * 2) / (cups ? C.cupStepMs : C.cueStepMs));
  const phase = Math.floor(frame / 2),
    board = b;
  const faceUp = memory && elapsed < faceEnd;
  const locked = !!(busy || viewing || !clock || motion || rules);
  useBoardMotion(boardRef, motion, p, elapsed);
  useEffect(() => {
    if (g !== 5 || muted || !viewing || frame % 2 !== 0 || !window.AudioContext) return;
    const audio = new AudioContext(),
      osc = audio.createOscillator(),
      amp = audio.createGain();
    osc.frequency.value = [440, 554, 659][b[phase]];
    amp.gain.setValueAtTime(0.08, audio.currentTime);
    amp.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.25);
    osc.connect(amp).connect(audio.destination);
    osc.start();
    osc.stop(audio.currentTime + 0.26);
    return () => {
      void audio.close();
    };
  }, [frame, muted, g, viewing]);
  const size = g < 2 ? 5 : g === 3 ? n : g === 4 ? 5 : 3;
  const live = g === 3 ? connected(b) : null;
  const cells = g < 2 || g === 3 ? board : g === 4 ? elements : g === 2 ? symbols : ['一', '二', '三'];
  const message =
    g < 2
      ? motion?.phase === 'increment'
        ? '点化完成'
        : motion?.phase === 'gather'
          ? '相连数字汇入阵眼'
          : motion?.phase === 'roll'
            ? '同数滚向落点'
            : p.shuffle
              ? '无相邻同数，免费重排'
              : p.merges
                ? '本手合成 ' + p.merges + ' 组'
                : g
                  ? '点相邻同数，整组合成'
                  : '点击数字加一，三枚相连合成'
      : g === 3
        ? '转动阵片，连通起点和终点'
        : g === 4
          ? '第 ' + (p.step + 1) + ' 道 · 请克制「' + elements[b[0]] + '」'
          : viewing
            ? cups
              ? phase === 0
                ? '记住宝珠的位置'
                : '交换 ' + bowl(b[phase * 2 - 1]) + ' 与 ' + bowl(b[phase * 2])
              : faceUp
                ? '先看清九枚阵字'
                : frame < 0
                  ? '阵纹隐去，请留意亮光'
                  : memory
                    ? '记住牌背亮起的顺序'
                    : '记住亮起的顺序'
            : cups
              ? '宝珠在哪只碗里？'
              : (memory ? '请依次翻牌 · ' : '请按顺序点回 · ') + p.step + ' / ' + b.length;
  function bowl(index: number) {
    return ['左', '中', '右'][index];
  }
  function click(i: number) {
    if (locked) return;
    if (g === 1 && ![i % 5 ? i - 1 : -1, i % 5 < 4 ? i + 1 : -1, i - 5, i + 5].some((k) => b[k] === b[i])) {
      showHint('请点有同数相邻的格子');
      return;
    }
    showHint('');
    input(i);
  }
  return (
    <div className="ct-play">
      <div className="ct-name">
        {C.games[g].name}
        <small>{C.tiers[p.tier]}</small>
      </div>
      <div className="ct-meter">
        <time>
          {String(Math.floor(clock / 60)).padStart(2, '0')}:{String(clock % 60).padStart(2, '0')}
        </time>
        {g === 0 ? (
          <div className="ct-energy" aria-label={'行动值 ' + p.energy}>
            {Array.from({ length: C.maxEnergy }, (_, i) => (
              <i key={i} data-on={i < p.energy} />
            ))}
          </div>
        ) : (
          <span>{['', '不限步数', '阵纹记忆', '旋转阵片', '五行相克', '依次叩击', '移形换位'][g]}</span>
        )}
        <b>
          {g < 2
            ? Math.max(...board) + ' / ' + n
            : g === 3
              ? n + ' × ' + n
              : g === 6
                ? n + ' 换'
                : g === 2
                  ? p.round + 1 + ' / 3'
                  : p.step + ' / ' + n}
        </b>
      </div>
      <p role="status">{hint || message}</p>
      {p.errors > 0 && <small className="ct-error">已错一次</small>}
      {g === 4 && <div className="ct-rune">{elements[b[0]]}</div>}
      {g === 4 && <div className="ct-elements">水克火　火克金　金克木　木克土　土克水</div>}
      {g === 5 && (
        <div className="ct-trace">
          {b.map((_, i) => (
            <i key={i} data-lit={viewing ? phase === i : p.step > i} />
          ))}
        </div>
      )}
      {g === 6 && (
        <div className="ct-swap">
          {viewing && phase > 0
            ? '第 ' + phase + ' 换 · ' + bowl(b[phase * 2 - 1]) + ' ⇄ ' + bowl(b[phase * 2])
            : viewing
              ? '宝珠入盏'
              : '择一揭盏'}
        </div>
      )}
      <div
        ref={boardRef}
        data-stage={motion?.phase ?? (faceUp ? 'preview' : frame < 0 ? 'hide' : viewing ? 'cue' : 'ready')}
        className={'ct-board ct-game-' + g}
        style={{ '--grid': size } as CSSProperties}
      >
        {cells.map((value, i) => {
          const lit =
            ((memory || g === 5) && viewing && frame >= 0 && frame % 2 === 0 && i === b[phase]) ||
            (cups && viewing && phase > 0 && [b[phase * 2 - 1], b[phase * 2]].includes(i));
          const visible = faceUp || (motion?.phase === 'reveal' && motion.cell === i);
          const mark = g === 3 ? (i === 0 ? '起' : i === b.length - 1 ? '终' : '') : '';
          return (
            <GameButton skin="custom"
              key={i}
              aria-label={
                g < 2
                  ? '第' + (Math.floor(i / size) + 1) + '行第' + ((i % size) + 1) + '列 数字' + value
                  : g === 3
                    ? '转动阵片 ' + (i + 1) + mark
                    : memory
                      ? '阵牌 ' + (i + 1) + (visible ? ' ' + value : ' 已盖住')
                      : cups
                        ? bowl(i) + '碗'
                        : undefined
              }
              data-tone={g < 2 ? Number(value) % 6 : undefined}
              data-live={live?.has(i)}
              data-lit={lit}
              data-merge={
                motion?.phase === 'increment'
                  ? motion.cell === i
                  : motion && 'wave' in motion && motion.wave.anchors.includes(i)
              }
              data-face={memory ? visible : undefined}
              aria-disabled={locked}
              onClick={() => click(i)}
              onKeyDown={(e) => {
                const delta = (
                  { ArrowRight: 1, ArrowLeft: -1, ArrowDown: size, ArrowUp: -size } as Record<string, number>
                )[e.key];
                if (delta) {
                  e.preventDefault();
                  e.currentTarget.parentElement?.querySelectorAll('button')[i + delta]?.focus();
                }
              }}
            >
              {g === 3 ? (
                <>
                  <Pipe mask={Number(value)} />
                  {mark && <small>{mark}</small>}
                </>
              ) : memory ? (
                <span className="ct-card" aria-hidden="true">
                  <span className="ct-face">{value}</span>
                  <span className="ct-back">
                    <i />
                  </span>
                </span>
              ) : cups ? (
                <>
                  <span className="ct-cup" aria-hidden="true"></span>
                  {viewing ? phase === 0 && b[0] === i && <span className="ct-pearl">珠</span> : value}
                </>
              ) : (
                value || ''
              )}
            </GameButton>
          );
        })}
      </div>
      <GameButton skin="custom" className="ct-rules" aria-expanded={rules} onClick={() => setRules(!rules)}>
        玩法说明
      </GameButton>
      {rules && (
        <div className="ct-rule-sheet">
          <strong>{C.games[g].name}</strong>
          {C.games[g].rule}
          <GameButton skin="secondary" fit onClick={() => setRules(false)}>知道了</GameButton>
        </div>
      )}
    </div>
  );
}
export function Practice() {
  const [game, pick] = useState(0),
    [tier, select] = useState(0),
    [p, set] = useState<Puzzle | null>(null),
    [now, tick] = useState(Date.now);
  const { motion, replay, reveal, stop } = usePuzzleMotion();
  const [owner] = useState(() => String(syncClient.getSnapshot().playerNo ?? 'guest'));
  const [records, setRecords] = useState(() => loadPracticeRecords(owner));
  const [outcome, setOutcome] = useState<{ ms: number; fastest: boolean } | null>(null);
  function advance(q: Puzzle, time: number) {
    set(q);
    if (q.status === 'playing') return;
    const done = recordPuzzle(records, q, time);
    setRecords(done.records);
    savePracticeRecords(owner, done.records);
    setOutcome(q.status === 'won' ? done : null);
  }
  useEffect(() => {
    if (p?.status !== 'playing') return;
    const timer = setInterval(() => {
      const time = Date.now();
      tick(time);
      if (time >= p.deadline) {
        clearInterval(timer);
        advance({ ...p, status: 'timeout' }, time);
      }
    }, 90);
    return () => clearInterval(timer);
  }, [p]);
  function begin() {
    const time = Date.now();
    tick(time);
    stop();
    set(createPuzzle(game, tier, time, Math.random));
  }
  if (p && (p.status === 'playing' || motion))
    return (
      <div className="ct-match">
        <PuzzleBoard
          p={motion?.puzzle ?? p}
          now={now}
          motion={motion}
          input={(i) => {
            const frames: Wave[] = [];
            const time = Date.now();
            advance(playPuzzle(p, i, time, Math.random, frames), time);
            if (p.game === 2) reveal(p, i);
            else if (p.game < 2) replay(p, i, frames);
          }}
        />
        <GameButton skin="link" fit
          className="ct-link"
          onClick={() => {
            stop();
            set(null);
          }}
        >
          结束练习
        </GameButton>
      </div>
    );
  return (
    <div className="ct-practice">
      <PuzzleArt />
      {p && p.status !== 'playing' && (
        <PuzzleResult game={p.game} tier={p.tier} status={p.status}
          ms={outcome?.ms} record={outcome?.fastest} />
      )}
      {p ? (
        <div className="ct-art">
          <strong>
            {p.status === 'won' ? '破解成功' : p.status === 'timeout' ? '挑战超时' : '破解失败'}
          </strong>
          {C.games[p.game].name} · {C.tiers[p.tier]}
          {p.game < 2 ? ' · 最高 ' + Math.max(...p.board) : ''}
        </div>
      ) : (
        <div className="ct-art">
          <strong>闲时演阵</strong>不耗精力，不发奖励，不计入通关次数
        </div>
      )}
      <div className="ct-selector">
        {C.games.map((item, i) => (
          <GameButton skin="custom"
            key={item.name}
            aria-pressed={game === i}
            onClick={() => {
              pick(i);
              set(null);
            }}
          >
            {item.name}
          </GameButton>
        ))}
      </div>
      <p>{C.games[game].rule}</p>
      <Tiers game={game} tier={tier} select={select} />
      <RecordLine records={records} game={game} tier={tier} />
      <GameButton skin="primary" fit className="ct-primary" onClick={begin}>
        {p ? '再练一局' : '开始练习'} · {C.durationMs / 60000} 分钟
      </GameButton>
    </div>
  );
}
