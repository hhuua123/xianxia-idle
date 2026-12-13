import type { ComponentPropsWithRef } from 'react';
import './game-fields.css';
type InputProps = ComponentPropsWithRef<'input'>;
export function GameInput({ className = '', ...props }: InputProps) {
  return <input {...props} className={`game-input ${className}`} />;
}
