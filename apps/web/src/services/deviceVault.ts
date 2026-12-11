/**
 * 设备号与密码保管（docs/account-login-v1.md 第 4.7、7 节）。
 *
 * - 桌面端（Tauri）：设备号存在应用数据目录，密码进系统钥匙串，均经 Rust 命令读写。
 * - Web（仅开发阶段使用）：退回 localStorage，只为调试方便，正式不发 Web 端。
 * 设备号只是随机 UUID，不采集任何硬件信息。
 */
type Invoke = <T>(command: string, args?: Record<string, unknown>) => Promise<T>;

export const DEVICE_ID_KEY = 'xianxia-device-id';
const DEV_VAULT_KEY = 'xianxia-dev-credentials-v1';

function tauriInvoke(): Invoke | null {
  const internals = (globalThis as { __TAURI_INTERNALS__?: { invoke?: Invoke } }).__TAURI_INTERNALS__;
  return typeof internals?.invoke === 'function' ? internals.invoke.bind(internals) : null;
}

export const isDesktopApp = () => tauriInvoke() !== null;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

let devicePromise: Promise<string> | null = null;
export function getDeviceId(): Promise<string> {
  devicePromise ??= (async () => {
    const invoke = tauriInvoke();
    if (invoke) return invoke<string>('device_id');
    const saved = localStorage.getItem(DEVICE_ID_KEY);
    if (saved && UUID.test(saved)) return saved;
    const id = crypto.randomUUID();
    localStorage.setItem(DEVICE_ID_KEY, id);
    return id;
  })().catch((error) => {
    devicePromise = null;
    throw error;
  });
  return devicePromise;
}

/** 钥匙串条目键：同一账号名在不同服务器上互不干扰。 */
export const credentialKey = (apiBaseUrl: string, username: string) => `${apiBaseUrl || 'same-origin'}|${username}`;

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
