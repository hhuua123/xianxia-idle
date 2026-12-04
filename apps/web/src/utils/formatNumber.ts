/** Resource presentation only: preserve exact economy values, display whole units. */
export function formatGameNumber(num: number): string {
  return Number.isFinite(num) ? (Math.trunc(num) || 0).toLocaleString('zh-CN') : '—';
}
