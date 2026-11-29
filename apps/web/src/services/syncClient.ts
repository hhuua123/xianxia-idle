import {
  clientActionSchema,
  requiresImmediateSync,
  replayAction,
  SYNC_INTERVAL_MS,
  type ClientAction,
  type PlayerState,
  type SyncResponse,
} from '@xianxia/shared';
export interface Session {
  token: string;
  user: { id: string; username: string };
  version: number;
  pendingActions: ClientAction[];
  state: PlayerState | null;
}
interface Ports {
  getPlayer: () => PlayerState;
  apply: (state: PlayerState, response?: SyncResponse) => void;
  local: () => void;
}
export interface SyncView {
  online: boolean;
  busy: boolean;
  username: string;
  message: string;
  pending: number;
  authenticated: boolean;
}
export const SESSION_KEY = 'xianxia-online-session-v1';
export class SyncClient {
  private session: Session | null = null;
  private ports: Ports | null = null;
  private flight: Promise<void> | null = null;
  private generation = 0;
  private lastSyncMono = 0;
  private serverEpoch = 0;
  private receivedMono = 0;
  private listeners = new Set<() => void>();
  private view: SyncView = {
    online: false,
    busy: false,
    username: '',
    message: '本地单机',
    pending: 0,
    authenticated: false,
  };
  constructor(
    private storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>,
    private fetcher: typeof fetch,
    private clock = Date.now,
    private monotonic = () => performance.now(),
  ) {}
  subscribe = (f: () => void) => {
    this.listeners.add(f);
    return () => {
      this.listeners.delete(f);
    };
  };
  getSnapshot = () => this.view;
  isOnline = () => this.session !== null;
  now = () =>
    this.serverEpoch
      ? Math.floor(this.serverEpoch + Math.max(0, this.monotonic() - this.receivedMono))
      : this.clock();
  private notify(patch: Partial<SyncView> = {}) {
    this.view = {
      ...this.view,
      online: !!this.session,
      username: this.session?.user.username ?? '',
      pending: this.session?.pendingActions.length ?? 0,
      ...patch,
    };
    for (const f of this.listeners) f();
  }
  private persist() {
    if (this.session) this.storage.setItem(SESSION_KEY, JSON.stringify(this.session));
    else this.storage.removeItem(SESSION_KEY);
  }
  attach(ports: Ports) {
    this.ports = ports;
  }
  restore() {
    if (this.session || this.flight) return;
    try {
      const raw = this.storage.getItem(SESSION_KEY);
      if (!raw) return;
      const s = JSON.parse(raw) as Session;
      if (
        !s ||
        typeof s.token !== 'string' ||
        typeof s.user?.id !== 'string' ||
        !Number.isSafeInteger(s.version) ||
        !Array.isArray(s.pendingActions) ||
        s.pendingActions.length > 100 ||
        !s.pendingActions.every((a) => clientActionSchema.safeParse(a).success)
      )
        throw new Error('bad session');
      this.session = s;
      this.notify({ message: '正在恢复云端存档' });
      void this.syncNow();
    } catch {
      this.session = null;
      this.notify({ message: '在线会话无法读取，请重新登录' });
    }
  }
  async authenticate(mode: 'login' | 'register', username: string, password: string) {
    if (this.flight) throw new Error('同步进行中，请稍候');
    const response = await this.fetcher(`/api/auth/${mode}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(20000),
      body: JSON.stringify({ username, password }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message ?? '登录失败');
    const previous = this.session;
    if (previous?.pendingActions.length && previous.user.id !== data.user.id)
      throw new Error('当前账号仍有待同步操作，请先保存再切换账号');
    this.generation++;
    this.session = {
      token: data.token,
      user: data.user,
      version: previous && previous.user.id === data.user.id ? previous.version : data.version,
      pendingActions:
        previous && previous.user.id === data.user.id ? previous.pendingActions : [],
      state: null,
    };
    try {
      this.persist();
    } catch {
      this.session = previous;
      throw new Error('无法保存登录会话，请检查浏览器存储');
    }
    this.notify({ authenticated: false, message: '正在读取云端存档' });
    await this.syncNow();
  }
  logout() {
    if (this.flight) throw new Error('同步进行中，请稍候');
    if (this.session?.pendingActions.length) throw new Error('仍有待同步操作，请先手动保存');
    // Remove durable credentials before switching modes; on failure keep the cloud state isolated.
    this.storage.removeItem(SESSION_KEY);
    this.generation++;
    this.session = null;
    this.serverEpoch = 0;
    this.notify({ authenticated: false, message: '本地单机', busy: false });
    this.ports?.local();
  }
  queue(raw: unknown): { ok: boolean; message: string; pending?: boolean } | undefined {
    if (!this.session) return undefined;
    if (!this.view.authenticated) return { ok: false, message: '请先恢复登录与权威存档' };
    if (this.flight || this.session.pendingActions.some(requiresImmediateSync))
      return { ok: false, message: '正在确认上一笔操作，请稍候' };
    const parsed = clientActionSchema.safeParse(raw);
    if (!parsed.success) return { ok: false, message: '操作参数无效' };
    const a = parsed.data;
    if (this.session.pendingActions.length >= 100)
      return { ok: false, message: '待同步操作已满，请先手动保存' };
    let preview: PlayerState | undefined;
    if (!requiresImmediateSync(a) && this.ports) {
      const r = replayAction(this.ports.getPlayer(), a, {
        keyLow: 0,
        keyHigh: 0,
      });
      if (!r.ok) return { ok: false, message: '条件不足，操作未加入队列' };
      preview = r.nextState;
    }
    this.session.pendingActions.push(a);
    try {
      this.persist();
    } catch {
      this.session.pendingActions.pop();
      return { ok: false, message: '无法保存操作队列，请检查浏览器存储' };
    }
    if (preview) this.ports?.apply(preview);
    this.notify({ message: '待同步' });
    if (requiresImmediateSync(a)) void this.syncNow();
    return {
      ok: true,
      pending: true,
      message: requiresImmediateSync(a) ? '已提交，等待天道回执' : '已记录，将随下次同步保存',
    };
  }
  syncNow = (): Promise<void> => {
    if (this.flight) return this.flight;
    if (!this.session) return Promise.resolve();
    const epoch = this.generation,
      session = this.session,
      sent = [...session.pendingActions];
    this.notify({ busy: true, message: '同步中' });
    this.flight = (async () => {
      try {
        const r = await this.fetcher('/api/sync', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${session.token}`,
          },
          signal: AbortSignal.timeout(20000),
          body: JSON.stringify({ baseVersion: session.version, actions: sent }),
        });
        const data = (await r.json()) as SyncResponse;
        if (epoch !== this.generation) return;
        if (r.status === 401 || r.status === 403) {
          this.notify({
            authenticated: false,
            message: '登录已失效，队列已保留，请重新登录',
          });
          return;
        }
        if (r.status === 423 || r.status >= 500)
          throw new Error('服务暂忙，操作已保留，请重试');
        if (
          ![200, 409, 422].includes(r.status) ||
          !data.state ||
          !Number.isSafeInteger(data.version) ||
          !Number.isSafeInteger(data.serverNow) ||
          (data.pendingMs !== undefined &&
            (!Number.isInteger(data.pendingMs) || data.pendingMs < 0 || data.pendingMs >= 1000))
        )
          throw new Error('服务回执异常，操作已保留');
        session.version = data.version;
        session.state = data.state;
        session.pendingActions = [];
        this.serverEpoch = data.serverNow;
        this.receivedMono = this.monotonic();
        this.lastSyncMono = this.receivedMono;
        this.ports?.apply(data.state, data);
        let persisted = true;
        try {
          this.persist();
        } catch {
          persisted = false;
        }
        this.notify({
          authenticated: true,
          message: !persisted
            ? '云端已保存，设备缓存写入失败，请检查浏览器存储'
            : r.ok
              ? '已同步'
              : (data.message ?? '已恢复云端进度，未确认的操作已撤销'),
        });
      } catch (e) {
        if (epoch === this.generation)
          this.notify({
            message: e instanceof Error ? e.message : '网络暂不可用，队列已保留',
          });
      } finally {
        this.flight = null;
        this.notify({ busy: false });
      }
    })();
    return this.flight;
  };
  heartbeat() {
    if (this.session && this.monotonic() - this.lastSyncMono >= SYNC_INTERVAL_MS)
      void this.syncNow();
  }
}
const lazyStorage = {
  getItem: (key: string) => localStorage.getItem(key),
  setItem: (key: string, value: string) => localStorage.setItem(key, value),
  removeItem: (key: string) => localStorage.removeItem(key),
};
export const syncClient = new SyncClient(lazyStorage, (...args) => fetch(...args));
