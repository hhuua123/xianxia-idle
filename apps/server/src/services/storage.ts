import type { PlayerState, ClientAction } from '@xianxia/shared';
export interface UserRecord {
  id: string;
  username: string;
  passwordHash: string;
  status: string;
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
export interface Storage {
  /** Returns the already activated cutover or durably records the first eligible proposal. */
  cultivationEffectiveAt(proposedAt?: number, id?: 3 | 4 | 5 | 6): Promise<number | null>;
  createUser(
    username: string,
    passwordHash: string,
    save: Omit<SaveRecord, 'userId'>,
  ): Promise<UserRecord | null>;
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
  ): Promise<boolean>;
  flag(userId: string, reason: string, detail: unknown): Promise<void>;
}
export interface SyncLock {
  acquire(userId: string): Promise<string | null>;
  release(userId: string, token: string): Promise<void>;
}
