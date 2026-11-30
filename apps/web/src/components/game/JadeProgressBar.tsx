import { useId } from 'react';
export interface JadeProgressBarProps {
  ratio: number;
  variant?: 'jade' | 'cinnabar' | 'gold';
  label?: string;
  valueText?: string;
  valueTitle?: string;
  className?: string;
}
export function JadeProgressBar({
  ratio,
  variant = 'jade',
  label,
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
          <span id={id}>{label}</span>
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
        <div className="jade-progress-fill" style={{ width: `${value * 100}%` }}>
          {value > 0 && <span className="jade-progress-tip" />}
        </div>
      </div>
    </div>
  );
}
