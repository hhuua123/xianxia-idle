/** 系统界面的小部件：提交钩子、徽记、货币条与纹样。 */
import { useCallback, useState, type ReactNode } from 'react';
import { getSystemState, type SystemCommand } from '@xianxia/shared';
import { settledLocalAction, useGameStore } from '../../stores/gameStore';
import { floatText } from '../game';
import { POOL_GLYPH, SUBSYSTEM_GLYPH, systemArt } from '../../lib/systemPresentation';

/** 提交系统操作：本地立即结算，联机则等待权威回执；结果统一以浮字与提示呈现。 */
export function useSystemSubmit() {
  const action = useGameStore((s) => s.systemAction);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ text: string; ok: boolean } | null>(null);
  const submit = useCallback(async (command: SystemCommand, quiet = false) => {
    setBusy(true);
    try {
      const result = await settledLocalAction(action(command));
      // 成功已有浮字，提示条只承载失败原因与联机等待。
      setNotice(result.pending ? { text: '已呈报天机，等待回应…', ok: true } : result.ok ? null : { text: result.message, ok: false });
      if (result.ok && !quiet) floatText(result.message, 'gold');
      return result;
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
  const art = systemArt(COIN_ART[kind] ?? kind);
  return art ? <img className="sys-coin-art" src={art} alt="" aria-hidden="true" /> : <i aria-hidden="true" />;
}

/** 整页纹样素材：交付后以 CSS 变量覆盖内置矢量纹样。 */
export function systemArtVars(): Record<string, string> {
  const vars: Record<string, string> = {};
  const map: Record<string, string> = {
    backdrop: '--sys-art-backdrop', panelFrame: '--sys-art-frame', cornerOrnament: '--sys-cloud',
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
