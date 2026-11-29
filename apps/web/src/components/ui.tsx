/** 兼容旧展示入口；新页面直接使用 components/game。图标保留原有加载失败容错。 */
import { useState, type ReactNode } from 'react';
import { ScrollCard, SealButton, ScrollModal, JadeProgressBar } from './game';
export const Card = ScrollCard;
export const Modal = ScrollModal;
export function ActionButton({
  variant = 'primary',
  ...props
}: {
  variant?: 'primary' | 'secondary' | 'ghost';
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <SealButton
      {...props}
      variant={variant === 'primary' ? 'gold' : variant === 'secondary' ? 'jade' : 'ink'}
    />
  );
}
export function ProgressBar({
  warn = false,
  ...props
}: {
  ratio: number;
  warn?: boolean;
  label?: string;
  valueText?: string;
  className?: string;
}) {
  return <JadeProgressBar {...props} variant={warn ? 'cinnabar' : 'jade'} />;
}
/** 顶部紧凑状态项 */
export function StatChip({
  label,
  value,
  warn = false,
}: {
  label: string;
  value: string;
  warn?: boolean;
}) {
  return (
    <div className="flex flex-col items-center leading-tight">
      <span className="text-[10px] text-[var(--text-secondary)]">{label}</span>
      <span
        className={`tabular-nums text-sm font-medium ${warn ? 'text-[var(--accent-cinnabar)]' : ''}`}
      >
        {value}
      </span>
    </div>
  );
}

/** 资产图：加载失败时回退为极简字符占位，不破坏布局 */
export function AssetImage({
  src,
  alt,
  className = '',
  fallback,
}: {
  src: string;
  alt: string;
  className?: string;
  fallback?: string;
}) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <div
        className={`flex items-center justify-center rounded-full bg-[var(--border-subtle)] text-[var(--text-secondary)] ${className}`}
        aria-label={alt}
      >
        {fallback ?? ''}
      </div>
    );
  }
  return <img src={src} alt={alt} className={className} onError={() => setFailed(true)} />;
}

/** 通用图标：夜间模式可为线描图标叠加 invert（ART_SPEC：slot_*.png 等预留） */
export function Icon({
  src,
  alt,
  className = '',
  darkInvert = false,
  fallback,
}: {
  src: string;
  alt: string;
  className?: string;
  darkInvert?: boolean;
  fallback?: string;
}) {
  return (
    <AssetImage
      src={src}
      alt={alt}
      fallback={fallback}
      className={`${darkInvert ? 'dark:invert dark:opacity-50' : ''} ${className}`}
    />
  );
}
