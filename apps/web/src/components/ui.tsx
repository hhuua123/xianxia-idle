/**
 * 通用 UI 组件（现代极简国风）：卡片 / 进度条 / 按钮 / 弹窗 / 资产图。
 * 全部基于 ART_SPEC 视觉 Token 的 CSS 变量，夜间模式自动适配。
 */

import { useEffect, useState, useRef, type ReactNode } from 'react';

/** 卡片：素笺白 + 淡绢灰细边 */
export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <section
      className={`rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 ${className}`}
    >
      {children}
    </section>
  );
}

/**
 * 进度条：数值一律 tabular-nums（ART_SPEC 排版规范）。
 * warn 为真时转朱砂色（寿元低于 15% 警示）。
 */
export function ProgressBar({
  ratio,
  warn = false,
  label,
  valueText,
  className = '',
}: {
  ratio: number;
  warn?: boolean;
  label?: string;
  valueText?: string;
  className?: string;
}) {
  const clamped = Math.max(0, Math.min(1, ratio));
  const barColor = warn ? 'var(--accent-cinnabar)' : 'var(--accent-jade)';
  return (
    <div className={`w-full ${className}`}>
      {(label !== undefined || valueText !== undefined) && (
        <div className="mb-1 flex items-baseline justify-between text-xs text-[var(--text-secondary)]">
          <span>{label}</span>
          <span className="tabular-nums text-[var(--text-primary)]">{valueText}</span>
        </div>
      )}
      <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--border-subtle)]">
        <div
          className="h-full rounded-full transition-[width] duration-500"
          style={{ width: `${clamped * 100}%`, backgroundColor: barColor }}
        />
      </div>
    </div>
  );
}

/** 主按钮（鎏金）/ 次按钮（青玉） */
export function ActionButton({
  children,
  onClick,
  disabled = false,
  variant = 'primary',
  className = '',
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  variant?: 'primary' | 'secondary' | 'ghost';
  className?: string;
}) {
  const variantClass =
    variant === 'primary'
      ? 'bg-[var(--accent-gold)] text-white hover:opacity-90'
      : variant === 'secondary'
        ? 'bg-[var(--accent-jade)] text-white hover:opacity-90'
        : 'border border-[var(--border-subtle)] text-[var(--text-primary)] hover:bg-[var(--bg-canvas)]';
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`rounded-lg px-4 py-2 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-40 ${variantClass} ${className}`}
    >
      {children}
    </button>
  );
}

/** 极简弹窗（渡劫仪式 / 测灵根结果）：dialog 语义 + Escape 关闭 */
export function Modal({
  open,
  title,
  children,
  onClose,
}: {
  open: boolean;
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%-32px)] max-w-md overflow-y-auto rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-6 text-[var(--text-primary)] backdrop:bg-black/40"
    >
      <h3 className="font-title mb-4 text-center text-lg font-semibold">{title}</h3>
      {open && children}
      <button
        type="button"
        onClick={onClose}
        className="mt-4 min-h-10 w-full rounded-lg border border-[var(--border-subtle)] text-sm"
      >
        关闭
      </button>
    </dialog>
  );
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
