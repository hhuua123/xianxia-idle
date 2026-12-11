/** 云端模式的展示时钟：页面可见时每秒用服务端时间锚点推演一次，隐藏时冻结。 */
export function startGameClock(
  advance: () => void,
  isVisible: () => boolean = () => document.visibilityState === 'visible',
): () => void {
  const timer = setInterval(() => {
    if (isVisible()) advance();
  }, 1000);
  const resume = () => {
    if (isVisible()) advance();
  };
  document.addEventListener('visibilitychange', resume);
  window.addEventListener('pageshow', resume);
  return () => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', resume);
    window.removeEventListener('pageshow', resume);
  };
}
