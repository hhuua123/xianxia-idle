/** 本地演示的页面生命周期。隐藏期间冻结锚点，恢复时仅结算一次长离线。
 * 事件源可注入，使后台定时器仍运行的浏览器行为也能进行回归测试。 */
interface ClockActions {
  initialize: () => void;
  advanceClock: (nowMs: number) => void;
  saveLocal: () => void;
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
  getActions().initialize();
  let ticks = 0;
  let visible = page.isVisible();
  const timer = setInterval(() => {
    if (!visible || !page.isVisible()) return;
    getActions().advanceClock(Date.now());
    ticks += 1;
    if (ticks % 5 === 0) getActions().saveLocal();
  }, 1000);
  const resume = () => {
    if (!page.isVisible()) return;
    visible = true;
    getActions().advanceClock(Date.now());
    getActions().saveLocal();
  };
  const visibility = () => {
    if (page.isVisible()) resume();
    else if (visible) {
      // 只在可见→隐藏的瞬间结清在线时间；重复隐藏事件不得推进锚点。
      getActions().advanceClock(Date.now());
      getActions().saveLocal();
      visible = false;
    }
  };
  const save = () => {
    if (visible && page.isVisible()) getActions().advanceClock(Date.now());
    getActions().saveLocal();
    visible = false;
  };
  page.visibilityEvents.addEventListener('visibilitychange', visibility);
  page.pageEvents.addEventListener('pageshow', resume);
  page.pageEvents.addEventListener('pagehide', save);
  return () => {
    clearInterval(timer);
    page.visibilityEvents.removeEventListener('visibilitychange', visibility);
    page.pageEvents.removeEventListener('pageshow', resume);
    page.pageEvents.removeEventListener('pagehide', save);
  };
}
