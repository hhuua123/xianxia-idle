import { useCallback, useEffect, useRef, useState, type ReactNode, type SetStateAction } from 'react';
import { floatText, type FloatingTone } from './FloatingTextLayer';

/** 声明式操作提示；不占页面空间，交由全局上浮层展示。 */
export function ActionNotice({ message, tone = 'jade', announceInitial = true, eventKey }: {
  message: ReactNode;
  tone?: FloatingTone;
  announceInitial?: boolean;
  eventKey?: object;
}) {
  const previous = useRef(message);
  const started = useRef(false);
  const previousEvent = useRef(eventKey);
  useEffect(() => {
    if (previous.current !== message || previousEvent.current !== eventKey || (announceInitial && !started.current)) floatText(message, tone, eventKey);
    previous.current = message;
    previousEvent.current = eventKey;
    started.current = true;
  }, [message, tone, announceInitial, eventKey]);
  return null;
}

export type ActionNoticeDispatch<T> = (next: SetStateAction<T>, tone?: FloatingTone) => void;

/** 替代临时反馈的 useState；相同文案再次触发也能显示，清空文案不发通知。 */
export function useActionNotice(initial: string, tone?: FloatingTone): [string, ActionNoticeDispatch<string>];
export function useActionNotice<T extends ReactNode>(initial: T, tone?: FloatingTone): [T, ActionNoticeDispatch<T>];
export function useActionNotice<T extends ReactNode>(initial: T, tone: FloatingTone = 'jade'): [T, ActionNoticeDispatch<T>] {
  const [message, setMessage] = useState(initial);
  const current = useRef(initial);
  const alive = useRef(true);
  useEffect(() => {alive.current = true;return () => {alive.current = false;};}, []);
  const show = useCallback<ActionNoticeDispatch<T>>((next, nextTone = tone) => {
    const value = typeof next === 'function' ? (next as (previous: T) => T)(current.current) : next;
    current.current = value;
    setMessage(value);
    if (alive.current) floatText(value, nextTone);
  }, [tone]);
  return [message, show];
}
