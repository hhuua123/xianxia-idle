import type { ComponentPropsWithRef } from 'react';
import { GameInput } from './GameInput';
import './game-button.css';

export type ButtonSkin = 'primary' | 'secondary' | 'danger' | 'tab' | 'icon' | 'link' | 'custom';
export interface GameButtonProps extends ComponentPropsWithRef<'button'> {
  /** custom 保留场景专有的绘制方式，例如地图节点和器型格。 */
  skin?: ButtonSkin;
  busy?: boolean;
  /** 沿用场景规定的尺寸与排版，只绘制按钮表面。 */
  fit?: boolean;
}
export function GameButton({
  skin = 'secondary',
  className = '',
  type = 'button',
  busy,
  fit,
  disabled,
  ...props
}: GameButtonProps) {
  return (
    <button
      {...props}
      type={type}
      disabled={disabled || busy}
      aria-busy={busy || props['aria-busy']}
      className={`game-btn game-btn--${skin} ${fit ? 'game-btn--fit ' : ''}${className}`}
    />
  );
}

interface StepperProps {
  name: string;
  value: number;
  min?: number;
  max: number;
  change: (value: number) => void;
  compact?: boolean;
}
export function GameStepper({ name, value, min = 1, max, change, compact = false }: StepperProps) {
  return (
    <div className="game-stepper" data-compact={compact} role="group" aria-label={name}>
      {!compact && <span>{name}</span>}
      <GameButton
        skin="icon"
        aria-label={'减少' + name}
        disabled={value <= min}
        onClick={() => change(value - 1)}
      >
        −
      </GameButton>
      <b>{value}</b>
      <GameButton
        skin="icon"
        aria-label={'增加' + name}
        disabled={value >= max}
        onClick={() => change(value + 1)}
      >
        +
      </GameButton>
      {!compact && (
        <>
          <GameInput
            type="range"
            aria-label={name}
            min={min}
            max={max}
            value={value}
            onChange={(e) => change(+e.target.value)}
          />
          <GameButton onClick={() => change(max)}>最大</GameButton>
        </>
      )}
    </div>
  );
}
