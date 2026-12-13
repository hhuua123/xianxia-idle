/** Only prevent a vertical drag that would escape the game. Keep lists, text
 * selection, the map's horizontal pan and two-finger zoom available. */
export function lockGameViewport() {
  const root = document.documentElement;
  root.classList.add('game-viewport');
  let previous: { x: number; y: number } | undefined;
  const start = (event: TouchEvent) => {
    const touch = event.touches[0];
    previous = event.touches.length === 1 ? { x: touch.clientX, y: touch.clientY } : undefined;
  };
  const move = (event: TouchEvent) => {
    const from = previous;
    start(event);
    if (!from || !previous || !event.cancelable || event.defaultPrevented || (window.visualViewport?.scale ?? 1) !== 1) return;
    const dy = previous.y - from.y;
    if (!dy || Math.abs(dy) <= Math.abs(previous.x - from.x)) return;
    for (const node of event.composedPath()) {
      if (node === document.body) break;
      if (!(node instanceof HTMLElement)) continue;
      if (node.isContentEditable || node.matches('input:focus, select')) return;
      if (node.scrollHeight <= node.clientHeight || !/^(auto|scroll)$/.test(getComputedStyle(node).overflowY)) continue;
      if (dy > 0 ? node.scrollTop > 0 : node.scrollTop + node.clientHeight < node.scrollHeight - 1) return;
      break;
    }
    event.preventDefault();
  };
  // iOS standalone can still rubber-band a fixed document at scroll boundaries.
  if ('standalone' in navigator || navigator.maxTouchPoints > 0 || matchMedia('(display-mode: standalone)').matches) {
    document.addEventListener('touchstart', start, { passive: true });
    document.addEventListener('touchmove', move, { passive: false });
  }
  return () => {
    root.classList.remove('game-viewport');
    document.removeEventListener('touchstart', start);
    document.removeEventListener('touchmove', move);
  };
}
