import { GameButton } from './GameButton';
import { createContext, useContext, type ButtonHTMLAttributes, type Ref } from 'react';
import './game-back.css';

export const TabBackContext = createContext<{ label: string; back: () => void } | null>(null);

interface GameBackButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  ref?: Ref<HTMLButtonElement>;
  label?: string;
}

export function GameBackButton({
  label = '返回大厅',
  className = '',
  ...props
}: GameBackButtonProps) {
  const previous = useContext(TabBackContext);
  const parent = label === '返回大厅' ? previous : null;
  return (
    <GameButton skin="custom" {...props} onClick={parent?.back ?? props.onClick} type="button" className={`game-back active:scale-95 ${className}`}>
      <svg width="21" height="21" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M9 5.5 3 11l6 5.5M3 11h11.5c3.5 0 5.5 1.7 5.5 4.1 0 1.5-.8 2.8-2.6 3.7"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="m6 11 3-2.2M20.5 7.5v3m-1.5-1.5h3"
          stroke="currentColor"
          strokeOpacity=".6"
          strokeWidth="1"
          strokeLinecap="round"
        />
      </svg>
      {parent?.label ?? label}
    </GameButton>
  );
}
