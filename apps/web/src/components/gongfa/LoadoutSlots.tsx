import { GameButton } from '../game/GameButton';
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { getSkillCapacity, getGongfa, type PlayerState, type UnitSnapshot } from '@xianxia/shared';

export function LoadoutSlots({
  player,
  highlighted,
  onSelect,
  reorder,
  status,
}: {
  player: PlayerState;
  highlighted?: number | null;
  onSelect?: (index: number, id: string | undefined) => void;
  reorder?: (from: number, to: number) => Promise<boolean>;
  status?: UnitSnapshot['gongfa'];
}) {
  const list = useRef<HTMLOListElement>(null);
  const pointer = useRef<{
    id: number; from: number; x: number; y: number; target: number | null;
    started: boolean; timer?: ReturnType<typeof setTimeout>;
  } | null>(null);
  const [drag, setDrag] = useState<{ from: number; to: number | null } | null>(null);
  const [keyboardMove, setKeyboardMove] = useState<{ id: string; to: number; direction: -1 | 1 } | null>(null);
  const ids = player.skills.activeSkillIds;
  useEffect(() => () => clearTimeout(pointer.current?.timer), []);
  useLayoutEffect(() => {
    if (!keyboardMove) return;
    const { id, to, direction } = keyboardMove;
    if (ids[to] === id) {
      const row = list.current?.querySelector(`[data-order-id="${CSS.escape(id)}"]`);
      const arrow = row?.querySelector<HTMLButtonElement>(`[data-direction="${direction}"]:enabled`)
        ?? row?.querySelector<HTMLButtonElement>('[data-direction]:enabled');
      arrow?.focus({ preventScroll: true });
    }
    setKeyboardMove(null);
  }, [ids, keyboardMove]);

  const finish = (event: PointerEvent<HTMLSpanElement>, drop: boolean) => {
    const gesture = pointer.current;
    if (!gesture || gesture.id !== event.pointerId) return;
    clearTimeout(gesture.timer);
    pointer.current = null;
    setDrag(null);
    if (drop && gesture.started && gesture.target !== null)
      void reorder?.(gesture.from, gesture.target);
  };

  const moveWithKeyboard = async (index: number, delta: -1 | 1) => {
    const id = ids[index];
    const to = index + delta;
    if (await reorder?.(index, to)) setKeyboardMove({ id, to, direction: delta });
  };

  return (
    <ol ref={list} className="gongfa-slots" aria-label="出战槽位">
      {Array.from({ length: getSkillCapacity(player).active }, (_, index) => {
        const id = ids[index];
        const name = id ? getGongfa(id)?.name : undefined;
        const evolved = id && getGongfa(id)?.evolution && player.skills.learned[id]?.manualTier === 'purple';
        const label = name ?? (onSelect ? '+ 配置招式' : '空位');
        const remaining = id && status ? (status.cooldowns[id] ?? 0) - status.opportunity : 0;
        return (
          <li key={id ?? `empty-${index}`} data-active={highlighted === index}
            data-order-slot={id ? index : undefined} data-order-id={id}
            data-drag-source={drag?.from === index} data-drop-target={drag?.to === index && drag.from !== index}>
            {onSelect ? (
              <GameButton skin="custom" type="button" aria-label={`第 ${index + 1} 槽 · ${label}${evolved ? ' · 已进阶' : ''}`}
                onClick={() => onSelect(index, id)}>
                <span>{index + 1}</span>
                <span className="gongfa-slot-label">{label}{evolved && <small className="gongfa-evolved-mark">已进阶</small>}</span>
              </GameButton>
            ) : (
              <div>
                <span>{index + 1}</span>
                <div>{label}{evolved && <small className="gongfa-evolved-mark">已进阶</small>}
                  {id && status && <small className="gongfa-cooldown">{remaining > 0 ? `冷却 ${remaining} 次` : '就绪'}</small>}</div>
              </div>
            )}
            {id && reorder && ids.length > 1 && <span className="gongfa-drag-handle" aria-hidden="true"
              title="拖动调整顺序，触屏请先长按"
              onPointerDown={(event) => {
                if (event.button !== 0 || !event.isPrimary || pointer.current) return;
                const gesture = { id: event.pointerId, from: index, x: event.clientX, y: event.clientY,
                  target: index as number | null, started: false, timer: undefined as ReturnType<typeof setTimeout> | undefined };
                pointer.current = gesture;
                event.currentTarget.setPointerCapture(event.pointerId);
                const start = () => {
                  gesture.started = true;
                  setDrag({ from: index, to: index });
                };
                if (event.pointerType === 'touch') gesture.timer = setTimeout(start, 250);
                else start();
              }}
              onPointerMove={(event) => {
                const gesture = pointer.current;
                if (!gesture || gesture.id !== event.pointerId) return;
                if (!gesture.started) {
                  if (Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) > 10) finish(event, false);
                  return;
                }
                const target = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-order-slot]');
                const to = target && list.current?.contains(target) ? Number(target.dataset.orderSlot) : null;
                if (to !== gesture.target) {
                  gesture.target = to;
                  setDrag({ from: gesture.from, to });
                }
              }}
              onPointerUp={(event) => finish(event, true)}
              onPointerCancel={(event) => finish(event, false)}
              onLostPointerCapture={(event) => finish(event, false)}>
              <svg viewBox="0 0 20 20" width="20" height="20" fill="currentColor">
                {[6, 10, 14].flatMap((cy) => [7, 13].map((cx) => <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="1.4" />))}
              </svg>
            </span>}
            {id && reorder && <div className="gongfa-order-buttons">
              <GameButton skin="custom" type="button" aria-label={`前移 ${name}`} data-direction="-1" disabled={index === 0}
                onClick={() => void moveWithKeyboard(index, -1)}>↑</GameButton>
              <GameButton skin="custom" type="button" aria-label={`后移 ${name}`} data-direction="1" disabled={index + 1 >= ids.length}
                onClick={() => void moveWithKeyboard(index, 1)}>↓</GameButton>
            </div>}
          </li>
        );
      })}
    </ol>
  );
}
