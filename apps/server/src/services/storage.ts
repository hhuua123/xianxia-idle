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
}
export interface Storage {
  createUser(
    username: string,
    passwordHash: string,
    save: Omit<SaveRecord, 'userId'>,
  ): Promise<UserRecord | null>;
  findUser(username: string): Promise<UserRecord | null>;
  getUser(id: string): Promise<UserRecord | null>;
  getSave(id: string): Promise<SaveRecord>;
  commit(
    expectedVersion: number,
    save: SaveRecord,
    logs: Audit[],
    snapshotReason: string | null,
  ): Promise<boolean>;
  flag(userId: string, reason: string, detail: unknown): Promise<void>;
}
export interface SyncLock {
  acquire(userId: string): Promise<string | null>;
  release(userId: string, token: string): Promise<void>;
}
