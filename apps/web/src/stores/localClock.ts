/** 本地演示的页面生命周期。隐藏期间冻结锚点，恢复时仅结算一次长离线。
 * 事件源可注入，使后台定时器仍运行的浏览器行为也能进行回归测试。 */
import { LOCAL_SAVE_KEY } from './localSave';
import { canWriteLocalSave, requestLocalWriter, usesIndexedLocalSave } from './localWriter';
import { syncClient } from '../services/syncClient';

interface ClockActions {
  initialize: () => void | Promise<void>;
  leaveLocalSession: () => void;
  advanceClock: (nowMs: number) => void;
  saveLocal: () => unknown;
  refreshLocalSave: (force?: boolean) => void | Promise<void>;
}
interface PageLifecycle {
  isVisible: () => boolean;
  visibilityEvents: EventTarget;
  pageEvents: EventTarget;
}
export function startLocalClock(
  getActions: () => ClockActions,
  page: PageLifecycle = {
    isVisible: () => document.visibilityState === 'visible',
    visibilityEvents: document,
    pageEvents: window,
  },
): () => void {
  let ticks = 0;
  let visible = page.isVisible();
  let online = syncClient.isOnline();
  const indexed = usesIndexedLocalSave();
  let modeEpoch = 0;
  let release: (() => void) | undefined;
  const acquire = () => {
    if (online || indexed) return;
    release ??= requestLocalWriter(() => {
      if (online || !visible) return;
      getActions().refreshLocalSave(true);
      getActions().advanceClock(Date.now());
      getActions().saveLocal();
    });
  };
  const relinquish = () => {
    release?.();
    release = undefined;
  };
  const flushLocal = () => {
    if (!online && (indexed || canWriteLocalSave())) getActions().saveLocal();
  };
  const enterLocal = () => {
    const epoch = modeEpoch;
    const reading = getActions().initialize();
    if (reading instanceof Promise) {
      void reading.then(() => { if (epoch === modeEpoch && visible && !online) flushLocal(); });
    } else if (visible) acquire();
  };
  const mode = syncClient.subscribe(() => {
    if (online === syncClient.isOnline()) return;
    online = syncClient.isOnline();
    modeEpoch++;
    ticks = 0;
    if (online) {
      relinquish();
      getActions().leaveLocalSession();
    } else enterLocal();
  });
  if (!online) enterLocal();
  const timer = setInterval(() => {
    if (!visible || !page.isVisible()) return;
    getActions().advanceClock(Date.now());
    ticks += 1;
    if (ticks % 5 === 0) flushLocal();
  }, 1000);
  const resume = () => {
    if (!page.isVisible()) return;
    visible = true;
    acquire();
    if (indexed && !online) {
      const epoch = modeEpoch;
      const refreshed = getActions().refreshLocalSave();
      if (refreshed instanceof Promise) {
        void refreshed.then(() => {
          if (epoch !== modeEpoch || !visible || online) return;
          getActions().advanceClock(Date.now());
          flushLocal();
        });
        return;
      }
    }
    getActions().advanceClock(Date.now());
    flushLocal();
  };
  const visibility = () => {
    if (page.isVisible()) resume();
    else if (visible && !online) {
      // 只在可见→隐藏的瞬间结清在线时间；重复隐藏事件不得推进锚点。
      getActions().advanceClock(Date.now());
      flushLocal();
      visible = false;
      relinquish();
    } else visible = false;
  };
  const save = () => {
    if (visible && !online) {
      if (page.isVisible()) getActions().advanceClock(Date.now());
      flushLocal();
    }
    visible = false;
    relinquish();
  };
  const storage = (event: Event) => {
    const { key, storageArea } = event as StorageEvent;
    if (key !== LOCAL_SAVE_KEY || storageArea !== localStorage) return;
    getActions().refreshLocalSave();
  };
  page.visibilityEvents.addEventListener('visibilitychange', visibility);
  page.pageEvents.addEventListener('pageshow', resume);
  page.pageEvents.addEventListener('pagehide', save);
  page.pageEvents.addEventListener('storage', storage);
  return () => {
    clearInterval(timer);
    modeEpoch++;
    mode();
    relinquish();
    page.visibilityEvents.removeEventListener('visibilitychange', visibility);
    page.pageEvents.removeEventListener('pageshow', resume);
    page.pageEvents.removeEventListener('pagehide', save);
    page.pageEvents.removeEventListener('storage', storage);
  };
}
