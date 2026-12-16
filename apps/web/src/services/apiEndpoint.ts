export const API_BASE_KEY = 'xianxia-api-base-url-v1';
export const GAME_ORIGIN = 'https://xiuxian.hhuua.cloud';
export const PREVIOUS_GAME_ORIGIN = 'http://110.42.189.171:8080';
// Only the verified old game origin shares a save and account namespace with the new domain.
export const gameOrigin = (origin: string) => origin === PREVIOUS_GAME_ORIGIN ? GAME_ORIGIN : origin;

/** Only an HTTP(S) server origin; never accept credentials or URL fragments. */
export function normalizeApiBaseUrl(value: string): string {
  const raw = value.trim();
  if (!raw) return '';
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('请输入完整的 http:// 或 https:// 服务器地址');
  }
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== '/'
  )
    throw new Error('服务器地址仅填写 http(s)://主机[:端口]，不要包含路径、账号或参数');
  return gameOrigin(url.origin);
}
