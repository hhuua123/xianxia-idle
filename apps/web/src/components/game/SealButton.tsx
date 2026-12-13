import { GameButton } from './GameButton';
import type { Ref, ButtonHTMLAttributes } from 'react';
export type SealTone = 'gold' | 'cinnabar' | 'jade' | 'ink';
export interface SealButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: SealTone;
  ref?: Ref<HTMLButtonElement>;
}
export function SealButton({
  variant = 'jade',
  className = '',
  children,
  type = 'button',
  ...props
}: SealButtonProps) {
  return (
    <GameButton skin="custom"
      {...props}
      type={type}
      data-variant={variant}
      className={`seal-button seal-${variant} active:scale-95 ${className}`}
    >
      <span className="seal-button-label">{children}</span>
    </GameButton>
  );
}
