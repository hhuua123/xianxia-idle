import type { ComponentPropsWithRef } from 'react';
import { GameButton } from './GameButton';
import { GameInput } from './GameInput';
export { GameInput };

type SelectProps = ComponentPropsWithRef<'select'> & { overlay?: boolean };
/** overlay 保留地图和翻页已有的可见标题，选择框仍负责焦点及选项列表。 */
export function GameSelect({ className = '', overlay = false, onKeyDown, ...props }: SelectProps) {
  return (
    <select
      {...props}
      onKeyDown={(event) => {
        // 让 Esc 先关闭选项列表，避免页面监听器同时返回大厅。
        if (
          event.key === 'Escape' &&
          CSS.supports('selector(select:open)') &&
          event.currentTarget.matches(':open')
        )
          event.stopPropagation();
        onKeyDown?.(event);
      }}
      className={`game-select ${overlay ? 'game-select--overlay ' : ''}${className}`}
    />
  );
}
type InputProps = ComponentPropsWithRef<'input'>;
export function GameSearch(props: Omit<InputProps, 'type'>) {
  return (
    <GameInput
      {...props}
      type="search"
      enterKeyHint="search"
      spellCheck={false}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && event.currentTarget.value) event.stopPropagation();
        props.onKeyDown?.(event);
      }}
    />
  );
}
export function GameChoice({
  type = 'checkbox',
  ...props
}: Omit<InputProps, 'type'> & { type?: 'radio' | 'checkbox' }) {
  return <GameInput {...props} type={type} />;
}

type QuantityProps = {
  label: string;
  id?: string;
  min?: number;
  max: number;
  disabled?: boolean;
} & (
  | { value: number; change: (n: number) => void; edit?: never }
  | { value: string; edit: (draft: string) => void; change?: never }
);

/** 数量型由组件限界。灵池提取等需要校验原始输入的场景使用字符串草稿。 */
export function GameQuantity({ label, id, min = 1, max, value, disabled, change, edit }: QuantityProps) {
  const n = Number(value);
  const clamp = (v: number) => Math.max(min, Math.min(max, Math.trunc(v)));
  const off = disabled || max < min;
  function update(raw: string) {
    if (edit) edit(raw);
    else change(clamp(Number(raw)));
  }
  return (
    <span className="game-quantity">
      <GameButton
        skin="icon"
        aria-label={'减少' + label}
        disabled={off || n <= min}
        onClick={() => update(String(clamp(n - 1)))}
      >
        −
      </GameButton>
      <GameInput
        id={id}
        type="number"
        inputMode="numeric"
        aria-label={label}
        value={value}
        disabled={off}
        step={1}
        min={min}
        max={max}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => update(e.currentTarget.value)}
      />
      <GameButton
        skin="icon"
        aria-label={'增加' + label}
        disabled={off || n >= max}
        onClick={() => update(String(clamp(n + 1)))}
      >
        ＋
      </GameButton>
    </span>
  );
}
