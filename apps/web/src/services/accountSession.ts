/**
 * 账号流程编排：登录 / 注册 / 切换 / 退出，并维护本机记住的账号。
 * 界面只调用这里，不直接拼接 syncClient 与账号记忆。
 */
import { accountMemory, type RememberedAccount } from './accountMemory';
import { getDeviceId } from './deviceVault';
import { AuthError, syncClient } from './syncClient';

export type SignInResult = 'ok' | 'not_found';

const remember = (username: string, password: string | null, keepPassword: boolean) =>
  accountMemory.remember(syncClient.getApiBaseUrl(), username, password, keepPassword,
    syncClient.getSnapshot().profile, Date.now());

/** 账号名与服务端一致：去空白、转小写。 */
export const normalizeUsername = (value: string) => value.trim().toLowerCase();

export async function signIn(rawUsername: string, password: string, options: { createIfMissing: boolean; keepPassword: boolean }): Promise<SignInResult> {
  const username = normalizeUsername(rawUsername);
  try {
    const result = await syncClient.login(username, password, options.createIfMissing);
    if (result === 'ok') await remember(username, password, options.keepPassword);
    return result;
  } catch (error) {
    // 已保存的密码失效（被改过）：只清密码，保留账号。
    if (error instanceof AuthError && error.status === 401)
      await accountMemory.dropPassword(syncClient.getApiBaseUrl(), username);
    throw error;
  }
}

export async function signUp(rawUsername: string, password: string, keepPassword: boolean) {
  const username = normalizeUsername(rawUsername);
  const deviceId = await getDeviceId().catch(() => {
    throw new Error('无法读取本机设备号，请重启游戏后再试');
  });
  await syncClient.register(username, password, deviceId);
  await remember(username, password, keepPassword);
}

/** 当前账号的待同步操作先存好；存不下就不允许切换或退出。 */
async function flushPending() {
  if (!syncClient.getSnapshot().pending) return;
  await syncClient.syncNow();
  const left = syncClient.getSnapshot().pending;
  if (left) throw new Error(`还有 ${left} 项操作未同步，请稍后重试`);
}

/** 切换到记住的账号：有保存的密码直接登录，否则返回 'needs_password' 让界面补填。 */
export async function switchTo(account: RememberedAccount): Promise<'ok' | 'needs_password'> {
  const current = syncClient.getSnapshot();
  if (current.online && current.username === account.username && !current.needsReauth) return 'ok';
  const password = account.hasPassword ? await accountMemory.password(account.apiBaseUrl, account.username) : null;
  if (!password) return 'needs_password';
  await flushPending();
  const result = await signIn(account.username, password, { createIfMissing: false, keepPassword: true });
  return result === 'ok' ? 'ok' : 'needs_password';
}

let blankLoginRequested = false;

/** 退出登录。`blankForm` 用于「登录其他账号」：登录页不预填上次账号与密码。 */
export async function signOut(options: { blankForm?: boolean } = {}) {
  await flushPending();
  blankLoginRequested = !!options.blankForm;
  syncClient.logout();
}

/** 登录页初始化时取一次：是否应以空表单打开。 */
export function takeBlankLoginRequest(): boolean {
  const requested = blankLoginRequested;
  blankLoginRequested = false;
  return requested;
}

/** 创角或资料刷新后，同步更新账号列表里的道号与头像。 */
export function startAccountMemorySync() {
  let last = '';
  return syncClient.subscribe(() => {
    const view = syncClient.getSnapshot();
    if (!view.online) return;
    const stamp = `${view.username}:${JSON.stringify(view.profile)}`;
    if (stamp === last) return;
    last = stamp;
    accountMemory.updateProfile(syncClient.getApiBaseUrl(), view.username, view.profile);
  });
}
