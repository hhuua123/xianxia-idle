/**
 * 设备号与密码保管（docs/account-login-v1.md 第 4.7、7 节）。
 *
 * - 桌面端（Tauri）：设备号存在应用数据目录，密码进系统钥匙串，均经 Rust 命令读写。
 * - Web（仅开发阶段使用）：退回 localStorage，只为调试方便，正式不发 Web 端。
 * 设备号只是随机 UUID，不采集任何硬件信息。
 */
import { GAME_ORIGIN, PREVIOUS_GAME_ORIGIN } from './apiEndpoint';
type Invoke = <T>(command: string, args?: Record<string, unknown>) => Promise<T>;

export const DEVICE_ID_KEY = 'xianxia-device-id';
const DEV_VAULT_KEY = 'xianxia-dev-credentials-v1';

export function tauriInvoke(): Invoke | null {
  const internals = (globalThis as { __TAURI_INTERNALS__?: { invoke?: Invoke } }).__TAURI_INTERNALS__;
  return typeof internals?.invoke === 'function' ? internals.invoke.bind(internals) : null;
}

export const isDesktopApp = () => tauriInvoke() !== null;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * v4 UUID。`crypto.randomUUID` 只在安全上下文（HTTPS 或 localhost）可用，
 * HTTP 内测地址下不存在，所以用处处可用的 getRandomValues 自行拼装。
 */
export function randomUuidV4(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

let devicePromise: Promise<string> | null = null;
export function getDeviceId(): Promise<string> {
  devicePromise ??= (async () => {
    const invoke = tauriInvoke();
    if (invoke) return invoke<string>('device_id');
    const saved = localStorage.getItem(DEVICE_ID_KEY);
    if (saved && UUID.test(saved)) return saved;
    const id = randomUuidV4();
    localStorage.setItem(DEVICE_ID_KEY, id);
    return id;
  })().catch((error) => {
    devicePromise = null;
    throw error;
  });
  return devicePromise;
}

/** 钥匙串条目键：同一账号名在不同服务器上互不干扰。 */
// Preserve the existing Keychain item identifier; this value is never used as a request URL.
export const credentialKey = (apiBaseUrl: string, username: string) =>
  `${apiBaseUrl === GAME_ORIGIN ? PREVIOUS_GAME_ORIGIN : apiBaseUrl || 'same-origin'}|${username}`;

function readDevVault(): Record<string, string> {
  try {
    const parsed = JSON.parse(localStorage.getItem(DEV_VAULT_KEY) ?? '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export async function loadPassword(key: string): Promise<string | null> {
  const invoke = tauriInvoke();
  if (invoke) return (await invoke<string | null>('credential_get', { account: key })) ?? null;
  return readDevVault()[key] ?? null;
}

export async function savePassword(key: string, password: string): Promise<void> {
  const invoke = tauriInvoke();
  if (invoke) return invoke('credential_set', { account: key, password });
  localStorage.setItem(DEV_VAULT_KEY, JSON.stringify({ ...readDevVault(), [key]: password }));
}

export async function forgetPassword(key: string): Promise<void> {
  const invoke = tauriInvoke();
  if (invoke) return invoke('credential_delete', { account: key });
  const vault = readDevVault();
  delete vault[key];
  localStorage.setItem(DEV_VAULT_KEY, JSON.stringify(vault));
}
