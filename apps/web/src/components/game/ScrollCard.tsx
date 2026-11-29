import type { HTMLAttributes } from 'react';
export type ScrollTone = 'default' | 'jade' | 'gold' | 'cinnabar';
export interface ScrollCardProps extends HTMLAttributes<HTMLElement> {
  variant?: ScrollTone;
}
/** 双描边与回纹均为装饰；children 保持原有语义与键盘顺序。 */
export function ScrollCard({
  variant = 'default',
  className = '',
  children,
  ...props
}: ScrollCardProps) {
  return (
    <section
      {...props}
      data-variant={variant}
      className={`scroll-card tone-${variant} ${className}`}
    >
      {['tl', 'tr', 'bl', 'br'].map((corner) => (
        <svg
          key={corner}
          aria-hidden="true"
          focusable="false"
          viewBox="0 0 24 24"
          className={`scroll-corner corner-${corner}`}
          fill="none"
        >
          <path d="M1 23V1h22M5 17V5h12v5h-7v7H5" stroke="currentColor" strokeWidth="1" />
        </svg>
      ))}
      {children}
    </section>
  );
}
