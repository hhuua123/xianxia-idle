import { GameInput } from '../game/GameFields';
import { GameButton } from '../game/GameButton';
/** 系统界面的小部件：提交钩子、徽记、货币条与纹样。 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { getSystemState, type SystemCommand } from '@xianxia/shared';
import { confirmProgressionAction } from '../../services/confirmedProgression';
import { useGameStore } from '../../stores/gameStore';
import { floatText } from '../game';
import { POOL_GLYPH, SUBSYSTEM_GLYPH, systemArt } from '../../lib/systemPresentation';

/** 只呈现该请求已确认的结果，抽奖由翻牌展示。 */
export function useSystemSubmit() {
  const action = useGameStore((s) => s.systemAction);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ text: string; ok: boolean } | null>(null);
  const submit = useCallback(async (command: SystemCommand, quiet = false) => {
    setBusy(true);
    try {
      setNotice(null);
      const { feedback, response } = await confirmProgressionAction(() => action(command));
      const receipt = response?.actionResults.at(-1);
      if (!feedback.ok) setNotice({ text: feedback.message, ok: false });
      else if (!quiet && ['claim','recycle','shop','activityChest'].includes(command.type) && receipt && typeof receipt === 'object'
        && 'message' in receipt && typeof receipt.message === 'string') floatText(receipt.message, 'gold');
      // A later snapshot may contain a draw made on another device.
      const draw = response?.state.system?.lastDraw;
      if (command.type === 'draw' && feedback.ok && response && draw &&
          response.qiActionCommit?.version === response.version && draw.poolId === command.pool &&
          draw.results.length === command.count && receipt && typeof receipt === 'object' &&
          'command' in receipt && receipt.command === 'draw' && 'draw' in receipt && Array.isArray(receipt.draw))
        return { ...feedback, draw };
      return { ...feedback, draw: null };
    } finally {
      setBusy(false);
    }
  }, [action]);
  const clearNotice = useCallback(() => setNotice(null), []);
  return { submit, busy, notice, clearNotice };
}

export function useSystem() {
  const player = useGameStore((s) => s.player);
  return { player, sys: getSystemState(player) };
}

/** 子系统徽记：有素材用素材，无素材用字符印。 */
export function Emblem({ id, tier, size = 'md', locked }: { id: string; tier?: string; size?: 'sm' | 'md' | 'lg'; locked?: boolean }) {
  const art = systemArt(`emblem_${id}`);
  return (
    <span className={`sys-emblem is-${size}${locked ? ' is-locked' : ''}`} data-tier={tier ?? 'none'} aria-hidden="true">
      <span className="sys-emblem-ring" />
      {art ? <img src={art} alt="" /> : <span className="sys-emblem-glyph">{SUBSYSTEM_GLYPH[id] ?? '玄'}</span>}
    </span>
  );
}

export function PoolSeal({ id, size = 'md' }: { id: string; size?: 'md' | 'lg' }) {
  const key = `pool${id[0].toUpperCase()}${id.slice(1)}`;
  const art = systemArt(key);
  return (
    <span className={`sys-pool-seal is-${id} is-${size}`} aria-hidden="true">
      {art ? <img src={art} alt="" /> : <span>{POOL_GLYPH[id] ?? '?'}</span>}
    </span>
  );
}

const COIN_ART: Record<string, string> = {
  gold: 'currencyGold', cyan: 'currencyCyan', red: 'currencyRed', exp: 'systemExp', task: 'taskPoint',
  card: 'claimCard', bloodChest: 'bloodChest', artifactChest: 'artifactChest',
};
/** 货币 / 道具小图标：有素材用素材，无素材用渐变灵珠。 */
export function CoinIcon({ kind }: { kind: string }) {
  const art = kind === 'fate' ? '/assets/ui/stat_fate.png'
    : kind === 'spiritStone' ? '/assets/lobby_v2/icons/stat_spirit_stone.png'
    : systemArt(COIN_ART[kind] ?? kind);
  return art ? <img className="sys-coin-art" src={art} alt="" aria-hidden="true" /> : <i aria-hidden="true" />;
}

/** 整页纹样素材：交付后以 CSS 变量覆盖内置矢量纹样。 */
export function systemArtVars(): Record<string, string> {
  const vars: Record<string, string> = {};
  const map: Record<string, string> = {
    cornerOrnament: '--sys-cloud',
    cardBack: '--sys-art-cardback', fragment: '--sys-art-fragment',
  };
  for (const [key, cssVar] of Object.entries(map)) {
    const art = systemArt(key);
    if (art) vars[cssVar] = `url("${art}")`;
  }
  return vars;
}

export function Coin({ kind, value, label }: { kind: string; value: number; label: string }) {
  return (
    <span className={`sys-coin is-${kind}`} title={label}>
      <CoinIcon kind={kind} />
      <span className="sr-only">{label}</span>
      <b>{value.toLocaleString('zh-CN')}</b>
    </span>
  );
}

/** 回纹分隔线（纯装饰）。 */
export function FretRule({ children }: { children?: ReactNode }) {
  return (
    <div className="sys-fret" role="presentation">
      <span />
      {children && <em>{children}</em>}
      <span />
    </div>
  );
}

