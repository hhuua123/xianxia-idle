import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import './game-select.css';

export interface GameOption {
  value: string | number;
  label: string;
  icon?: string;
  disabled?: boolean;
}
interface GameSelectProps {
  'aria-label': string;
  id?: string;
  value: string | number;
  options: readonly GameOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
  /** 地图和页码已经绘有题签，只叠加点击区。 */
  overlay?: boolean;
}

/** 焦点始终留在题签上。列表跟随题签，在卷轴弹窗中也不受滚动区域裁切。 */
export function GameSelect({
  id,
  'aria-label': label,
  value,
  options,
  onChange,
  disabled,
  overlay,
}: GameSelectProps) {
  const uid = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [cursor, setCursor] = useState<number | null>(null);
  const search = useRef({ text: '', time: 0 });
  const selected = options.findIndex((o) => String(o.value) === String(value));
  const enabled = options.flatMap((option, i) => (option.disabled ? [] : [i]));
  const off = disabled || !enabled.length;
  const open = cursor !== null && !off;
  const active =
    cursor !== null && enabled.includes(cursor) ? cursor : enabled.includes(selected) ? selected : enabled[0];
  const current = options[selected];

  function close() {
    setCursor(null);
    search.current.text = '';
  }
  function choose(index: number) {
    const choice = options[index];
    if (!choice || choice.disabled || trigger.current?.matches(':disabled')) return;
    close();
    trigger.current?.focus({ preventScroll: true });
    if (index !== selected) onChange(String(choice.value));
  }
  useLayoutEffect(() => {
    if (!open) return;
    const anchor = trigger.current!;
    const menu = list.current!;
    if (typeof menu.showPopover === 'function' && !menu.matches(':popover-open')) menu.showPopover();
    function place() {
      const rect = anchor.getBoundingClientRect();
      if (rect.bottom <= 0 || rect.top >= innerHeight || !rect.width) {
        close();
        return;
      }
      const edge = 9;
      const width = Math.min(innerWidth - edge * 2, Math.max(218, rect.width));
      const above = rect.top - edge - 5;
      const below = innerHeight - rect.bottom - edge - 5;
      const up = below < Math.min(menu.scrollHeight + 4, 284) && above > below;
      const height = Math.max(0, Math.min(354, up ? above : below));
      Object.assign(menu.style, {
        width: width + 'px',
        maxHeight: height + 'px',
        left: Math.max(edge, Math.min(rect.left, innerWidth - width - edge)) + 'px',
        top: up ? 'auto' : rect.bottom + 5 + 'px',
        bottom: up ? innerHeight - rect.top + 5 + 'px' : 'auto',
      });
    }
    function follow(event: Event) {
      if (event.target instanceof Node && event.target.contains(anchor)) place();
    }
    function outside(event: Event) {
      if (!menu.contains(event.target as Node) && !anchor.contains(event.target as Node)) close();
    }
    place();
    window.addEventListener('resize', place);
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('scroll', follow, true);
    return () => {
      window.removeEventListener('resize', place);
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('scroll', follow, true);
    };
  }, [open, options.length]);

  useLayoutEffect(() => {
    // 只滚动选项，不让外层卷轴随当前项跳动。
    const menu = list.current;
    const item = menu?.children[active];
    if (!open || !menu || !item) return;
    const bounds = menu.getBoundingClientRect();
    const row = item.getBoundingClientRect();
    if (row.top < bounds.top + 8) menu.scrollTop += row.top - bounds.top - 8;
    else if (row.bottom > bounds.bottom - 8) menu.scrollTop += row.bottom - bounds.bottom + 8;
  }, [open, active]);

  function keyDown(e: KeyboardEvent<HTMLButtonElement>) {
    if (e.nativeEvent.isComposing || e.ctrlKey || e.metaKey || off) return;
    const pos = enabled.indexOf(active);
    switch (e.key) {
      case 'Escape':
        if (!open) return;
        close();
        break;
      case 'Tab':
        close();
        return;
      case 'Enter':
      case ' ':
        if (!e.repeat) open ? choose(active) : setCursor(active);
        break;
      case 'ArrowDown':
      case 'ArrowUp': {
        const step = e.key === 'ArrowDown' ? 1 : -1;
        setCursor(open ? enabled[(pos + step + enabled.length) % enabled.length] : active);
        break;
      }
      case 'Home':
        setCursor(enabled[0]);
        break;
      case 'End':
        setCursor(enabled[enabled.length - 1]);
        break;
      default: {
        if (e.key.length !== 1 || e.altKey) return;
        const now = performance.now();
        const text = (now - search.current.time < 700 ? search.current.text : '') + e.key.toLowerCase();
        search.current = { text, time: now };
        const found = enabled.find((i) => options[i].label.toLowerCase().startsWith(text));
        if (found !== undefined) setCursor(found);
      }
    }
    e.preventDefault();
    e.stopPropagation();
  }
  const host = open && (trigger.current?.closest('dialog[open]') ?? document.body);
  return (
    <>
      <button
        ref={trigger}
        id={id}
        type="button"
        role="combobox"
        aria-label={label}
        aria-expanded={open}
        aria-controls={open ? uid : undefined}
        aria-activedescendant={open ? uid + '-' + active : undefined}
        className={overlay ? 'game-select game-select--overlay' : 'game-select'}
        disabled={off}
        data-value={value}
        onBlur={close}
        onKeyDown={keyDown}
        onClick={(event) => {
          event.currentTarget.focus({ preventScroll: true });
          if (open) close();
          else setCursor(active);
        }}
      >
        {!overlay && (
          <>
            {current?.icon && <img alt="" src={current.icon} />}
            <span>{current?.label ?? label}</span>
            <svg aria-hidden="true" viewBox="0 0 22 22" width="21" height="21">
              <path d="M11 1 21 11 11 21 1 11Z" fill="#17423d" stroke="#c7a462" />
              <path d="m5 9 6 2 6-2-6 7Z" fill="#ffe2a2" />
              <path d="m11 5 2 2-2 2-2-2Z" fill="#d5ab65" />
            </svg>
          </>
        )}
      </button>
      {host &&
        createPortal(
          <div
            ref={list}
            role="listbox"
            id={uid}
            popover="manual"
            aria-label={label + '选项'}
            className="game-options"
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
          >
            {options.map((option, i) => (
              <div
                key={option.value}
                role="option"
                id={uid + '-' + i}
                data-value={option.value}
                aria-disabled={option.disabled}
                aria-selected={i === selected}
                data-cursor={active === i}
                onClick={() => choose(i)}
              >
                {option.icon && <img src={option.icon} alt="" />}
                <span>{option.label}</span>
              </div>
            ))}
          </div>,
          host,
        )}
    </>
  );
}
