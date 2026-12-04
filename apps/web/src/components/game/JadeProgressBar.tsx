import { useId, type ReactNode } from 'react';
export interface JadeProgressBarProps {
  ratio: number;
  trackText?: string;
  variant?: 'jade' | 'cinnabar' | 'gold';
  label?: string;
  labelPrefix?: ReactNode;
  valueText?: string;
  valueTitle?: string;
  className?: string;
}
export function JadeProgressBar({
  ratio,
  trackText,
  variant = 'jade',
  label,
  labelPrefix,
  valueText,
  valueTitle,
  className = '',
}: JadeProgressBarProps) {
  const id = useId(),
    value = Number.isFinite(ratio) ? Math.max(0, Math.min(1, ratio)) : 0;
  return (
    <div className={`jade-progress tone-${variant} ${className}`}>
      {(label || valueText) && (
        <div className="jade-progress-caption">
          <span id={id} className={labelPrefix ? "jade-progress-label" : undefined}>{labelPrefix}<span>{label}</span></span>
          <span title={valueTitle}>{valueText}</span>
        </div>
      )}
      <div
        title={valueTitle}
        className="jade-progress-track"
        role="progressbar"
        aria-label={label || '进度'}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(value * 100)}
        aria-valuetext={valueText}
      >
        {trackText && <span className="jade-progress-track-text">{trackText}</span>}
        <div className="jade-progress-fill" style={{ width: `${value * 100}%` }}>
          {value > 0 && <span className="jade-progress-tip" />}
        </div>
      </div>
    </div>
  );
}