/** 小精灵造型：素材未到时的内置矢量形象。 */
export function SpriteFigure({ talking = false }: { talking?: boolean }) {
  const art = systemArt(talking ? 'spriteTalk' : 'sprite') ?? systemArt('sprite');
  if (art) return <img className="sys-sprite-art" src={art} alt="" />;
  return (
    <svg className="sys-sprite-svg" viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <radialGradient id="sysSpriteCore" cx="50%" cy="42%" r="55%">
          <stop offset="0%" stopColor="#fffbe8" />
          <stop offset="45%" stopColor="#ffe6a3" />
          <stop offset="100%" stopColor="#e2a948" stopOpacity="0.15" />
        </radialGradient>
        <linearGradient id="sysSpriteWing" x1="0" x2="1">
          <stop offset="0%" stopColor="#9fe6da" stopOpacity="0.9" />
          <stop offset="100%" stopColor="#5cb8c9" stopOpacity="0.15" />
        </linearGradient>
      </defs>
      <path className="sys-sprite-wing is-left" d="M22 30 C8 22 6 38 18 38 C10 44 20 48 26 38 Z" fill="url(#sysSpriteWing)" />
      <path className="sys-sprite-wing is-right" d="M42 30 C56 22 58 38 46 38 C54 44 44 48 38 38 Z" fill="url(#sysSpriteWing)" />
      <circle cx="32" cy="32" r="18" fill="url(#sysSpriteCore)" />
      <circle cx="32" cy="30" r="11" fill="#fff6dc" />
      <path d="M32 12 C30 18 34 18 32 22" stroke="#ffd36b" strokeWidth="2" fill="none" strokeLinecap="round" />
      <circle cx="27.5" cy="30" r="1.8" fill="#2b2a3f" />
      <circle cx="36.5" cy="30" r="1.8" fill="#2b2a3f" />
      {talking ? <ellipse cx="32" cy="35.5" rx="2.2" ry="1.8" fill="#c8574a" /> : <path d="M29.5 35 Q32 37 34.5 35" stroke="#c8574a" strokeWidth="1.4" fill="none" strokeLinecap="round" />}
      <circle cx="25" cy="33.5" r="1.6" fill="#f4a59a" opacity="0.7" />
      <circle cx="39" cy="33.5" r="1.6" fill="#f4a59a" opacity="0.7" />
      <path d="M32 45 l1.6 3.4 3.6.4 -2.7 2.4 .8 3.6 -3.3 -1.9 -3.3 1.9 .8 -3.6 -2.7 -2.4 3.6 -.4z" fill="#ffd36b" opacity="0.85" />
    </svg>
  );
}

/**
 * 数量选择器：两侧玉扣加减（长按连发并逐渐加速），中间鎏金数牌可直接输入，下方灵脉滑轨拖动。
 * 取值始终夹在 [min, max]；max < min 时整体禁用。
 */
export function Stepper({ value, onChange, min = 1, max, label, disabled }: {
  value: number; onChange: (n: number) => void; min?: number; max: number; label: string; disabled?: boolean;
}) {
  const off = disabled || max < min;
  const clamp = useCallback((n: number) => Math.min(Math.max(min, Math.floor(n) || min), Math.max(min, max)), [min, max]);
  const [draft, setDraft] = useState<string | null>(null);
  const live = useRef(value);
  live.current = value;
  const timer = useRef<number | null>(null);
  const stop = useCallback(() => { if (timer.current !== null) { window.clearTimeout(timer.current); timer.current = null; } }, []);
  useEffect(() => stop, [stop]);
  const start = (dir: 1 | -1) => {
    if (off) return;
    setDraft(null);
    let ticks = 0;
    const step = () => {
      const size = ticks < 8 ? 1 : ticks < 20 ? Math.max(1, Math.ceil(max / 100)) : Math.max(1, Math.ceil(max / 25));
      const next = clamp(live.current + dir * size);
      onChange(next);
      live.current = next;
      ticks++;
      if ((dir > 0 && next >= max) || (dir < 0 && next <= min)) return stop();
      timer.current = window.setTimeout(step, ticks === 1 ? 380 : ticks < 8 ? 110 : 60);
    };
    step();
  };
  const pct = max > min ? ((value - min) / (max - min)) * 100 : 100;
  return (
    <div className={`sys-stepper${off ? ' is-off' : ''}`} role="group" aria-label={label}>
      <div className="sys-stepper-row">
        <GameButton skin="custom" type="button" className="sys-stepper-btn is-minus" aria-label="减少" disabled={off || value <= min}
          onPointerDown={(e) => { e.preventDefault(); start(-1); }} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onChange(clamp(value - 1)); } }}>
          <span aria-hidden="true" />
        </GameButton>
        <label className="sys-stepper-plaque">
          <span className="sr-only">{label}</span>
          <GameInput type="text" inputMode="numeric" disabled={off} value={draft ?? String(value)}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => setDraft(e.target.value.replace(/[^0-9]/g, ''))}
            onBlur={() => { if (draft !== null) onChange(clamp(Number(draft))); setDraft(null); }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
              else if (e.key === 'ArrowUp') { e.preventDefault(); onChange(clamp(value + 1)); }
              else if (e.key === 'ArrowDown') { e.preventDefault(); onChange(clamp(value - 1)); }
            }} />
        </label>
        <GameButton skin="custom" type="button" className="sys-stepper-btn is-plus" aria-label="增加" disabled={off || value >= max}
          onPointerDown={(e) => { e.preventDefault(); start(1); }} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onChange(clamp(value + 1)); } }}>
          <span aria-hidden="true" />
        </GameButton>
      </div>
      <div className="sys-stepper-vein" style={{ ['--pct' as string]: `${pct}%` }}>
        <GameInput type="range" min={min} max={Math.max(min, max)} value={Math.min(value, Math.max(min, max))} disabled={off || max <= min}
          aria-label={`${label}滑轨`} onChange={(e) => { setDraft(null); onChange(clamp(Number(e.target.value))); }} />
        <span className="sys-stepper-ends" aria-hidden="true"><i>{min}</i><i>{Math.max(min, max).toLocaleString('zh-CN')}</i></span>
      </div>
    </div>
  );
}
