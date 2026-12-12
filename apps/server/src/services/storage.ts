import type { PlayerState, ClientAction } from '@xianxia/shared';
export interface UserRecord {
  id: string;
  username: string;
  passwordHash: string;
  status: string;
  playerNo: number;
  displayName: string | null;
  gender: string | null;
  avatarId: string | null;
}
export interface RegisterMeta {
  deviceId: string;
  ip: string;
  /** 服务端权威注册时间（毫秒），IP 时间窗按它计算。 */
  createdAt: number;
}
export interface ProfileInput {
  displayName: string;
  gender: 'male' | 'female';
  avatarId: string;
}
export interface SaveRecord {
  userId: string;
  version: number;
  state: PlayerState;
  lastSyncAt: number;
  /** 服务端独立保管的未满整秒余量，范围0..999。 */
  pendingMs: number;
  rngSeed: string;
  nonce: bigint;
}
export interface Audit {
  action: ClientAction;
  nonce: bigint;
  result: unknown;
  qiRequestId?: string;
}
export type ActionReceipt = Pick<Audit, 'action' | 'result' | 'qiRequestId'>;
export type CultivationBackup = Pick<SaveRecord, 'state' | 'version' | 'lastSyncAt' | 'pendingMs'>;
export type GongfaBackup = CultivationBackup & { sourceSnapshotHash: string };
export interface MailClaim {
  deliveryId: string;
  campaignId: string;
  gifts: import('@xianxia/shared').Gift[];
}
export interface Storage {
  /** Returns the already activated cutover or durably records the first eligible proposal. */
  cultivationEffectiveAt(proposedAt?: number, id?: 3 | 4 | 5 | 6): Promise<number | null>;
  createUser(
    username: string,
    passwordHash: string,
    save: Omit<SaveRecord, 'userId'>,
    meta: RegisterMeta,
  ): Promise<UserRecord | null>;
  /** 该设备累计注册的账号数。 */
  countDeviceRegistrations(deviceId: string): Promise<number>;
  /** 该 IP 自 since（毫秒）以来注册的账号数。 */
  countIpRegistrations(ip: string, since: number): Promise<number>;
  /** 一次性写入角色资料，同时把存档重置为创角时刻的初始存档；已有角色返回 null。 */
  createProfile(userId: string, profile: ProfileInput, save: Omit<SaveRecord, 'userId'>, now: number): Promise<UserRecord | null>;
  findUser(username: string): Promise<UserRecord | null>;
  getUser(id: string): Promise<UserRecord | null>;
  getSave(id: string): Promise<SaveRecord>;
  committedActions(userId: string, version: number): Promise<ActionReceipt[]>;
  /** Account-scoped historical enemy IDs, read once during bestiary backfill. */
  historicalBestiaryIds(userId: string): Promise<string[]>;
  committedQiRequest(userId: string, requestId: string): Promise<{ version: number; receipts: ActionReceipt[] } | null>;
  commit(
    expectedVersion: number,
    save: SaveRecord,
    logs: Audit[],
    snapshotReason: string | null,
    cultivationBackup?: CultivationBackup,
    rulesBackup?: CultivationBackup,
    gongfaBackup?: GongfaBackup,
    qiBackup?: CultivationBackup,
    qiV2Backup?: CultivationBackup,
    mail?: MailClaim,
  ): Promise<boolean>;
  flag(userId: string, reason: string, detail: unknown): Promise<void>;
}
export interface SyncLock {
  acquire(userId: string): Promise<string | null>;
  release(userId: string, token: string): Promise<void>;
}
