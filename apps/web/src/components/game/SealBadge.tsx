import type { HTMLAttributes } from 'react';
export interface SealBadgeProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: 'jade' | 'gold' | 'cinnabar' | 'ink';
}
export function SealBadge({
  variant = 'jade',
  className = '',
  children,
  ...props
}: SealBadgeProps) {
  return (
    <span {...props} className={`seal-badge tone-${variant} ${className}`}>
      {children}
    </span>
  );
}
