import { requiresProgressionReceipt } from '@xianxia/shared';
import { ALCHEMY, forgingDurationMs, forgingRecipes, validForging, validAlchemy } from '@xianxia/shared';
import { matchPetReceipt, type PetActionOutcome, type UnconfirmedPetAction } from './petActions';
import type { PetAction } from '@xianxia/shared';
import { describeSpiritAction, isSpiritAction, matchSpiritReceipt, type SpiritAction, type SpiritExpectation, type SpiritOutcome } from './spiritConfirmation';
import { API_BASE_KEY, normalizeApiBaseUrl } from './apiEndpoint';
import {
  clientActionSchema, qiActionQuote, qiRequestIdSchema, QI_SYNC_PROTOCOL,
  QI_ECONOMY_RULES_VERSION, QI_V2, validQiEconomyState, withQiActionQuote, hasQiActionQuote,
  GAME_RULES_VERSION, LEGACY_GAME_RULES_VERSION, matchesGameRules, ATTRIBUTE_RULES_VERSION,
  SKILL_SYSTEM_VERSION,
  validLoadoutState,
  validPetSave,
  validBestiaryProgress, backfillBestiaryHistory,
  purgeRetiredItems,
  CULTIVATION_NUMERIC_VERSION,
  CULTIVATION_RULES_VERSION,
  migrateNumericState,
  validNumericState,
  requiresImmediateSync,
  replayAction,
  isEquipmentSaleReceipt,
  migrateMapProgress,
  migrateSectDuty,
  migrateCommerceState,
  SYNC_INTERVAL_MS, IDLE_SYNC_INTERVAL_MS, FOREGROUND_SYNC_COOLDOWN_MS,
  SYNC_RETRY_MAX_MS,
  type ClientAction,
  type PlayerProfile,
  isPlayerGender,
  type EquipmentSaleReceipt,
  type PlayerState,
  type SyncResponse, type InboxLetter,
} from '@xianxia/shared';
export interface Session {
  /** Bind durable credentials and queued actions to their original backend. */
  apiBaseUrl?: string;
  token: string;
  user: { id: string; username: string; playerNo?: number };
  /** 角色资料；为 null 表示尚未创建角色，此时不发起同步。 */
  profile?: PlayerProfile | null;
  version: number;
  pendingActions: ClientAction[];
  /** Distinguishes independently edited queues, even when their actions are equal. */
  pendingQueueId?: string;
  lastOrdinaryCommit?: { baseVersion: number; version: number; stamp: string };
  qiRequestId?: string;
  /** A sent pet action is unresolved. Null means no version was observed. */
  petReceiptVersion?: number | null;
  alchemySent?: boolean;
  qiSpiritConfirmation?: {requestId: string; quote: string; expectation: SpiritExpectation};
  qiQuoteRefreshNeeded?: boolean;
  state: PlayerState | null;
  /** 401/403后持久暂停自动请求，重新登录成功才清除。兼容旧会话缺省false。 */
  needsReauth?: boolean;
  clientGameRulesVersion?: string;
  clientPetRulesVersion?: number;
  clientTribulationRulesVersion?: number;
  clientNumericVersion?: number;
  clientAttributeRulesVersion?: number;
  clientCultivationRulesVersion?: number;
  clientSkillSystemVersion?: string;
  clientQiEconomyRulesVersion?: number;
  needsUpdate?: boolean;
}
interface Ports {
  getPlayer: () => PlayerState;
  queued?: (queueId: string) => void;
  apply: (state: PlayerState, response?: SyncResponse, queueId?: string) => void;
  /** 账号切换或退出登录时清空内存中的角色。 */
  reset?: () => void;
}
/** 认证接口的业务错误，带服务端状态码与错误码，便于界面区分处理。 */
export class AuthError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) {
    super(message);
  }
}
const validProfile = (value: unknown): value is PlayerProfile => {
  if (!value || typeof value !== 'object') return false;
  const p = value as Record<string, unknown>;
  return Number.isSafeInteger(p.playerNo) && typeof p.displayName === 'string' &&
    isPlayerGender(p.gender) && typeof p.avatarId === 'string';
};
export interface SyncView {
  inboxAttention?: boolean;
  online: boolean;
  busy: boolean;
  username: string;
  /** 注册时分配的编号，创角前即可预览「道号#编号」。 */
  playerNo: number | null;
  profile: PlayerProfile | null;
  message: string;
  pending: number;
  caveAssignmentsPending: boolean;
  equipmentSalePending: readonly number[] | null;
  equipmentSaleOutcome: EquipmentSaleOutcome | null;
  petPending: PetAction | null;
  petOutcome: PetActionOutcome | null;
  petUnconfirmed: UnconfirmedPetAction | null;
  spiritPending: SpiritAction | null;
  spiritOutcome: SpiritOutcome | null;
  qiActionPending: boolean;
  qiQuoteRefreshNeeded: boolean;
  qiActionNotice: string;
  generation: number;
  authenticated: boolean;
  needsReauth: boolean;
  needsUpdate: boolean;
}
export type EquipmentSaleOutcome =
  | { kind: 'sold'; receipt: EquipmentSaleReceipt }
  | { kind: 'reselect' | 'unconfirmed' };
function matchesQiReceipt(action: ClientAction, expected: unknown, actual: unknown) {
  if (!actual || typeof actual !== 'object') return false;
  const receipt = actual as Record<string, unknown>;
  if (action.kind === 'withdrawQi')
    return receipt.from === action.from && receipt.resource === action.resource && receipt.transferred === action.amount;
  if (action.kind === 'recruitServant' || action.kind === 'exchangeQiPool' || action.kind === 'upgradeFacility') {
    if (!action.quote) return false;
    const quote: unknown = JSON.parse(action.quote);
    if (!Array.isArray(quote)) return false;
    if (quote[0] === 2 && action.kind === 'recruitServant')
      return receipt.cost === quote[3] && receipt.owned === quote[2]+QI_V2.cave.initialServants+(action.quantity ?? 1) && (action.quantity === undefined || receipt.quantity === action.quantity);
    if (quote[0] === 2 && action.kind === 'exchangeQiPool')
      return receipt.itemId === action.itemId && receipt.quantity === action.quantity &&
        receipt.cost === quote[4] && receipt.day === quote[5] &&
        Array.isArray(receipt.instanceIds) && receipt.instanceIds.length > 0;
    if (quote[0] === 2 && action.kind === 'upgradeFacility')
      return receipt.id === action.facility && receipt.fromLevel === quote[3] &&
        receipt.toLevel === quote[4] && JSON.stringify(receipt.cost) === JSON.stringify(quote[5]);
  }
  if (!expected || typeof expected !== 'object') return false;
  const matches = (left: unknown, right: unknown): boolean => {
    if (left === right) return true;
    if (!left || typeof left !== 'object' || !right || typeof right !== 'object') return false;
    const record = right as Record<string, unknown>;
    return Object.keys(left).length === Object.keys(right).length &&
      Object.entries(left).every(([key, value]) => matches(value, record[key]));
  };
  return matches(expected, receipt);
}
const requestId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)),
  byte => byte.toString(16).padStart(2, '0')).join('');
const queueStamp = (session: Session) => JSON.stringify([
  session.pendingQueueId, session.qiRequestId, session.qiQuoteRefreshNeeded === true, session.pendingActions,
]);
// Unmarked queues predate the first desktop release with a global rules handshake.
const gameRulesOf = (session: Session) => session.clientGameRulesVersion ?? LEGACY_GAME_RULES_VERSION;
function validBattleReport(report: unknown) {
  return !!report && typeof report === 'object' && 'logs' in report &&
    Array.isArray(report.logs) && report.logs.length > 0;
}

// 验证整批回执中的对应下标，包括在同一次同步中排在挑战前面的移动、教学等指令。
function validBattleReceipts(actions: ClientAction[], results: unknown[]) {
  return actions.every((action, i) => {
    const value = results[i];
    if (action.kind === 'dailyRealm' && action.command.type === 'sweep') {
      const c = action.command;
      return !!value && typeof value === 'object' && 'realmId' in value && value.realmId === c.realmId &&
        'floor' in value && value.floor === c.floor && 'sweepFrom' in value && value.sweepFrom === c.from &&
        'won' in value && value.won === true && 'reward' in value && !!value.reward && typeof value.reward === 'object' &&
        'items' in value.reward && Array.isArray(value.reward.items) && 'spiritStones' in value.reward &&
        Number.isSafeInteger(value.reward.spiritStones);
    }
    if (action.kind === 'dailyRealm' && action.command.type === 'challenge') {
      const c = action.command;
      return !!value && typeof value === 'object' && 'realmId' in value && value.realmId === c.realmId &&
        'floor' in value && value.floor === c.floor && 'won' in value && typeof value.won === 'boolean' &&
        'report' in value && validBattleReport(value.report);
    }
    if (action.kind !== 'map') return true;
    const command = action.command;
    if (!['autoRun','streetFight','explore','choice','sweep'].includes(command.type)) return true;
    if (!value || typeof value !== 'object' || !('kind' in value) || !('battles' in value) ||
        !Array.isArray(value.battles)) return false;
    if (command.type === 'autoRun' && (value.kind !== 'autoRun' || value.battles.length !== 1)) return false;
    if (command.type === 'streetFight' && value.battles.length !== 1) return false;
    if (command.type === 'sweep' && value.kind !== 'sweep') return false;
    return value.battles.every(battle => validBattleReport(battle?.report) &&
      (command.type !== 'autoRun' || battle.realmId === command.realmId));
  });
}

const isWorkshopAction = (a: ClientAction) =>
  a.kind === 'growth' && (a.command.type === 'alchemy' || a.command.type === 'forging');
const ordinaryQueue = (session: Session) =>
  !session.qiRequestId && !session.qiQuoteRefreshNeeded && !session.pendingActions.some(requiresImmediateSync);
const REVIEW_QUEUE = '云端进度已更新，未核对的操作已备份，请按最新状态重新确认';
export const SESSION_KEY = 'xianxia-online-session-v1';
export const SYNC_QUARANTINE_PREFIX = `${SESSION_KEY}-quarantine`;
class AttributeRulesMismatch extends Error {}
const PET_RECEIPT_UNCONFIRMED = '灵兽操作的扣费与结果仍待核对，原请求已保留。正在自动确认，请勿重复购买。';
const UPDATE_MESSAGE = '需要更新客户端后才能继续修行';

function decodeSyncState(state: PlayerState) {
  const numeric = migrateNumericState(purgeRetiredItems(state));
  if (!validNumericState(numeric) || !validQiEconomyState(numeric) || !validPetSave(numeric) || !validBestiaryProgress(numeric.bestiary) || !validForging(numeric)) throw new Error('存档数值格式不受支持，原记录已保留');
  return backfillBestiaryHistory(migrateCommerceState(migrateSectDuty(migrateMapProgress(numeric))));
}
type QueueResult = {requestId?: string; ok: boolean; message: string; pending?: boolean; completion?: Promise<QueueResult>};

