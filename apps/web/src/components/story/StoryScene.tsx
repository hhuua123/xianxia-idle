import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  advanceStory,
  playerAvatarPath,
  renderStoryText,
  skipStory,
  startStory,
  STORY_PLAYER,
  STORY_SLOTS,
  type PlayerProfile,
  type StoryFrame,
  type StoryLine,
  type StoryScript,
} from '@xianxia/shared';
import './story.css';

const CHARS_PER_SECOND = 36;
const AUTO_BASE_MS = 1100;
const AUTO_PER_CHAR_MS = 55;
const FAST_STEP_MS = 140;

const prefersReducedMotion = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

type Mode = 'manual' | 'auto' | 'fast';

/**
 * 通用剧情画面：全屏场景、三位立绘、底部对白、选项与回看。
 * 只负责演出；推进逻辑全部来自共享纯函数，结局通过 onFinish 交给调用方记录。
 */
export function StoryScene({ script, profile, onFinish }: {
  script: StoryScript;
  profile: PlayerProfile | null;
  onFinish: (endingId: string) => void;
}) {
  const [frame, setFrame] = useState<StoryFrame>(() => startStory(script));
  const [shown, setShown] = useState(0);
  const [mode, setMode] = useState<Mode>('manual');
  const [logOpen, setLogOpen] = useState(false);
  const [confirmSkip, setConfirmSkip] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const advanceRef = useRef<HTMLButtonElement>(null);
  const finished = useRef(false);
  const reduced = useMemo(prefersReducedMotion, []);
  const playerName = profile?.displayName ?? '无名散修';

  // 停在选项上时保留上一句（通常就是提问），与 log 末项是同一对象，不会重新逐字。
  const line = frame.line ?? (frame.choices ? frame.log.at(-1) ?? null : null);
  const lineText = line ? renderStoryText(line.text, playerName) : '';
  const typing = shown < lineText.length;

  // 原生模态：隔离背景焦点，Esc 不直接关闭（剧情需走完或跳过）。
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    advanceRef.current?.focus({ preventScroll: true });
    return () => dialog.close();
  }, []);

  // 逐字显示；减少动态或快进时整句直接出现。
  useLayoutEffect(() => {
    setShown(reduced || mode === 'fast' ? lineText.length : 0);
  }, [line, lineText.length, reduced, mode]);
  useEffect(() => {
    if (!typing) return;
    const timer = setTimeout(() => setShown((n) => Math.min(lineText.length, n + 1)), 1000 / CHARS_PER_SECOND);
    return () => clearTimeout(timer);
  }, [shown, typing, lineText.length]);

  useEffect(() => {
    if (frame.ending === null || finished.current) return;
    finished.current = true;
    onFinish(frame.ending);
  }, [frame.ending, onFinish]);

  const next = useCallback(() => {
    if (frame.choices || frame.ending !== null) return;
    if (typing) { setShown(lineText.length); return; }
    setFrame((f) => advanceStory(script, f));
  }, [frame.choices, frame.ending, typing, lineText.length, script]);

  const choose = (index: number) => {
    setFrame((f) => advanceStory(script, f, index));
    advanceRef.current?.focus({ preventScroll: true });
  };

  // 自动 / 快进：台词显示完后定时推进，遇到选项停下并回到手动。
  useEffect(() => {
    if (mode === 'manual' || logOpen || confirmSkip || frame.ending !== null) return;
    if (frame.choices) { setMode('manual'); return; }
    if (typing) return;
    const wait = mode === 'fast' ? FAST_STEP_MS : AUTO_BASE_MS + lineText.length * AUTO_PER_CHAR_MS;
    const timer = setTimeout(() => setFrame((f) => advanceStory(script, f)), wait);
    return () => clearTimeout(timer);
  }, [mode, typing, frame, lineText.length, logOpen, confirmSkip, script]);

  const skip = () => {
    setConfirmSkip(false);
    setMode('manual');
    setFrame((f) => skipStory(script, f));
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      if (logOpen) setLogOpen(false);
      else if (confirmSkip) setConfirmSkip(false);
      else if (mode !== 'manual') setMode('manual');
      return;
    }
    if (logOpen || confirmSkip) return;
    if (frame.choices && /^[1-4]$/.test(event.key)) {
      const index = Number(event.key) - 1;
      if (index < frame.choices.length) { event.preventDefault(); choose(index); }
      return;
    }
    if ((event.key === ' ' || event.key === 'Enter') && event.target === event.currentTarget) {
      event.preventDefault();
      next();
    }
  };

  const speakerId = line?.who ?? null;
  const scene = frame.scene ? script.scenes[frame.scene] : null;
  const speaker = describeSpeaker(script, speakerId, profile);

  return createPortal(
    <dialog
      ref={dialogRef}
      className="story"
      aria-label={script.title}
      onCancel={(event) => event.preventDefault()}
      onKeyDown={onKeyDown}
    >
      <div className="story-stage" data-mode={mode}>
        {scene && (
          <picture className="story-backdrop" key={scene.image}>
            {scene.portraitImage && <source media="(orientation: portrait)" srcSet={scene.portraitImage} />}
            <img src={scene.image} alt="" />
          </picture>
        )}
        <div className="story-veil" aria-hidden="true" />

        <header className="story-top">
          <p className="story-title">
            <span>{script.title}</span>
            {scene && <small>{scene.name}</small>}
          </p>
          <div className="story-controls" role="toolbar" aria-label="剧情操作">
            <button type="button" onClick={() => setLogOpen(true)} disabled={!frame.log.length}>回看</button>
            <button type="button" aria-pressed={mode === 'auto'} onClick={() => setMode((m) => (m === 'auto' ? 'manual' : 'auto'))}>自动</button>
            <button type="button" aria-pressed={mode === 'fast'} onClick={() => setMode((m) => (m === 'fast' ? 'manual' : 'fast'))}>快进</button>
            <button type="button" onClick={() => setConfirmSkip(true)} disabled={!!frame.choices || frame.ending !== null}>跳过</button>
          </div>
        </header>

        <div className="story-cast" aria-hidden="true">
          {STORY_SLOTS.map((slot) => {
            const actor = frame.slots[slot];
            if (!actor) return <div key={slot} className="story-actor is-empty" data-slot={slot} />;
            const character = script.characters[actor.character];
            const src = character.portraits[actor.expression] ?? character.portraits.default;
            const active = speakerId === actor.character || (!speakerId && !frame.choices);
            return (
              <figure key={slot} className="story-actor" data-slot={slot} data-active={active || undefined}>
                <div className="story-actor-frame"><img key={src} src={src} alt="" /><span /></div>
                <figcaption>{character.name}</figcaption>
              </figure>
            );
          })}
        </div>

        {frame.choices && (
          <nav className="story-choices" aria-label="请选择">
            {frame.choices.map((option, index) => (
              <button key={option.goto + index} type="button" className="story-choice" onClick={() => choose(index)}>
                <span aria-hidden="true">{['一', '二', '三', '四'][index]}</span>
                {renderStoryText(option.text, playerName)}
              </button>
            ))}
          </nav>
        )}

        <section className="story-box" data-narration={speakerId === 'narrator' || undefined}>
          {speaker && (
            <header className="story-speaker">
              {speaker.avatar && <img className="story-speaker-avatar" src={speaker.avatar} alt="" />}
              <h2>{speaker.name}</h2>
              {speaker.title && <p>{speaker.title}</p>}
            </header>
          )}
          <button
            ref={advanceRef}
            type="button"
            className="story-line"
            onClick={next}
            aria-label={frame.choices ? '请在上方选择' : typing ? '显示整句' : '继续'}
          >
            <span aria-live="polite">{lineText.slice(0, shown)}</span>
            {!typing && !frame.choices && frame.ending === null && <i className="story-next" aria-hidden="true" />}
          </button>
          <p className="story-hint" aria-hidden="true">
            {frame.choices ? '按 1–4 选择' : mode === 'auto' ? '自动播放中 · Esc 停止' : mode === 'fast' ? '快进中 · Esc 停止' : '点击 / 空格继续'}
          </p>
        </section>

        {logOpen && <StoryLog script={script} log={frame.log} profile={profile} onClose={() => setLogOpen(false)} />}

        {confirmSkip && (
          <div className="story-confirm" role="alertdialog" aria-modal="true" aria-labelledby="story-skip-title">
            <div>
              <h3 id="story-skip-title">跳过这段剧情？</h3>
              <p>将快进到下一个抉择{frame.choices ? '' : '或结尾'}，抉择仍需你亲自做出。</p>
              <div className="story-confirm-actions">
                <button type="button" className="is-primary" onClick={skip} autoFocus>跳过</button>
                <button type="button" onClick={() => setConfirmSkip(false)}>继续观看</button>
              </div>
            </div>
          </div>
        )}
      </div>
    </dialog>,
    document.body,
  );
}

