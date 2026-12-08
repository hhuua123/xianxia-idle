import { randomUUID } from 'node:crypto';
import { createLegacySkillsState, getHistoricalBestiaryIds, type PlayerState } from '@xianxia/shared';
import type {
  Storage,
  SyncLock,
  SaveRecord,
  UserRecord,
  Audit,
  CultivationBackup,
  GongfaBackup,
} from '../src/services/storage';

export function beforeGongfa(state: PlayerState): PlayerState {
  const { skillSystemVersion, migrationStudyQiCredit, legacyCodexGrants, legacyBookAllowance, ...old } = state;
  return { ...old, skills: createLegacySkillsState() };
}
export class MemoryStorage implements Storage {
  users = new Map<string, UserRecord>();
  saves = new Map<string, SaveRecord>();
  flags: { userId: string; reason: string; detail: unknown }[] = [];
  logs: Audit[] = [];
  private actionHistory = new Map<string, Audit[]>();
  snapshots: SaveRecord[] = [];
  cultivationBackups = new Map<string, CultivationBackup>();
  rulesBackups = new Map<string, CultivationBackup>();
  qiBackups = new Map<string, CultivationBackup>();
  qiV2Backups = new Map<string, CultivationBackup>();
  gongfaBackups = new Map<string, GongfaBackup>();
  private activatedCultivationAt = new Map<number, number>();
  async cultivationEffectiveAt(proposedAt?: number, id: 3 | 4 | 5 | 6 = 3) {
    if (!this.activatedCultivationAt.has(id) && proposedAt !== undefined)
      this.activatedCultivationAt.set(id, proposedAt);
    return this.activatedCultivationAt.get(id) ?? null;
  }
  async createUser(
    username: string,
    passwordHash: string,
    save: Omit<SaveRecord, 'userId'>,
  ) {
    if ([...this.users.values()].some((u) => u.username === username)) return null;
    const user = { id: randomUUID(), username, passwordHash, status: 'active' };
    this.users.set(user.id, user);
    this.saves.set(user.id, structuredClone({ ...save, userId: user.id }));
    return user;
  }
  async findUser(username: string) {
    return [...this.users.values()].find((u) => u.username === username) ?? null;
  }
  async getUser(id: string) {
    return this.users.get(id) ?? null;
  }
  async getSave(id: string) {
    const s = this.saves.get(id);
    if (!s) throw new Error('missing save');
    return structuredClone(s);
  }
  async committedActions(userId: string, version: number) {
    return structuredClone(this.actionHistory.get(userId + ':' + version) ?? []);
  }
  async historicalBestiaryIds(userId:string) {
    return [...new Set([...this.actionHistory].filter(([key])=>key.startsWith(userId+':'))
      .flatMap(([,receipts])=>receipts.filter(r=>r.action.kind==='map'||r.action.kind==='pet').flatMap(r=>getHistoricalBestiaryIds(r.result))))].sort();
  }
  async committedQiRequest(userId: string, requestId: string) {
    for (const [key, receipts] of this.actionHistory) {
      const [owner, version] = key.split(':');
      if (owner === userId && receipts.some(receipt => receipt.qiRequestId === requestId))
        return {version:Number(version), receipts:structuredClone(receipts)};
    }
    return null;
  }
  async commit(
    expectedVersion: number,
    save: SaveRecord,
    logs: Audit[],
    snapshotReason: string | null,
    cultivationBackup?: CultivationBackup,
    rulesBackup?: CultivationBackup,
    gongfaBackup?: GongfaBackup,
    qiBackup?: CultivationBackup,
    qiV2Backup?: CultivationBackup,
  ) {
    if (this.saves.get(save.userId)?.version !== expectedVersion) return false;
    if (rulesBackup && this.rulesBackups.has(save.userId)) throw new Error('Duplicate cultivation rules migration');
    if (qiV2Backup && this.qiV2Backups.has(save.userId)) throw new Error("Duplicate Qi V2 migration");
    if (qiBackup && this.qiBackups.has(save.userId)) throw new Error('Duplicate Qi migration');
    if (gongfaBackup && this.gongfaBackups.has(save.userId)) throw new Error('Duplicate gongfa migration');
    if (cultivationBackup) {
      if (this.cultivationBackups.has(save.userId)) throw new Error('Duplicate cultivation migration');
      this.cultivationBackups.set(save.userId, structuredClone(cultivationBackup));
    }
    if (rulesBackup) this.rulesBackups.set(save.userId, structuredClone(rulesBackup));
    if (qiV2Backup) this.qiV2Backups.set(save.userId,structuredClone(qiV2Backup));
    if (qiBackup) this.qiBackups.set(save.userId, structuredClone(qiBackup));
    if (gongfaBackup) this.gongfaBackups.set(save.userId, structuredClone(gongfaBackup));
    this.saves.set(save.userId, structuredClone(save));
    this.logs.push(...structuredClone(logs));
    if (logs.length) this.actionHistory.set(save.userId + ':' + save.version, structuredClone(logs));
    if (snapshotReason) this.snapshots.push(structuredClone(save));
    return true;
  }
  async flag(userId: string, reason: string, detail: unknown) {
    this.flags.push({ userId, reason, detail });
  }
}
export class MemoryLock implements SyncLock {
  owners = new Map<string, string>();
  async acquire(id: string) {
    if (this.owners.has(id)) return null;
    const token = randomUUID();
    this.owners.set(id, token);
    return token;
  }
  async release(id: string, token: string) {
    if (this.owners.get(id) === token) this.owners.delete(id);
  }
}