export class SyncClient {
  private deferred = new Map<string, Promise<QueueResult>>();
  private retryTimer?: ReturnType<typeof setTimeout>;
  private retryNotBefore = 0;
  private session: Session | null = null;
  private ports: Ports | null = null;
  private flight: Promise<void> | null = null;
  private lastAcceptedFlight: Promise<void> | null = null;
  // Another tab's version can be adopted before its refresh reaches the UI.
  // A failed refresh must not make a still-visible old sale preview valid again.
  private readonly unappliedSharedState = new WeakSet<Session>();
  private authenticating = false;
  private confirmedAttributeRules = false;
  private changingBuild = false;
  systemPoolRules: 1 | 2 = 1;
  mailEnabled = false;
  managedUpdates = false;
  private async authorized<T>(path: string, body?: object): Promise<T> {
    const session = this.session;
    if (!session || session.needsReauth) throw new Error('请重新登录');
    const response = await this.fetcher(this.apiBaseUrl + path, {
      method: body ? 'POST' : 'GET', cache: 'no-store', signal: AbortSignal.timeout(15000),
      headers: { ...this.rulesHeaders(), Authorization: 'Bearer ' + session.token,
        ...(body ? {'Content-Type': 'application/json'} : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const result = await response.json();
    if (session !== this.session) throw new Error('账号已变化');
    if (!response.ok) throw new Error(result.message || '暂时无法连接服务器');
    return result;
  }
  getInbox = () => this.authorized<InboxLetter[]>('/api/inbox');
  private inboxRevision = 0;
  setInboxAttention = (inboxAttention: boolean) => {
    this.inboxRevision++;
    this.notify({ inboxAttention });
  };
  readLetter = (id: string) => this.authorized<{readAt: string}>('/api/inbox/' + encodeURIComponent(id) + '/read', {});
  rolloutTicket = () => this.authorized<{ticket: string | null}>('/api/updates/ticket');
  async claimLetter(id: string) {
    const s = this.session;
    if (!s || !s.profile || this.changingBuild || this.authenticating || this.flight || s.needsUpdate)
      throw new Error('请等待云端同步后重试');
    this.authenticating = true;
    this.notify({ busy: true });
    try {
      if (s.pendingActions.length) await this.syncSession();
      if (this.session !== s || s.pendingActions.length || s.needsUpdate || this.reconcileSharedQueue(s) !== 'same')
        throw new Error('请同步最新存档后再领取');
      try {
        await this.authorized('/api/inbox/' + encodeURIComponent(id) + '/claim', {
          baseVersion:s.version, actions:[], clientSkillSystemVersion:SKILL_SYSTEM_VERSION,
          clientPetRulesVersion:3, clientTribulationRulesVersion:1, clientAttributeRulesVersion:ATTRIBUTE_RULES_VERSION,
          clientQiV2:this.qiV2Capability ? 2 : undefined, clientQiEconomyRulesVersion:QI_ECONOMY_RULES_VERSION,
          clientNumericVersion:CULTIVATION_NUMERIC_VERSION, clientCultivationRulesVersion:CULTIVATION_RULES_VERSION,
        });
      } finally {
        // Fetch the authoritative snapshot even if the receipt was lost in transit.
        if (this.session === s) await this.syncSession();
      }
    } finally {
      this.authenticating = false;
      this.notify({ busy: false });
    }
  }
  private backendSupportsRules = false;
  private rulesHeaders(): Record<string, string> {
    return this.backendSupportsRules ? { 'X-Game-Rules': GAME_RULES_VERSION } : {};
  }
  /** Normal reloads wait for settlement. A 426 may only retain an exact durable queue. */
  async applyGameUpdate(reload: () => Promise<void>) {
    if (this.changingBuild || this.flight || this.authenticating) throw new Error('正在同步，请稍后再更新');
    const session = this.session;
    this.changingBuild = true;
    try {
      if (session?.pendingActions.length && !session.needsUpdate) await this.syncSession();
      if (session !== this.session || this.flight || this.authenticating) throw new Error('账号状态已变化，请稍后再试');
      if (session) {
        const saved = this.sharedSession(session);
        if (!saved || saved.version !== session.version || queueStamp(saved) !== queueStamp(session) ||
            saved.alchemySent !== session.alchemySent || saved.petReceiptVersion !== session.petReceiptVersion ||
            (session.pendingActions.length && !session.needsUpdate))
          throw new Error('还有操作未同步，请先核对云端回执');
      }
      await reload();
    } catch (error) {
      this.changingBuild = false;
      throw error;
    }
  }
  async retryRules() {
    const session = this.session;
    if (!session?.needsUpdate || this.flight || this.authenticating || this.changingBuild) return;
    this.authenticating = true;
    this.notify({ busy: true, message: '正在核对云端规则' });
    try {
      await this.checkAttributeRules(this.apiBaseUrl);
      this.confirmedAttributeRules = true;
      session.needsUpdate = false;
      this.notify({ message: '已核对云端规则' });
      if (session.profile) await this.syncSession();
    } catch (error) {
      this.notify({ message: error instanceof Error ? error.message : '暂时无法核对云端规则' });
    } finally {
      this.authenticating = false;
      this.notify({ busy: false });
    }
  }
  private qiCapability = false;
  private qiRulesDue = false;
  private qiV2Capability = false;
  private qiV2Due = false;
  private apiBaseUrl = '';
  private generation = 0;
  private spiritIntent: { action: ClientAction; expectation: SpiritExpectation } | null = null;
  private lastSuccessfulSyncAt = 0;
  private lastSyncWall = 0;
  private nextAutoSyncAt = 0;
  private retryFailures = 0;
  private serverEpoch = 0;
  private receivedMono = 0;
  private listeners = new Set<() => void>();
  private view: SyncView = {
    online: false,
    busy: false,
    username: '',
    playerNo: null,
    profile: null,
    message: '未登录',
    pending: 0,
    caveAssignmentsPending: false,
    equipmentSalePending: null,
    equipmentSaleOutcome: null,
    petPending: null,
    petOutcome: null,
    petUnconfirmed: null,
    spiritPending: null,
    qiActionPending: false,
    qiQuoteRefreshNeeded: false,
    qiActionNotice: '',
    spiritOutcome: null,
    generation: 0,
    authenticated: false,
    needsReauth: false,
    needsUpdate: false,
  };
  constructor(
    private storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>,
    private fetcher: typeof fetch,
    private clock = Date.now,
    private monotonic = () => performance.now(),
    defaultApiBaseUrl = import.meta.env.VITE_API_BASE_URL ?? '',
  ) {
    this.apiBaseUrl = normalizeApiBaseUrl(defaultApiBaseUrl);
    try {
      const saved = this.storage.getItem(API_BASE_KEY);
      if (saved !== null) {
        this.apiBaseUrl = normalizeApiBaseUrl(saved);
        if (saved !== this.apiBaseUrl) this.storage.setItem(API_BASE_KEY, this.apiBaseUrl);
      }
    } catch {
      /* A bad preference must not silently change the built-in endpoint. */
    }
  }
  getApiBaseUrl = () => this.apiBaseUrl;
  setApiBaseUrl(value: string) {
    const next = normalizeApiBaseUrl(value);
    if (next === this.apiBaseUrl) return;
    if (this.changingBuild || this.authenticating || this.flight) throw new Error('正在连接云籍，请稍候再切换服务器');
    if (this.session?.pendingActions.length)
      throw new Error('仍有待同步操作，请先手动保存到原服务器');
    // Save the preference before removing credentials. If removal fails, restore
    // the old preference; restore() independently rejects mismatched origins.
    this.storage.setItem(API_BASE_KEY, next);
    try {
      this.storage.removeItem(SESSION_KEY);
    } catch {
      try {
        this.storage.setItem(API_BASE_KEY, this.apiBaseUrl);
      } catch {
        /* fail closed on reload */
      }
      throw new Error('无法清除旧会话，请检查浏览器存储');
    }
    const wasOnline = !!this.session;
    this.generation++;
    this.session = null;
    this.apiBaseUrl = next;
    this.confirmedAttributeRules = false;
    this.serverEpoch = 0;
    this.receivedMono = 0;
    this.retryFailures = 0;
    this.nextAutoSyncAt = 0;
    this.notify({
      authenticated: false,
      needsReauth: false,
      busy: false,
      message: '服务器已切换，请重新登录',
    });
    if (wasOnline) this.ports?.reset?.();
  }
  // 拒绝回执没有 qiActionCommit。只用本次 HTTP 请求的身份关联失败，绝不据此认定成功。
  private readonly rejectedRequests = new WeakMap<SyncResponse, string>();
  rejectedRequestId = (response: SyncResponse) => this.rejectedRequests.get(response);
  getPendingRequestId = () => this.session?.qiRequestId;
  /** A failed request may remain queued for recovery even when the network is idle. */
  hasBlockingWrite = () => !!this.session && !ordinaryQueue(this.session);
  hasUnsettledAction = () => !!this.session?.pendingActions.some(requiresImmediateSync);
  /** Wait for the existing write only. Do not start a retry or submit a second
   * write if its result was lost, rejected, or superseded by another window. */
  async waitForSettlement() {
    const flight = this.flight, session = this.session;
    if (!flight || !session) return false;
    await flight;
    if (this.lastAcceptedFlight !== flight || this.flight || session !== this.session ||
        !this.view.authenticated || this.view.busy || this.view.pending || this.view.qiQuoteRefreshNeeded) return false;
    try {
      const current = this.sharedSession(session);
      return !!current && current.version === session.version && queueStamp(current) === queueStamp(session);
    } catch { return false; }
  }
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
    const session = this.session;
    const petPending = session?.pendingActions.find(action => action.kind === 'pet') ?? null;
    this.view = {
      ...this.view,
      inboxAttention: this.view.generation === this.generation ? this.view.inboxAttention : false,
      online: !!this.session,
      username: this.session?.user.username ?? '',
      profile: this.session?.profile ?? null,
      playerNo: this.session?.profile?.playerNo ?? this.session?.user.playerNo ?? null,
      pending: this.session?.pendingActions.length ?? 0,
      caveAssignmentsPending:
        this.session?.pendingActions.some((action) => action.kind === 'assign') ?? false,
      equipmentSalePending: this.session?.pendingActions.find(
        (action) => action.kind === 'sellEquipmentInstances',
      )?.instanceIds ?? null,
      generation: this.generation,
      needsUpdate: !!this.session?.needsUpdate,
      qiActionPending: this.session?.pendingActions.some(hasQiActionQuote) ?? false,
      qiQuoteRefreshNeeded: this.session?.qiQuoteRefreshNeeded === true,
      petPending,
      petUnconfirmed: session && petPending && session.petReceiptVersion !== undefined
        ? {action: petPending, baseVersion: session.version, observedVersion: session.petReceiptVersion,
          requestId: session.qiRequestId} : null,
      spiritPending: this.session?.pendingActions.find(isSpiritAction) ?? null,
      ...(this.view.generation === this.generation ? {} : {
        equipmentSaleOutcome: null, petOutcome: null, spiritOutcome: null, qiActionNotice: '',
      }),
      ...patch,
    };
    for (const f of this.listeners) f();
  }
  private persist() {
    if (this.session) this.storage.setItem(SESSION_KEY, JSON.stringify(this.session));
    else this.storage.removeItem(SESSION_KEY);
  }
  private sharedSession(session: Session) {
    const raw = this.storage.getItem(SESSION_KEY);
    if (raw === null) return null;
    const current = JSON.parse(raw) as Session;
    return current.user.id === session.user.id &&
      gameRulesOf(current) === gameRulesOf(session) &&
      normalizeApiBaseUrl(current.apiBaseUrl ?? '') === this.apiBaseUrl ? current : null;
  }
  private reconcileSharedQueue(session: Session, attemptedActions?: readonly ClientAction[]): 'same' | 'updated' | 'review' {
    const current = this.sharedSession(session);
    if (!current) throw new Error('共享云籍已切换，请重新登录后操作');
    if (current.version < session.version) {
      if (current.pendingActions.length) throw new Error('另一窗口有较早的待办，请在该窗口核对并保存');
      return 'same';
    }
    if (current.version === session.version && queueStamp(current) === queueStamp(session)) return 'same';
    const receipt = current.lastOrdinaryCommit;
    const unverified = session.pendingActions.length > 0 && !(receipt &&
      receipt.baseVersion === session.version && receipt.version > session.version && receipt.version <= current.version &&
      receipt.stamp === queueStamp(session));
    if (unverified) this.quarantine(session, attemptedActions);
    const {version, state, pendingActions, pendingQueueId, lastOrdinaryCommit,
      qiRequestId, qiSpiritConfirmation, qiQuoteRefreshNeeded, petReceiptVersion, alchemySent} = current;
    Object.assign(session, {version, state, pendingActions, pendingQueueId, lastOrdinaryCommit,
      qiRequestId, qiSpiritConfirmation, qiQuoteRefreshNeeded, petReceiptVersion, alchemySent});
    this.unappliedSharedState.add(session);
    return unverified ? 'review' : 'updated';
  }
  private persistSyncResult(next: Session, baseVersion: number, sentStamp: string, recoveredPrefix = false) {
    const current = this.sharedSession(next);
    if (!current || current.version > next.version) return;
    const hasQueuedWork = current.pendingActions.length || current.qiQuoteRefreshNeeded || next.pendingActions.length;
    // Only consume the exact queue sent by this window. Empty snapshots may
    // still move forward after a second window has already consumed that queue.
    // A correlated prefix receipt can settle the same reduced request even if
    // its other window stored it against an earlier revision.
    const matchesBase = current.version === baseVersion || (recoveredPrefix && current.version < baseVersion);
    if (hasQueuedWork && (!matchesBase || queueStamp(current) !== sentStamp)) return;
    const receipt = current.lastOrdinaryCommit;
    if (receipt && receipt.version > (next.lastOrdinaryCommit?.version ?? 0)) next.lastOrdinaryCommit = receipt;
    this.storage.setItem(SESSION_KEY, JSON.stringify(next));
  }
  attach(ports: Ports) {
    this.ports = ports;
  }
  private quarantine(session: Session, attemptedActions?: readonly ClientAction[]) {
    if (!session.pendingActions.length) return false;
    const owner = encodeURIComponent(session.user.id);
    const server = encodeURIComponent(session.apiBaseUrl ?? '');
    const key = `${SYNC_QUARANTINE_PREFIX}:${server}:${owner}:${session.version}:${session.clientAttributeRulesVersion ?? 0}:${session.clientSkillSystemVersion ?? 'legacy26'}:${session.clientQiEconomyRulesVersion ?? 0}`;
    // Preserve old intentions and their source state, without copying credentials.
    const snapshot = JSON.stringify({
      baseVersion: session.version, actions: session.pendingActions, state: session.state, qiRequestId: session.qiRequestId,
      pendingQueueId: session.pendingQueueId,
      qiSpiritConfirmation: session.qiSpiritConfirmation,
      ...(gameRulesOf(session) === GAME_RULES_VERSION ? {} : {
        clientGameRulesVersion: gameRulesOf(session), petReceiptVersion: session.petReceiptVersion,
        alchemySent: session.alchemySent, qiQuoteRefreshNeeded: session.qiQuoteRefreshNeeded,
      }),
      attemptedActions,
    });
    const previous = this.storage.getItem(key);
    if (previous === null) this.storage.setItem(key, snapshot);
    else if (previous !== snapshot) {
      // An earlier rules transition can have archived a different queue with the same baseVersion.
      let index = 1;
      while (this.storage.getItem(`${key}:${index}`) !== null) index++;
      this.storage.setItem(`${key}:${index}`, snapshot);
    }
    return true;
  }
  private hasLegacyRules(session: Session) {
    return gameRulesOf(session) !== GAME_RULES_VERSION ||
      (session.clientPetRulesVersion!==3 && session.pendingActions.some(a=>a.kind==='pet')) || (session.clientTribulationRulesVersion !== 1 && session.pendingActions.some(a => a.kind === 'midBreakthrough' || a.kind === 'realmBreakthrough')) ||
      session.clientAttributeRulesVersion !== ATTRIBUTE_RULES_VERSION ||
      session.clientSkillSystemVersion !== SKILL_SYSTEM_VERSION ||
      session.clientNumericVersion !== CULTIVATION_NUMERIC_VERSION ||
      session.clientCultivationRulesVersion !== CULTIVATION_RULES_VERSION ||
      (this.qiV2Due && session.state?.qiEconomyRulesVersion !== 2 && session.pendingActions.length > 0) ||
      (this.qiRulesDue && (session.clientQiEconomyRulesVersion !== QI_ECONOMY_RULES_VERSION ||
        (!session.state?.qiEconomyRulesVersion && session.pendingActions.length > 0)));
  }

  private isolateLegacyQueue(session: Session) {
    const changingRules = gameRulesOf(session) !== GAME_RULES_VERSION;
    if (!this.hasLegacyRules(session) || (!changingRules && session.petReceiptVersion !== undefined)) return false;
    if (changingRules) {
      // Never re-submit a previously sent transaction under different rules.
      const stored = this.sharedSession(session);
      if (!stored || stored.version !== session.version || queueStamp(stored) !== queueStamp(session))
        throw new Error('其他窗口的进度已变化，请刷新后核对');
    }
    const marker = {
      state: session.state, petReceiptVersion: session.petReceiptVersion,
      clientGameRulesVersion: session.clientGameRulesVersion,
      alchemySent: session.alchemySent,
      clientPetRulesVersion: session.clientPetRulesVersion,
      clientTribulationRulesVersion: session.clientTribulationRulesVersion,
      clientAttributeRulesVersion: session.clientAttributeRulesVersion,
      clientQiEconomyRulesVersion: session.clientQiEconomyRulesVersion,
      clientSkillSystemVersion: session.clientSkillSystemVersion,
      clientNumericVersion: session.clientNumericVersion,
      clientCultivationRulesVersion: session.clientCultivationRulesVersion,
      pendingActions: session.pendingActions,
      pendingQueueId: session.pendingQueueId,
      qiRequestId: session.qiRequestId,
      qiSpiritConfirmation: session.qiSpiritConfirmation,
      qiQuoteRefreshNeeded: session.qiQuoteRefreshNeeded,
    };
    try {
      const isolated = this.quarantine(session);
      Object.assign(session, {
        clientGameRulesVersion: GAME_RULES_VERSION, alchemySent: undefined,
        ...(changingRules ? { state: null, petReceiptVersion: undefined } : {}),
        clientPetRulesVersion: 3, clientTribulationRulesVersion: 1,
        clientAttributeRulesVersion: ATTRIBUTE_RULES_VERSION,
        clientQiEconomyRulesVersion: this.qiCapability ? QI_ECONOMY_RULES_VERSION : undefined,
        clientSkillSystemVersion: SKILL_SYSTEM_VERSION,
        clientNumericVersion: CULTIVATION_NUMERIC_VERSION,
        clientCultivationRulesVersion: CULTIVATION_RULES_VERSION,
        pendingActions: [],
        pendingQueueId: undefined,
        qiRequestId: undefined,
        qiSpiritConfirmation: undefined,
        qiQuoteRefreshNeeded: undefined,
      });
      this.persist();
      return isolated;
    } catch {
      Object.assign(session, marker);
      throw new Error('无法隔离旧操作，原队列已保留，请检查浏览器存储后重试');
    }
  }

  private async checkAttributeRules(apiBaseUrl: string) {
    const response = await this.fetcher(`${apiBaseUrl}/health`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(20000),
    });
    if (response.status === 404 || response.status === 426)
      throw new AttributeRulesMismatch(UPDATE_MESSAGE);
    if (!response.ok) throw new Error('暂时无法核对云端属性规则，请稍后再试');
    const rules = await response.json().catch(() => null);
    this.systemPoolRules = rules?.systemPoolRules === 2 ? 2 : 1;
    this.mailEnabled = rules?.inbox === 1;
    this.managedUpdates = rules?.managedUpdates === true;
    this.backendSupportsRules = rules?.gameRulesVersion !== undefined;
    if (!matchesGameRules(rules?.gameRulesVersion))
      throw new AttributeRulesMismatch(UPDATE_MESSAGE);
    if (rules?.attributeRulesVersion !== ATTRIBUTE_RULES_VERSION || rules?.skillSystemVersion !== SKILL_SYSTEM_VERSION)
      throw new AttributeRulesMismatch(UPDATE_MESSAGE);
    if ((rules.qiEconomyCapability !== undefined && rules.qiEconomyCapability !== QI_ECONOMY_RULES_VERSION) ||
        (rules.qiEconomyRulesVersion !== undefined && ![1,2].includes(rules.qiEconomyRulesVersion)) ||
        (rules.qiV2Capability !== undefined && rules.qiV2Capability !== 2))
      throw new AttributeRulesMismatch(UPDATE_MESSAGE);
    if (rules.tribulationRulesVersion !== undefined && rules.tribulationRulesVersion !== 1)
      throw new AttributeRulesMismatch(UPDATE_MESSAGE);
    this.qiV2Capability = rules.qiV2Capability === 2;
    this.qiV2Due = rules.qiEconomyRulesVersion === 2;
    if ((this.qiV2Due || this.session?.state?.qiV2) && !this.qiV2Capability)
      throw new AttributeRulesMismatch(UPDATE_MESSAGE);
    this.qiCapability = rules.qiEconomyCapability === QI_ECONOMY_RULES_VERSION;
    this.qiRulesDue = this.qiV2Due || rules.qiEconomyRulesVersion === QI_ECONOMY_RULES_VERSION;
    if ((this.qiRulesDue || this.session?.state?.qiEconomyRulesVersion) &&
        (!this.qiCapability || rules.qiSyncProtocol !== QI_SYNC_PROTOCOL))
      throw new AttributeRulesMismatch(UPDATE_MESSAGE);
  }
  restore() {
    if (this.authenticating || this.session || this.flight) return;
    try {
      const raw = this.storage.getItem(SESSION_KEY);
      if (!raw) return;
      const s = JSON.parse(raw) as Session;
      if (
        !s ||
        typeof s.token !== 'string' ||
        (s.apiBaseUrl !== undefined && typeof s.apiBaseUrl !== 'string') ||
        normalizeApiBaseUrl(s.apiBaseUrl ?? '') !== this.apiBaseUrl ||
        typeof s.user?.id !== 'string' ||
        !Number.isSafeInteger(s.version) ||
        !Array.isArray(s.pendingActions) ||
        s.pendingActions.length > 100 ||
        (s.pendingQueueId !== undefined && !qiRequestIdSchema.safeParse(s.pendingQueueId).success) ||
        (s.qiRequestId !== undefined && !qiRequestIdSchema.safeParse(s.qiRequestId).success) ||
        (s.alchemySent !== undefined && (s.alchemySent !== true || !s.pendingActions.some(isWorkshopAction))) ||
        (s.petReceiptVersion !== undefined && (
          (s.petReceiptVersion !== null && (!Number.isSafeInteger(s.petReceiptVersion) || s.petReceiptVersion <= s.version)) ||
          !s.pendingActions.some(action => action.kind === 'pet'))) ||
        (s.qiQuoteRefreshNeeded !== undefined && typeof s.qiQuoteRefreshNeeded !== 'boolean') ||
        (s.needsReauth !== undefined && typeof s.needsReauth !== 'boolean') ||
        (s.needsUpdate !== undefined && typeof s.needsUpdate !== 'boolean') ||
        (s.clientAttributeRulesVersion !== undefined && !Number.isSafeInteger(s.clientAttributeRulesVersion)) ||
        (s.clientNumericVersion !== undefined && !Number.isSafeInteger(s.clientNumericVersion)) ||
        (s.clientCultivationRulesVersion !== undefined && !Number.isSafeInteger(s.clientCultivationRulesVersion)) ||
        (s.clientQiEconomyRulesVersion !== undefined && !Number.isSafeInteger(s.clientQiEconomyRulesVersion)) ||
        (s.clientGameRulesVersion !== undefined && typeof s.clientGameRulesVersion !== 'string') ||
        (s.clientSkillSystemVersion !== undefined && typeof s.clientSkillSystemVersion !== 'string') ||
        (s.profile !== undefined && s.profile !== null && !validProfile(s.profile)) ||
        (!this.hasLegacyRules(s) && !s.pendingActions.every((a) => clientActionSchema.safeParse(a).success))
      )
        throw new Error('bad session');
      // Check the server before changing durable queue provenance.
      if (s.state && gameRulesOf(s) === GAME_RULES_VERSION) {
        s.state = purgeRetiredItems(s.state);
        decodeSyncState(s.state);
      }
      // Re-probe /health on a fresh boot, including after a hot update or rollback.
      s.apiBaseUrl = this.apiBaseUrl;
      s.needsUpdate = false;
      this.session = s;
      // Restore the pre-transaction authoritative character so the player can
      // reach the same Dan Hall while the original receipt is still missing.
      if (s.alchemySent && s.state && !this.hasLegacyRules(s)) this.ports?.apply(decodeSyncState(s.state));
      this.notify({
        needsReauth: !!s.needsReauth,
        message: s.needsReauth ? '登录已失效，队列已保留，请重新登录'
          : '正在恢复云端存档',
      });
      if (s.profile) void this.autoSync('restore');
      else if (!s.needsReauth) void this.refreshProfile();
    } catch {
      this.session = null;
      this.notify({ message: '在线会话无法恢复，原队列已保留，请检查浏览器存储后刷新' });
    }
  }
  private versionFields() {
    return {
      clientSkillSystemVersion: SKILL_SYSTEM_VERSION,
      clientQiV2: this.qiV2Capability ? 2 : undefined,
      clientQiEconomyRulesVersion: this.qiCapability ? QI_ECONOMY_RULES_VERSION : undefined,
    };
  }
  /**
   * 登录：账号不存在且 createIfMissing 时返回 'not_found'，不建号，交由界面二次确认后再 register。
   * 其他失败抛出 AuthError。
   */
  login(username: string, password: string, createIfMissing = false) {
    return this.establish('login', { username, password, createIfMissing });
  }
  /** 注册新账号：必须带设备号，服务端校验设备与 IP 上限。 */
  async register(username: string, password: string, deviceId: string) {
    await this.establish('register', { username, password, deviceId });
  }
  private async establish(mode: 'login' | 'register', fields: Record<string, unknown>): Promise<'ok' | 'not_found'> {
    if (this.flight) throw new Error('同步进行中，请稍候');
    if (this.changingBuild || this.authenticating) throw new Error('账号认证中，请稍候');
    // 认证与同步共用互斥边界，覆盖响应头到响应体解析及新会话首同步。
    this.authenticating = true;
    this.notify({ busy: true });
    try {
      this.confirmedAttributeRules = false;
      try {
        await this.checkAttributeRules(this.apiBaseUrl);
      } catch (error) {
        if (error instanceof AttributeRulesMismatch) this.holdForUpdate();
        throw error;
      }
      this.confirmedAttributeRules = true;
      const response = await this.fetcher(`${this.apiBaseUrl}/api/auth/${mode}`, {
        method: 'POST',
        headers: { ...this.rulesHeaders(), 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(20000),
        body: JSON.stringify({ ...fields, ...this.versionFields() }),
      });
      const data = await response.json().catch(() => ({}));
      if (mode === 'login' && response.status === 404 && data.code === 'ACCOUNT_NOT_FOUND') return 'not_found';
      if (!response.ok) {
        const message = response.status === 429 && !data.code ? '操作过于频繁，请稍后再试' : data.message ?? '登录失败';
        throw new AuthError(message, response.status, data.code);
      }
      if (data.attributeRulesVersion !== ATTRIBUTE_RULES_VERSION || data.skillSystemVersion !== SKILL_SYSTEM_VERSION ||
          (this.qiCapability && data.qiEconomyCapability !== QI_ECONOMY_RULES_VERSION) ||
          (this.qiV2Capability && data.qiV2Capability !== 2)) {
        this.holdForUpdate();
        throw new AttributeRulesMismatch(UPDATE_MESSAGE);
      }
      const previous = this.session;
      if (previous?.pendingActions.length && previous.user.id !== data.user.id) {
        // 同一服务器确认同名账号已换 ID，原账号已删除。隔离旧队列，绝不对新角色重放。
        if (!previous.needsReauth || previous.user.username !== data.user.username ||
            normalizeApiBaseUrl(previous.apiBaseUrl ?? '') !== this.apiBaseUrl)
          throw new Error('当前账号仍有待同步操作，请先保存再切换账号');
        this.quarantine(previous);
      }
      const sameAccount = previous?.user.id === data.user.id ? previous : null;
      if (!sameAccount) this.ports?.reset?.();
      this.generation++;
      this.session = {
        apiBaseUrl: this.apiBaseUrl,
        token: data.token,
        user: data.user,
        profile: validProfile(data.profile) ? data.profile : null,
        version: sameAccount ? sameAccount.version : data.version,
        pendingActions: sameAccount ? sameAccount.pendingActions : [],
        state: sameAccount ? sameAccount.state : null,
        pendingQueueId: sameAccount?.pendingQueueId,
        lastOrdinaryCommit: sameAccount?.lastOrdinaryCommit,
        qiRequestId: sameAccount?.qiRequestId,
        petReceiptVersion: sameAccount?.petReceiptVersion,
        alchemySent: sameAccount?.alchemySent,
        qiSpiritConfirmation: sameAccount?.qiSpiritConfirmation,
        qiQuoteRefreshNeeded: sameAccount?.qiQuoteRefreshNeeded,
        clientGameRulesVersion: sameAccount ? sameAccount.clientGameRulesVersion : GAME_RULES_VERSION,
        clientQiEconomyRulesVersion: sameAccount?.clientQiEconomyRulesVersion,
        needsReauth: false,
        needsUpdate: false,
        clientPetRulesVersion: sameAccount ? sameAccount.clientPetRulesVersion : 3,
        clientTribulationRulesVersion: sameAccount ? sameAccount.clientTribulationRulesVersion : 1,
        clientAttributeRulesVersion: sameAccount ? sameAccount.clientAttributeRulesVersion : ATTRIBUTE_RULES_VERSION,
        clientSkillSystemVersion: sameAccount ? sameAccount.clientSkillSystemVersion : SKILL_SYSTEM_VERSION,
        clientNumericVersion: sameAccount ? sameAccount.clientNumericVersion : CULTIVATION_NUMERIC_VERSION,
        clientCultivationRulesVersion: sameAccount ? sameAccount.clientCultivationRulesVersion : CULTIVATION_RULES_VERSION,
      };
      try {
        this.persist();
      } catch {
        this.session = previous;
        throw new Error('无法保存登录会话，请检查浏览器存储');
      }
      this.retryFailures = 0;
      this.nextAutoSyncAt = this.monotonic();
      this.serverEpoch = 0;
      this.receivedMono = 0;
      if (!this.session.profile) {
        this.notify({ authenticated: false, needsReauth: false, qiActionNotice: '', message: '请先定道号、入仙途' });
        return 'ok';
      }
      this.notify({ authenticated: false, needsReauth: false, qiActionNotice: '', message: '正在读取云端存档' });
      await this.syncSession();
      return 'ok';
    } finally {
      this.authenticating = false;
      this.notify({ busy: false });
    }
  }
  /** 一次性创建角色；成功后立即拉取创角时刻的初始存档。 */
  async createProfile(input: { displayName: string; gender: string; avatarId: string }) {
    const session = this.session;
    if (!session) throw new Error('请先登录云籍');
    if (session.profile) throw new Error('已创建过角色');
    if (this.changingBuild || this.authenticating || this.flight) throw new Error('正在连接云籍，请稍候');
    this.authenticating = true;
    this.notify({ busy: true });
    try {
      if (!this.confirmedAttributeRules) {
        try {
          await this.checkAttributeRules(this.apiBaseUrl);
          this.confirmedAttributeRules = true;
        } catch (error) {
          if (error instanceof AttributeRulesMismatch) this.holdForUpdate();
          throw error;
        }
      }
      const response = await this.fetcher(`${this.apiBaseUrl}/api/profile`, {
        method: 'POST',
        headers: { ...this.rulesHeaders(), 'Content-Type': 'application/json', Authorization: `Bearer ${session.token}` },
        signal: AbortSignal.timeout(20000),
        body: JSON.stringify({ ...input, ...this.versionFields() }),
      });
      const data = await response.json().catch(() => ({}));
      if (session !== this.session) throw new Error('账号已切换');
      if (response.status === 426) this.holdForUpdate();
      if (response.status === 409 && data.code === 'PROFILE_EXISTS') {
        // 另一台设备已经创角：以服务端为准刷新资料。
        this.authenticating = false;
        await this.refreshProfile();
        return;
      }
      if (response.status === 401 && data.code === 'ACCOUNT_DELETED') {
        this.leaveDeletedAccount(session);
        return;
      }
      if (response.status === 401 || response.status === 403) {
        session.needsReauth = true;
        this.persist();
        this.notify({ needsReauth: true, message: '登录已失效，请重新登录' });
        throw new AuthError('登录已失效，请重新登录', response.status);
      }
      if (!response.ok || !validProfile(data.profile))
        throw new AuthError(data.message ?? '创建角色失败，请稍后重试', response.status, data.code);
      session.profile = data.profile;
      session.version = data.version;
      session.state = null;
      session.pendingActions = [];
      this.generation++;
      this.persist();
      this.nextAutoSyncAt = this.monotonic();
      this.notify({ message: '正在读取云端存档' });
    } finally {
      this.authenticating = false;
      this.notify({ busy: false });
    }
    await this.syncSession();
  }
  /** 从服务端刷新角色资料（恢复会话、或别处已创角时）。 */
  async refreshProfile() {
    const session = this.session;
    if (!session || this.changingBuild || this.authenticating) return;
    try {
      const response = await this.fetcher(`${this.apiBaseUrl}/api/auth/me`, {
        headers: { Authorization: `Bearer ${session.token}` },
        signal: AbortSignal.timeout(20000),
      });
      const data = await response.json().catch(() => ({}));
      if (session !== this.session) return;
      if (response.status === 401 && data.code === 'ACCOUNT_DELETED') {
        this.leaveDeletedAccount(session);
        return;
      }
      if (response.status === 401 || response.status === 403) {
        session.needsReauth = true;
        this.persist();
        this.notify({ authenticated: false, needsReauth: true, message: '登录已失效，请重新登录' });
        return;
      }
      if (!response.ok) throw new Error();
      session.profile = validProfile(data.profile) ? data.profile : null;
      this.persist();
      this.notify({ message: session.profile ? '正在读取云端存档' : '请先定道号、入仙途' });
      if (session.profile) await this.syncSession();
    } catch {
      if (session === this.session) this.notify({ message: '暂时无法连接云端，请检查网络后重试' });
    }
  }

  logout() {
    if (this.changingBuild || this.authenticating) throw new Error('账号认证中，请稍候');
    if (this.flight) throw new Error('同步进行中，请稍候');
    if (this.session?.pendingActions.length) throw new Error('仍有待同步操作，请先同步后再退出');
    // 先移除持久凭证，再清空内存中的角色。
    this.storage.removeItem(SESSION_KEY);
    this.clearSession('已退出登录');
  }
  private leaveDeletedAccount(session: Session) {
    // 仅服务端确认原用户不存在时才解除待办阻塞。其他窗口可能已经登录新账号。
    this.quarantine(session);
    const current = this.sharedSession(session);
    if (current) {
      if (queueStamp(current) !== queueStamp(session)) this.quarantine(current);
      this.storage.removeItem(SESSION_KEY);
    }
    this.clearSession('账号已删除，请重新登录或注册');
  }
  private clearSession(message: string) {
    this.generation++;
    this.session = null;
    this.serverEpoch = 0;
    this.retryFailures = 0;
    this.nextAutoSyncAt = 0;
    this.notify({
      authenticated: false,
      needsReauth: false,
      message,
      qiActionNotice: '',
      busy: false,
    });
    this.ports?.reset?.();
  }
  queue(raw: unknown): QueueResult | undefined {
    return this.queueBatch([raw]);
  }
  submitSpiritAction(action: SpiritAction) {
    if (this.changingBuild || this.authenticating) return { ok: false, message: '账号认证中，请稍候' };
    if (!this.session) return undefined;
    if (this.view.spiritPending) return { ok: false, message: '上一笔灵根操作仍待确认' };
    const player = this.ports?.getPlayer();
    const expectation = player && describeSpiritAction(player, action);
    if (!player || !expectation) return { ok: false, message: '条件已变化，请重新核对' };
    const result = this.queueBatch([withQiActionQuote(player, action)], expectation);
    if (result?.ok && !requiresImmediateSync(action)) void this.syncNow();
    return result;
  }
  takeSpiritOutcome() {
    const outcome = this.view.spiritOutcome;
    if (outcome) this.notify({ spiritOutcome: null });
    return outcome;
  }
  queueBatch(
    raw: readonly unknown[],
    spiritExpectation?: SpiritExpectation,
  ): QueueResult | undefined {
    if (this.changingBuild || this.authenticating) return { ok: false, message: '账号认证中，请稍候' };
    if (!this.session) return undefined;
    if (this.session.needsUpdate) return {ok:false,message:UPDATE_MESSAGE};
    if (!this.view.authenticated) return { ok: false, message: '请先恢复登录与权威存档' };
    const actions: ClientAction[] = [];
    for (const input of raw) {
      const parsed = clientActionSchema.safeParse(input);
      if (!parsed.success) return { ok: false, message: '操作参数无效' };
      actions.push(parsed.data);
    }
    const immediate = actions.some(requiresImmediateSync);
    if (!actions.length || (immediate && actions.length !== 1))
      return { ok: false, message: '操作参数无效' };
    // 丹器按独立请求号结算。换装等普通操作不锁开炉按钮，提交时先保存前序，
    // 避免开炉被拒时一并回滚换装。复用下方的等待、去重和账号切换保护。
    const saveBeforeWorkshop = this.session.pendingActions.length > 0 && actions.some(isWorkshopAction);
    if (saveBeforeWorkshop || this.flight || this.session.qiQuoteRefreshNeeded || this.hasUnsettledAction() ||
        this.session.petReceiptVersion !== undefined) {
      const session = this.session, epoch = this.generation;
      const key = JSON.stringify([epoch, actions]);
      if (!this.flight) {
        if (this.monotonic() < this.retryNotBefore)
          return {ok:false, message:'服务器繁忙，稍后自动恢复，本次未提交'};
        void this.syncSession();
      }
      // 不重复投递同一手势。新指令等原回执后再按最新存档核价，不并发改写同一版本。
      if (actions.some(a => session.pendingActions.some(b => JSON.stringify(a) === JSON.stringify(b))) ||
          this.deferred.has(key)) return {ok:false,message:'该操作已提交，无需重复点击'};
      if (this.deferred.size >= 8) return {ok:false,message:'网络较慢，本次未提交'};
      const completion = (async (): Promise<QueueResult> => {
        const earlier = [...this.deferred.values()];
        if (earlier.length && (await Promise.all(earlier)).some(result => !result.ok))
          return {ok:false,message:'前序请求未完成，本次未提交'};
        if (this.flight && !await this.waitForSettlement())
          return {ok:false,message:'未能核实云端进度，本次未提交'};
        if (epoch !== this.generation || session !== this.session || this.flight ||
            this.hasUnsettledAction() || session.qiQuoteRefreshNeeded || session.petReceiptVersion !== undefined)
          return {ok:false,message:'进度已变化，请重新操作'};
        return this.queueBatch(actions, spiritExpectation) ?? {ok:false,message:'请重新登录'};
      })().finally(() => this.deferred.delete(key));
      this.deferred.set(key,completion);
      return {ok:true,pending:true,message:'',completion};
    }
    let sharedUpdated: boolean;
    try {
      const reconciliation = this.reconcileSharedQueue(this.session, actions);
      sharedUpdated = reconciliation !== 'same';
      if (reconciliation === 'review') {
        void this.syncSession(true, true);
        return {ok:false,message:REVIEW_QUEUE};
      }
    } catch (error) {
      return {ok:false,message:error instanceof Error ? error.message : '无法核对共享进度，操作未加入队列'};
    }
    // 他窗叛门、洗清仇恨或晋升都可能改变当前窗口所见的宗门货价。
    if (this.unappliedSharedState.has(this.session) && actions.some(a => a.kind === 'sect' && a.command.type === 'buy')) {
      if (ordinaryQueue(this.session)) void this.syncNow();
      else this.notify();
      return {ok:false,message:'其他窗口的宗门进度已变化，尚未购买。请同步后重新选购。'};
    }
    if (this.unappliedSharedState.has(this.session) && actions.some(a => a.kind === 'sellEquipmentInstances')) {
      // A review belongs to the exact instances shown in this window. Never
      // rebase a sale onto another tab's lock/refine, or include its writes.
      if (ordinaryQueue(this.session)) void this.syncNow();
      else this.notify();
      return {ok:false,message:'其他窗口的装备或进度有变化，尚未出售。请同步后重新选择。'};
    }
    if (!ordinaryQueue(this.session)) return {ok:false,message:'请先同步另一窗口的待办，再确认本次操作'};
    const queue = this.session.pendingActions;
    const previousLength = queue.length;
    if (previousLength + actions.length > 100)
      return { ok: false, message: '待同步操作已满，请先手动保存' };
    const quoted = actions.find(hasQiActionQuote);
    let player = sharedUpdated ? this.session.state : this.ports?.getPlayer();
    if (player && sharedUpdated) {
      for (const action of queue) {
        const result = replayAction(player, action, {keyLow:0,keyHigh:0});
        if (!result.ok) {
          void this.syncNow();
          return {ok:false,message:'请先同步另一窗口的待办，再确认本次操作'};
        }
        player = result.nextState;
      }
    }
    let preview = immediate ? undefined : player ?? undefined;
    if (preview) {
      for (const action of actions) {
        const result = replayAction(preview, action, { keyLow: 0, keyHigh: 0 });
        if (!result.ok) return { ok: false, message: '条件不足，操作未加入队列' };
        preview = result.nextState;
      }
    }
    if (quoted) {
      const expectation = player && isSpiritAction(quoted) ? describeSpiritAction(player, quoted) : null;
      if (!player || !replayAction(player, quoted, {keyLow:0,keyHigh:0}).ok ||
          (spiritExpectation && JSON.stringify(expectation) !== JSON.stringify(spiritExpectation))) {
        if (sharedUpdated) void this.syncNow();
        return {ok:false,message:'条件已变化，请重新核对并确认报价'};
      }
      spiritExpectation = expectation ?? spiritExpectation;
    }
    try {
      const current = this.sharedSession(this.session);
      if (!current || current.version > this.session.version || queueStamp(current) !== queueStamp(this.session)) {
        void this.syncNow();
        return {ok:false,message:'共享待办已更新，请同步后重新确认'};
      }
    } catch {
      return {ok:false,message:'无法核对共享进度，操作未加入队列'};
    }
    const previousRequestId = this.session.qiRequestId;
    const previousQueueId = this.session.pendingQueueId;
    const previousConfirmation = this.session.qiSpiritConfirmation;
    this.session.pendingQueueId = requestId();
    if (quoted || actions.some(requiresProgressionReceipt) || actions.some(action =>
      action.kind === 'pet' || isWorkshopAction(action)
    )) {
      const id = this.session.pendingQueueId;
      this.session.qiRequestId = id;
      this.session.qiSpiritConfirmation = spiritExpectation && quoted && 'quote' in quoted && quoted.quote
        ? {requestId:id, quote:quoted.quote, expectation:spiritExpectation} : undefined;
    }
    queue.push(...actions);
    try {
      this.persist();
    } catch {
      queue.length = previousLength;
      this.session.pendingQueueId = previousQueueId;
      this.session.qiRequestId = previousRequestId;
      this.session.qiSpiritConfirmation = previousConfirmation;
      return { ok: false, message: '无法保存操作队列，请检查浏览器存储' };
    }
    this.ports?.queued?.(this.session.pendingQueueId);
    if (spiritExpectation) this.spiritIntent = { action: actions[0], expectation: spiritExpectation };
    if (preview) this.ports?.apply(preview);
    this.notify({
      message: '待同步',
      ...(actions.some(hasQiActionQuote) ? { qiActionNotice: '' } : {}),
      ...(spiritExpectation ? { spiritOutcome: null } : {}),
      ...(actions.some(action => action.kind === 'pet') ? {petOutcome: null} : {}),
      ...(actions.some((action) => action.kind === 'sellEquipmentInstances')
        ? { equipmentSaleOutcome: null }
        : {}),
    });
    if (immediate) void this.syncSession();
    return {
      ok: true,
      pending: true,
      requestId: this.session.qiRequestId,
      // The control already reflects busy/pending. Do not announce an enqueue
      // as a completed action over the scene.
      message: '',
    };
  }
  syncNow = (): Promise<void> => {
    if (this.changingBuild || this.authenticating) return this.flight ?? Promise.resolve();
    if (this.deferred.size) {
      const epoch = this.generation;
      return Promise.all([...this.deferred.values()]).then(results => {
        if (epoch !== this.generation || results.some(result => !result.ok)) return;
        return this.flight ?? (this.session?.pendingActions.length ? this.syncSession() : undefined);
      });
    }
    return this.syncSession();
  };
  private syncSession(allowFollowup = true, review = false): Promise<void> {
    if (this.flight) return this.flight;
    if (!this.session || this.session.needsUpdate || !this.session.profile) return Promise.resolve();
    const epoch = this.generation,
      session = this.session,
      apiBaseUrl = this.apiBaseUrl;
    const isCurrent = () => epoch === this.generation && session === this.session && apiBaseUrl === this.apiBaseUrl;
    // 自动冷却按真实请求推进，不能只按最后成功时间判断。人工重试可越过冷却。
    clearTimeout(this.retryTimer);
    this.nextAutoSyncAt = this.monotonic() + SYNC_INTERVAL_MS;
    this.notify({ busy: true, message: '同步中' });
    this.flight = (async () => {
      let retryAfterMs = 0;
      let needsFollowup = false;
      try {
        if (!this.confirmedAttributeRules) {
          await this.checkAttributeRules(apiBaseUrl);
          if (!isCurrent()) return;
          this.confirmedAttributeRules = true;
        }
        if (!this.hasLegacyRules(session)) {
          try {
            const current = this.sharedSession(session);
            if (!current) throw new Error('共享云籍已切换，请重新登录后操作');
            // On an advanced base the original quoted request may still recover
            // its receipt. Never resubmit a replaced quote on an equal base.
            if (ordinaryQueue(session) || (!session.qiQuoteRefreshNeeded &&
                current.version === session.version && queueStamp(current) !== queueStamp(session))) {
              review = this.reconcileSharedQueue(session) === 'review' || review;
            }
          }
          catch (error) {
            // Let syncSession install the flight before a local storage error unwinds it.
            await Promise.resolve();
            throw error;
          }
        }
        const baseVersion = session.version;
        // Storage failures must pass through the same queued-flight cleanup as network failures.
        if (this.hasLegacyRules(session)) await Promise.resolve();
        const isolatedLegacy = this.isolateLegacyQueue(session);
        if (isolatedLegacy) this.notify({ message: '已保留旧操作记录，正在读取权威存档' });
        const refreshingQuote = session.qiQuoteRefreshNeeded === true;
        const inboxRevision = this.inboxRevision;
        const sent = [...session.pendingActions];
        const sentQueueId = session.pendingQueueId;
        const sentStamp = queueStamp(session);
        const sentOrdinary = sent.length > 0 && ordinaryQueue(session);
        const qiRequestId = session.qiRequestId;
        const quotedIndex = sent.findIndex(hasQiActionQuote);
        const quoted = sent[quotedIndex];
        const replaySeed = {keyLow:0,keyHigh:0};
        // Rebuild the original quote inputs from the durable pre-request save.
        // The live view may already have advanced, or the browser may have reopened.
        let quotePlayer = session.state;
        for (const action of sent.slice(0, Math.max(0, quotedIndex))) {
          if (!quotePlayer) break;
          const result = replayAction(quotePlayer, action, replaySeed);
          quotePlayer = result.ok ? result.nextState : null;
        }
        const predicted = quoted && quotePlayer ? replayAction(quotePlayer, quoted, replaySeed).detail : undefined;
        const quotedSpirit = quoted && isSpiritAction(quoted) ? quoted : null;
        const prefixSync = refreshingQuote && !quoted && sent.length > 0;
        const spiritIntent = this.spiritIntent;
        const spiritIndex = spiritIntent ? sent.indexOf(spiritIntent.action) : -1;
        const sentSpirit = sent.some(isSpiritAction);
        const alchemyIndex=sent.findIndex(isWorkshopAction);
        const alchemyAction=sent[alchemyIndex];
        const previouslySentAlchemy=session.alchemySent===true;
        if(alchemyAction && !previouslySentAlchemy) {
          const current=this.sharedSession(session);
          if(!current || current.version!==baseVersion || queueStamp(current)!==sentStamp)
            throw new Error('丹器原请求已在另一窗口变化，请核对后重试');
          this.storage.setItem(SESSION_KEY,JSON.stringify({...session,alchemySent:true}));
          session.alchemySent=true;
        }
        const petIndex = sent.findIndex(action => action.kind === 'pet');
        const petAction = sent[petIndex];
        if (petAction && session.petReceiptVersion === undefined) {
          let current: Session | null;
          try {
            current = this.sharedSession(session);
          } catch {
            await Promise.resolve();
            throw new Error('无法读取灵兽交易恢复信息，原操作尚未发送');
          }
          if (!current || current.version !== baseVersion || queueStamp(current) !== sentStamp) {
            await Promise.resolve();
            throw new Error('灵兽原请求已在另一窗口更新，请核对该窗口的同步结果');
          }
          if (current.petReceiptVersion !== undefined) session.petReceiptVersion = current.petReceiptVersion;
        }
        const previouslySentPet = session.petReceiptVersion !== undefined;
        if (petAction && !previouslySentPet) {
          try {
            // A tab can disappear before any response or failure callback runs.
            this.storage.setItem(SESSION_KEY, JSON.stringify({...session, petReceiptVersion: null}));
          } catch {
            await Promise.resolve();
            throw new Error('无法保存灵兽交易恢复信息，原操作尚未发送');
          }
          session.petReceiptVersion = null;
        }
        const holdPetReceipt = (version?: number): never => {
          if (isCurrent()) {
            const observed = typeof version === 'number' && Number.isSafeInteger(version) && version > baseVersion
              ? version : undefined;
            session.petReceiptVersion = observed === undefined
              ? session.petReceiptVersion ?? null
              : Math.max(session.petReceiptVersion ?? 0, observed);
            try {
              this.persistSyncResult(session, baseVersion, sentStamp);
            } catch {
              // The original queue was persisted before sending.
            }
            this.notify({petOutcome: null});
          }
          throw new Error(PET_RECEIPT_UNCONFIRMED);
        };
        const saleAction = sent.find((action) => action.kind === 'sellEquipmentInstances');
        const submittedSaleIds = saleAction ? new Set(saleAction.instanceIds) : null;
        const r = await this.fetcher(`${apiBaseUrl}/api/sync/gongfa-v1`, {
          method: 'POST',
          headers: {
            ...this.rulesHeaders(),
            'Content-Type': 'application/json',
            Authorization: `Bearer ${session.token}`,
          },
          signal: AbortSignal.timeout(8000),
          body: JSON.stringify({ baseVersion, actions: sent, qiRequestId, clientSkillSystemVersion: SKILL_SYSTEM_VERSION,
            clientPetRulesVersion: 3, clientTribulationRulesVersion: 1,
        clientAttributeRulesVersion: ATTRIBUTE_RULES_VERSION,
            clientQiV2:this.qiV2Capability ? 2 : undefined,
            clientQiEconomyRulesVersion: this.qiRulesDue || session.state?.qiEconomyRulesVersion
              ? QI_ECONOMY_RULES_VERSION : undefined, clientNumericVersion:CULTIVATION_NUMERIC_VERSION, clientCultivationRulesVersion:CULTIVATION_RULES_VERSION }),
        }).catch((error: unknown) => {
          if (petAction) holdPetReceipt();
          throw error;
        });
        if (!isCurrent()) return;
        if (r.status === 426 || r.status === 404) {
          if (r.status === 426 && this.qiCapability && !this.qiV2Due && allowFollowup) {
            const wasDue = this.qiRulesDue;
            // The server may have crossed its fixed instant since the cached preflight.
            // Refresh read-only, then quarantine and issue an empty migration sync.
            await this.checkAttributeRules(apiBaseUrl);
            if (!isCurrent()) return;
            if (this.qiV2Due || (!wasDue && this.qiRulesDue)) {
              needsFollowup = true;
              return;
            }
          }
          this.holdForUpdate();
          return;
        }
        const data = (await r.json().catch((error: unknown) => {
          if (!(error instanceof SyntaxError)) {
            if (petAction && r.ok) holdPetReceipt();
            throw error;
          }
          return null;
        })) as SyncResponse | null;
        // json() is also an async boundary. Check the same session before touching clocks or flags.
        if (!isCurrent()) return;
        const isAuthoritative = data && typeof data === 'object' &&
          ('attributeRulesVersion' in data || 'state' in data);
        if (data?.state?.numericVersion === 3 && data.tribulationRulesVersion !== 1) {
          this.holdForUpdate(); return;
        }
        if ((isAuthoritative || (data && [200, 409, 422].includes(r.status))) &&
            (data?.attributeRulesVersion !== ATTRIBUTE_RULES_VERSION || data.skillSystemVersion !== SKILL_SYSTEM_VERSION ||
              (this.qiCapability && data.qiEconomyCapability !== QI_ECONOMY_RULES_VERSION))) {
          this.holdForUpdate();
          return;
        }
        if (r.status === 401 && data && typeof data === 'object' && 'code' in data && data.code === 'ACCOUNT_DELETED') {
          this.leaveDeletedAccount(session);
          return;
        }
        if (r.status === 401 || r.status === 403) {
          session.needsReauth = true;
          // 缓存不可写时仍须在内存中暂停自动请求；队列和原版本不变。
          try {
            this.persistSyncResult(session, baseVersion, sentStamp);
          } catch {
            /* 不以存储失败解除登录失效标记。 */
          }
          this.notify({
            authenticated: false,
            needsReauth: true,
            message: '登录已失效，队列已保留，请重新登录',
          });
          return;
        }
        if (r.status === 428) {
          // 服务端认为尚未创角（例如资料被清空）：回到创角页，队列保留。
          session.profile = null;
          try { this.persist(); } catch { /* 内存状态已足够拦截后续同步 */ }
          this.notify({ authenticated: false, message: '请先定道号、入仙途' });
          return;
        }
        if (r.status === 423 || r.status === 429 || r.status >= 500) {
          if (!isAuthoritative) this.confirmedAttributeRules = false;
          retryAfterMs = this.retryAfter(r);
          throw new Error('服务暂忙，操作已保留，将退避重试；也可手动保存');
        }
        if (petAction && r.status === 200 && (!data?.state || !Array.isArray(data.actionResults)))
          holdPetReceipt(data?.version);
        if (
          ![200, 409, 422].includes(r.status) ||
          !data?.state ||
          !Array.isArray(data.actionResults) ||
          !Number.isSafeInteger(data.version) ||
          !Number.isSafeInteger(data.serverNow) ||
          (data.pendingMs !== undefined &&
            (!Number.isInteger(data.pendingMs) || data.pendingMs < 0 || data.pendingMs >= 1000))
        )
          throw new Error('服务回执异常，操作已保留');
        if ((data.qiEconomyRulesVersion !== undefined && ![1,2].includes(data.qiEconomyRulesVersion))
            || (this.qiV2Capability && data.qiV2Capability !== 2) ||
            ((session.state?.qiEconomyRulesVersion ?? 0) > (data.state.qiEconomyRulesVersion ?? 0)) ||
            (data.economicRulesVersion !== undefined && data.economicRulesVersion !== CULTIVATION_RULES_VERSION) ||
            (data.state.cultivationRulesVersion !== undefined && ![1,2].includes(data.state.cultivationRulesVersion)) ||
            (session.state?.cultivationRulesVersion === 2 && data.state.cultivationRulesVersion !== 2) ||
            (data.economicVersion !== undefined && ![2,3].includes(data.economicVersion)) ||
            (data.state.numericVersion !== undefined && ![1,2,3].includes(data.state.numericVersion)) ||
            (session.state?.numericVersion === 3 && data.state.numericVersion !== 3)) {
          this.holdForUpdate();
          return;
        }
        // 同版本、无提交回执的权威拒绝证明未扣费，首次响应丢失后也可以结束等待。
        const workshopRejected = r.status === 409 && data.version === baseVersion && !data.qiActionCommit;
        if(alchemyAction && previouslySentAlchemy && !r.ok && !workshopRejected)
          throw new Error('丹器原请求结果仍待核对，已保留原操作');
        if(r.ok && alchemyAction?.kind==='growth' && alchemyAction.command.type==='alchemy') {
          const command=alchemyAction.command;
          const receipt=data.state.alchemy?.lastReceipt;
          const actual=data.actionResults[alchemyIndex] as typeof receipt;
          if(!validAlchemy(data.state) || !receipt || !actual || actual.kind!=='alchemy' || actual.actionId!==command.actionId || actual.quote!==command.quote ||
             actual.command!==command.intent.type || receipt.actionId!==command.actionId || JSON.stringify(receipt)!==JSON.stringify(actual) ||
             (command.intent.type==='collect' && (actual.batches!==1 || actual.quantity<8 || actual.quantity>14 || !actual.itemId ||
               !ALCHEMY.recipes.some(r=>r.itemId===actual.itemId))) ||
             (command.intent.type==='buyManual' && (actual.quantity!==1 || actual.batches!==0 || actual.itemId!==null || !data.state.alchemy?.learnedRecipes?.includes(command.intent.recipeId))) ||
             (command.intent.type==='buyPill' && (actual.quantity!==command.intent.quantity || actual.batches!==0 || actual.itemId!==command.intent.itemId)) ||
             data.qiActionCommit?.requestId!==qiRequestId || data.qiActionCommit?.version!==baseVersion+1 ||
             !Number.isSafeInteger(actual.quantity) || actual.quantity<0 || !Number.isSafeInteger(actual.batches) || actual.batches<0 ||
             (command.intent.type==='craft' && (actual.itemId!==ALCHEMY.recipes.find(recipe=>recipe.id===(command.intent.type==='craft'?command.intent.recipeId:''))?.itemId || actual.batches<1 || actual.batches>command.intent.batches || (actual.quantity!==0 && (actual.quantity<actual.batches*8 || actual.quantity>actual.batches*12)) || (actual.quantity===0 && data.state.alchemy?.job!=null && (data.state.alchemy.job.recipeId!==command.intent.recipeId || data.state.alchemy.job.quantities.length!==actual.batches)))))
            throw new Error('丹堂回执未确认，已保留原请求，正在自动确认');
          if(command.intent.type==='craft' && actual.quantity===0) {
            const recipe=ALCHEMY.recipes.find(recipe=>recipe.id===(command.intent.type==='craft'?command.intent.recipeId:''))!;
            const job=data.state.alchemy?.job;
            const craftedBefore=session.state?.alchemy?.crafted[String(recipe.rank)]??0;
            const craftedAfter=data.state.alchemy?.crafted[String(recipe.rank)]??0;
            const minimum=job?job.quantities.slice(0,job.delivered).reduce((sum,q)=>sum+q,0):actual.batches*8;
            if((!previouslySentAlchemy && (!job || job.elapsedMs!==0 || job.delivered!==0)) || craftedAfter-craftedBefore<minimum)
              throw new Error('炼丹进度未确认，已保留原请求，正在自动确认');
          }
        }
        if(r.ok && alchemyAction?.kind==='growth' && alchemyAction.command.type==='forging') {
          const command=alchemyAction.command,receipt=data.state.forging?.lastReceipt;
          const actual=data.actionResults[alchemyIndex] as typeof receipt;
          const expected=command.intent.type==='collect'?command.intent.recipeId:command.intent.type==='craft'?forgingRecipes.find(recipe=>recipe.id===(command.intent.type==='craft'?command.intent.recipeId:''))?.itemId:command.intent.type==='refine'?(data.state.inventory.find(i=>i.instanceId===(command.intent.type==='refine'?command.intent.instanceId:0))??Object.values(data.state.equipmentSlots).find(i=>i?.instanceId===(command.intent.type==='refine'?command.intent.instanceId:0)))?.itemId:null;
          if(!validForging(data.state)||!receipt||!actual||actual.kind!=='forging'||actual.actionId!==command.actionId||actual.quote!==command.quote||
            actual.command!==command.intent.type||JSON.stringify(receipt)!==JSON.stringify(actual)||actual.itemId!==expected||
            data.qiActionCommit?.requestId!==qiRequestId||data.qiActionCommit?.version!==baseVersion+1||
            command.intent.type==='buyManual'&&!data.state.forging?.manualRanks.includes(command.intent.rank))
            throw new Error('炼器回执未确认，已保留原请求，正在自动确认');
          if(command.intent.type==='collect' && (data.state.forging?.job ||
             actual.instanceId!==command.intent.instanceId || data.state.forging?.completedInstanceId!==actual.instanceId ||
             !data.state.inventory.some(item=>item.itemId===expected)))
            throw new Error('取器结果未确认，请核对纳戒');
          if(command.intent.type==='craft'&&actual.timed) {
            const job=data.state.forging?.job;
            if(job?(job.recipeId!==command.intent.recipeId||job.instanceId!==actual.instanceId||(!previouslySentAlchemy&&job.remainingMs!==forgingDurationMs(command.intent.recipeId))):(!previouslySentAlchemy||data.state.forging?.completedInstanceId!==actual.instanceId))
              throw new Error('炼器进度未确认，已保留原请求，正在自动确认');
          }
        }
        const qiCommit = data.qiActionCommit;
        const correlatedCommit = qiCommit && (prefixSync
          ? Number.isSafeInteger(qiCommit.version) && qiCommit.version > 0
          : qiCommit.version === baseVersion + 1) &&
          qiCommit.requestId === qiRequestId && data.version >= qiCommit.version &&
          data.actionResults.length === sent.length;
        if (r.ok && qiRequestId && sent.some(requiresProgressionReceipt) &&
            (!correlatedCommit || !validBattleReceipts(sent, data.actionResults))) {
          // 保留原请求和存档基线，交给现有退避重试。服务端会按同一请求号恢复已提交的战报。
          throw new Error('正在自动恢复本次操作的回执。');
        }
        if (petAction?.kind === 'pet' && r.status === 200 &&
            (data.version < baseVersion + 1 || (qiRequestId !== undefined && !correlatedCommit) ||
             data.actionResults.length !== sent.length ||
             !matchPetReceipt(petAction, data.actionResults[petIndex]) ||
             (data.state.pets?.actionSerial ?? 0) < petAction.actionId || !validPetSave(purgeRetiredItems(data.state))))
          holdPetReceipt(data.version);
        if (petAction && previouslySentPet && r.status !== 200)
          throw new Error(PET_RECEIPT_UNCONFIRMED);
        if ((quoted || prefixSync) && r.ok && !correlatedCommit)
          throw new Error('操作回执无法核对，待查证请求已保留');
        if (r.ok && quoted && (quoted.kind === 'recruitServant' || quoted.kind === 'exchangeQiPool' ||
            (quotePlayer?.qiV2 && quoted.kind === 'upgradeFacility')) &&
            (!correlatedCommit || !matchesQiReceipt(quoted,predicted,data.actionResults[quotedIndex])))
          throw new Error('洞府或灵池回执仍待核对，原请求已保留');
        const decoded = decodeSyncState(data.state);
        const storedConfirmation = session.qiSpiritConfirmation;
        const quotedSpiritExpectation = quotedSpirit && 'quote' in quotedSpirit &&
          (storedConfirmation && storedConfirmation.requestId === qiRequestId &&
              storedConfirmation.quote === quotedSpirit.quote &&
              storedConfirmation.expectation?.kind === quotedSpirit.kind
            ? storedConfirmation.expectation
            : quotePlayer && qiActionQuote(quotePlayer, quotedSpirit) === quotedSpirit.quote
              ? describeSpiritAction(quotePlayer, quotedSpirit, false) : null);
        const quotedSpiritOutcome = r.ok && quotedSpiritExpectation && qiCommit
          ? matchSpiritReceipt(quotedSpiritExpectation, data.actionResults[quotedIndex], decoded, data.version > qiCommit.version)
          : null;
        if (r.ok && quotedSpirit && (!quotedSpiritOutcome || quotedSpiritOutcome.kind === 'unconfirmed'))
          throw new Error('培养回执与原报价不符，待查证请求已保留');
        const rulesActive = data.economicRulesVersion === 2 || decoded.cultivationRulesVersion === 2;
        const awaitingGongfa = decoded.skillSystemVersion === undefined && r.status === 409;
        if (!awaitingGongfa && !validLoadoutState(decoded))
          throw new Error('功法存档无法校验，操作已保留');
        const qiVersion = data.qiEconomyRulesVersion ?? decoded.qiEconomyRulesVersion;
        const qiActive = qiVersion !== undefined;
        this.qiV2Due ||= qiVersion === 2;
        this.qiRulesDue ||= qiActive;
        const awaitingMigration = (qiActive && qiVersion !== decoded.qiEconomyRulesVersion) || (data.economicVersion === 3 && decoded.numericVersion !== 3) ||
          (rulesActive && decoded.cultivationRulesVersion !== 2) || awaitingGongfa;
        const oldEconomyIntent = sent.length > 0 &&
          ((data.economicVersion === 3 && session.state?.numericVersion !== 3) ||
           (rulesActive && session.state?.cultivationRulesVersion !== 2) ||
           (qiActive && session.state?.qiEconomyRulesVersion !== qiVersion));
        if (oldEconomyIntent || awaitingGongfa) this.quarantine(session);
        const staleOrdinary = r.status === 409 && sentOrdinary && !oldEconomyIntent && !awaitingMigration &&
          !!decoded.qiEconomyRulesVersion && data.version !== baseVersion;
        if (staleOrdinary) this.quarantine(session);
        if (r.ok && sentOrdinary && data.version === baseVersion + 1 && data.actionResults.length === sent.length)
          session.lastOrdinaryCommit = {baseVersion, version:data.version, stamp:sentStamp};
        session.clientGameRulesVersion = GAME_RULES_VERSION;
        session.clientPetRulesVersion = 3;
        session.clientTribulationRulesVersion = 1;
        if (this.qiCapability) session.clientQiEconomyRulesVersion = QI_ECONOMY_RULES_VERSION;
        const checkedShared = r.status === 409 && quoted ? this.sharedSession(session) : null;
        const provenPrefix = !!qiCommit && qiCommit.requestId === qiRequestId && qiCommit.version <= data.version;
        const replacedQuote = r.status === 409 && !!quoted && (!checkedShared ||
          (queueStamp(checkedShared) !== sentStamp && !provenPrefix));
        if (replacedQuote && checkedShared && checkedShared.version > data.version && allowFollowup) {
          // That 409 was sent before the other window advanced. Query the
          // unchanged request at its old base so it can only recover a receipt.
          needsFollowup = true;
          return;
        }
        if (replacedQuote) {
          this.quarantine(session);
          review = true;
        }
        const refreshQuote = r.status === 409 && !replacedQuote && !awaitingMigration && !oldEconomyIntent &&
          (data.qiQuoteRefresh === true || (refreshingQuote && (!prefixSync || data.version !== baseVersion)));
        // A 409 proves the quoted batch did not commit. Keep the earlier actions
        // together with their ID so a dropped response can be recovered separately.
        const retained = refreshQuote ? (quoted ? sent.slice(0, quotedIndex) : prefixSync ? sent : []) : [];
        needsFollowup = (allowFollowup || (!!quoted && provenPrefix && retained.length > 0)) &&
          r.status === 409 && (awaitingMigration || refreshQuote);
        let petOutcome: PetActionOutcome | null = null;
        if (petAction?.kind === 'pet') {
          const receipt = r.status === 200 && data.actionResults.length === sent.length &&
            (decoded.pets?.actionSerial ?? 0) >= petAction.actionId
              ? matchPetReceipt(petAction, data.actionResults[petIndex]) : undefined;
          petOutcome = receipt
            ? {kind:'confirmed', actionId:petAction.actionId, version:data.version, receipt}
            : {kind:'rejected', actionId:petAction.actionId, version:data.version, reason:data.message ?? 'pet_rejected'};
          session.petReceiptVersion = undefined;
        }
        let equipmentSaleOutcome: EquipmentSaleOutcome | null = null;
        if (submittedSaleIds) {
          const receipts = data.actionResults.filter(isEquipmentSaleReceipt);
          const receipt = receipts[0];
          equipmentSaleOutcome = r.status !== 200
            ? { kind: 'reselect' }
            : receipts.length === 1 &&
                receipt.soldCount === submittedSaleIds.size &&
                receipt.instanceIds.every((id) => submittedSaleIds.has(id))
              ? { kind: 'sold', receipt }
              : { kind: 'unconfirmed' };
        }
        const qiActionNotice = replacedQuote ? REVIEW_QUEUE : refreshQuote
          ? retained.length ? '报价已失效，前序操作已保留，正在同步。' : '操作条件已变化，正在读取最新报价。'
          : refreshingQuote && r.ok
            ? (prefixSync ? '前序操作已同步。' : '') + '报价已更新，请重新预览并确认金额。'
          : prefixSync
            ? '前序操作未获服务器接受，请核对最新状态后重新操作。'
          : quoted
            ? r.status !== 200 ? data.message ?? '权威存档已更新，请核对操作结果。'
              : quotedSpiritOutcome || matchesQiReceipt(quoted, predicted, data.actionResults[quotedIndex])
                ? ''
                : '回执未能确认，请核对最新存档后再操作。'
            : undefined;
        const spiritOutcome: SpiritOutcome | null = !sentSpirit ? null
          : r.status !== 200 ? {kind: 'reselect', message: typeof data.message === 'string' ? data.message : undefined}
          : quotedSpiritOutcome || (spiritIndex >= 0 && spiritIntent && data.version === baseVersion + 1
            ? matchSpiritReceipt(spiritIntent.expectation, data.actionResults[spiritIndex], data.state)
            : {kind: 'unconfirmed'});
        if (retained.length) {
          // Persist the exact reduced request before allowing it onto the wire.
          const reduced = {
            ...session, version: data.version, state: decoded, pendingActions: retained,
            qiRequestId: qiRequestId ?? requestId(), qiSpiritConfirmation: undefined, qiQuoteRefreshNeeded: true,
          };
          try { this.persistSyncResult(reduced, baseVersion, sentStamp); }
          catch {
            needsFollowup = false;
            throw new Error('无法保存前序操作，原请求已保留，请检查浏览器存储后重试');
          }
          Object.assign(session, reduced);
        } else {
          session.version = data.version;
          session.state = decoded;
          session.pendingActions = [];
          session.alchemySent = undefined;
          session.pendingQueueId = undefined;
          session.qiRequestId = undefined;
          session.qiSpiritConfirmation = undefined;
          session.qiQuoteRefreshNeeded = refreshQuote || undefined;
        }
        if (sentSpirit) this.spiritIntent = null;
        this.serverEpoch = data.serverNow;
        this.receivedMono = this.monotonic();
        this.lastSuccessfulSyncAt = this.receivedMono;
        this.lastSyncWall = this.clock();
        this.retryNotBefore = 0;
        this.retryFailures = 0;
        const idle = r.ok && !sent.length && !retained.length && this.view.authenticated;
        this.nextAutoSyncAt = this.lastSuccessfulSyncAt + (idle ? IDLE_SYNC_INTERVAL_MS : SYNC_INTERVAL_MS);
        if (!awaitingGongfa) {
          if (!r.ok && qiRequestId) this.rejectedRequests.set(data, qiRequestId);
          this.ports?.apply(decoded, data, sentQueueId);
          this.unappliedSharedState.delete(session);
        }
        let persisted = true;
        try {
          if (!retained.length)
            this.persistSyncResult(session, baseVersion, sentStamp, !!(prefixSync && r.ok && correlatedCommit));
        } catch {
          persisted = false;
        }
        if (r.ok && persisted && !review && !awaitingMigration && !oldEconomyIntent && !isolatedLegacy &&
            data.version === baseVersion + 1 && data.actionResults.length === sent.length &&
            (!qiRequestId || correlatedCommit)) this.lastAcceptedFlight = this.flight;
        this.notify({
          ...(inboxRevision === this.inboxRevision && typeof data.inboxAttention === 'boolean' ? { inboxAttention: data.inboxAttention } : {}),
          ...(petOutcome ? {petOutcome} : {}),
          ...(equipmentSaleOutcome ? { equipmentSaleOutcome } : {}),
          ...(spiritOutcome ? { spiritOutcome } : {}),
          ...(qiActionNotice === undefined ? {} : { qiActionNotice }),
          authenticated: !session.needsReauth && !awaitingMigration,
          needsReauth: !!session.needsReauth,
          message: !persisted
            ? '云端已保存，设备缓存写入失败，请检查浏览器存储'
            : awaitingMigration || oldEconomyIntent || isolatedLegacy ? '规则已调整，请核对最新进度后重新操作'
            : staleOrdinary || review ? REVIEW_QUEUE
            : session.needsReauth
              ? '已读取权威存档，请重新登录以恢复自动同步'
              : r.ok
                ? '已同步'
                : (data.message ?? '已恢复云端进度，未确认的操作已撤销'),
        });
      } catch (e) {
        // Synchronous adapter/storage failures must unwind after flight is assigned.
        await Promise.resolve();
        if (isCurrent() && e instanceof AttributeRulesMismatch) {
          this.holdForUpdate();
        } else if (isCurrent()) {
          this.retryFailures = Math.min(this.retryFailures + 1, 32);
          const delay = Math.min(
            SYNC_RETRY_MAX_MS,
            SYNC_INTERVAL_MS * 2 ** Math.min(this.retryFailures - 1, 3),
          );
          const urgent = this.hasUnsettledAction() || session.qiQuoteRefreshNeeded || session.petReceiptVersion !== undefined;
          const now = this.monotonic();
          this.retryNotBefore = now + retryAfterMs;
          const wait = Math.max(retryAfterMs, urgent ? Math.min(60000, 2000 * 2 ** (this.retryFailures - 1)) : delay);
          this.nextAutoSyncAt = now + wait;
          if (urgent) this.retryTimer = setTimeout(() => {
            // 只重放持久化的同一请求，切换页面或应用退到后台也无需玩家手动核对。
            if (isCurrent()) void this.autoSync('heartbeat');
          }, wait + 10);
          this.notify({
            message: e instanceof Error ? e.message : '网络暂不可用，队列已保留',
          });
        }
      } finally {
        this.flight = null;
        if (isCurrent()) this.notify({ busy: this.authenticating });
        if (needsFollowup && isCurrent()) await this.syncSession(false);
      }
    })();
    return this.flight;
  }
  private holdForUpdate() {
    if (!this.session) return;
    this.confirmedAttributeRules = false;
    this.session.needsUpdate = true;
    try {
      this.persistSyncResult(this.session, this.session.version, queueStamp(this.session));
    } catch {
      /* The in-memory write gate remains closed. */
    }
    this.notify({authenticated:false,message:UPDATE_MESSAGE});
  }
  private retryAfter(response: Response): number {
    const raw = response.headers.get('Retry-After');
    if (!raw) return 0;
    const seconds = Number(raw);
    const delay =
      Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : Date.parse(raw) - this.now();
    return Number.isFinite(delay) ? Math.max(0, Math.min(SYNC_RETRY_MAX_MS, delay)) : 0;
  }
  /** 切屏去重只影响空闲拉取。恢复会话、手动同步和高价值操作仍独立触发。 */
  autoSync(trigger: 'heartbeat' | 'foreground' | 'restore' = 'heartbeat'): Promise<void> {
    if (this.changingBuild || this.authenticating || !this.session || !this.session.profile || (this.session.needsReauth || this.session.needsUpdate))
      return Promise.resolve();
    const now = this.monotonic();
    const queued = this.session.pendingActions.length > 0;
    const deadline = queued && !this.retryFailures
      ? Math.min(this.nextAutoSyncAt, this.lastSuccessfulSyncAt + SYNC_INTERVAL_MS)
      : this.nextAutoSyncAt;
    // Some devices suspend performance.now() during sleep. Wall time can only request a refresh.
    const recent = now - this.lastSuccessfulSyncAt < FOREGROUND_SYNC_COOLDOWN_MS;
    if (trigger === 'foreground' && !queued && this.view.authenticated && recent &&
        Math.abs(this.clock() - this.lastSyncWall) < FOREGROUND_SYNC_COOLDOWN_MS)
      return Promise.resolve();
    if (now < deadline && (trigger === 'heartbeat' || this.retryFailures > 0))
      return Promise.resolve();
    return this.syncNow();
  }
  heartbeat() {
    void this.autoSync('heartbeat');
  }
}
const lazyStorage = {
  getItem: (key: string) => localStorage.getItem(key),
  setItem: (key: string, value: string) => localStorage.setItem(key, value),
  removeItem: (key: string) => localStorage.removeItem(key),
};
export const syncClient = new SyncClient(lazyStorage, (...args) => fetch(...args));