function describeSpeaker(script: StoryScript, who: string | null, profile: PlayerProfile | null) {
  if (!who || who === 'narrator') return null;
  if (who === STORY_PLAYER)
    return {
      name: profile ? profile.displayName : '无名散修',
      title: profile ? `#${profile.playerNo}` : undefined,
      avatar: profile ? playerAvatarPath(profile.avatarId) : undefined,
    };
  const character = script.characters[who];
  return { name: character.name, title: character.title, avatar: undefined };
}

function StoryLog({ script, log, profile, onClose }: {
  script: StoryScript; log: readonly StoryLine[]; profile: PlayerProfile | null; onClose: () => void;
}) {
  const listRef = useRef<HTMLOListElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    closeRef.current?.focus({ preventScroll: true });
    listRef.current?.lastElementChild?.scrollIntoView({ block: 'end' });
  }, []);
  const name = profile?.displayName ?? '无名散修';
  return (
    <div className="story-log" role="dialog" aria-modal="true" aria-label="剧情回看">
      <header>
        <h3>回看</h3>
        <button ref={closeRef} type="button" onClick={onClose}>返回</button>
      </header>
      <ol ref={listRef}>
        {log.map((line, index) => {
          const who = line.who === 'narrator' ? null : line.who === STORY_PLAYER ? name : script.characters[line.who]?.name;
          return (
            <li key={index} data-narration={!who || undefined} data-player={line.who === STORY_PLAYER || undefined}>
              {who && <strong>{who}</strong>}
              <span>{renderStoryText(line.text, name)}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
