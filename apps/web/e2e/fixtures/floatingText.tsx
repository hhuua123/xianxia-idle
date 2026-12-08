/** 仅由 e2e HTML 入口加载，不属于游戏生产构建入口。测试真实 React 挂载与副作用。 */
import { createRoot, type Root } from 'react-dom/client';
import { flushSync } from 'react-dom';
import {
  FloatingTextLayer,
  floatText,
  useFloatingText,
} from '../../src/components/game/FloatingTextLayer';
import '../../src/index.css';

export interface FloatingHarness {
  mount: () => void;
  unmount: () => void;
  show: (text: string) => void;
  entries: () => number;
  activeTimers: () => number;
  firedTimers: () => number;
}
declare global {
  interface Window {
    floatingHarness: FloatingHarness;
  }
}
const browserTimers: Pick<Window, 'setTimeout' | 'clearTimeout'> = window;
const nativeSetTimeout = browserTimers.setTimeout.bind(window);
const nativeClearTimeout = browserTimers.clearTimeout.bind(window);
const active = new Set<number>();
let fired = 0;
// 仅追踪 FloatingTextLayer 的操作提示回收定时器，其他浏览器/React 任务原样放行。
browserTimers.setTimeout = (handler: TimerHandler, timeout?: number, ...args: unknown[]) => {
  if ((timeout === undefined || timeout < 3000 || timeout > 6200) || typeof handler !== 'function')
    return nativeSetTimeout(handler, timeout, ...args);
  const id = nativeSetTimeout(() => {
    active.delete(id);
    fired += 1;
    handler(...args);
  }, timeout);
  active.add(id);
  return id;
};
browserTimers.clearTimeout = (id?: number) => {
  if (id !== undefined) active.delete(id);
  nativeClearTimeout(id);
};
let root: Root | null = null;
const mount = () => {
  if (root) return;
  root = createRoot(document.getElementById('fixture-root')!);
  flushSync(() => root!.render(<FloatingTextLayer />));
};
window.floatingHarness = {
  mount,
  unmount: () => {
    flushSync(() => root?.unmount());
    root = null;
  },
  show: (text) => flushSync(() => floatText(text)),
  entries: () => useFloatingText.getState().entries.length,
  activeTimers: () => active.size,
  firedTimers: () => fired,
};
mount();
