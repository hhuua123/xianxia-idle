import { PrismaClient, Prisma } from '@prisma/client';
import type { PlayerState } from '@xianxia/shared';
import type { Storage, SaveRecord, Audit } from './storage';
const json = (value: unknown): Prisma.InputJsonValue => JSON.parse(JSON.stringify(value));
export class PrismaStorage implements Storage {
  constructor(readonly db: PrismaClient) {}
  async createUser(username: string, passwordHash: string, save: Omit<SaveRecord, 'userId'>) {
    try {
      return await this.db.user.create({
        data: {
          username,
          passwordHash,
          save: {
            create: {
              version: save.version,
              stateJson: json(save.state),
              lastSyncAt: new Date(save.lastSyncAt),
              pendingMs: save.pendingMs,
              rngSeed: save.rngSeed,
              nonce: save.nonce,
            },
          },
        },
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return null;
      throw e;
    }
  }
  findUser(username: string) {
    return this.db.user.findUnique({ where: { username } });
  }
  getUser(id: string) {
    return this.db.user.findUnique({ where: { id } });
  }
  async getSave(userId: string): Promise<SaveRecord> {
    const s = await this.db.save.findUniqueOrThrow({ where: { userId } });
    return {
      userId,
      version: s.version,
      state: s.stateJson as unknown as PlayerState,
      lastSyncAt: s.lastSyncAt.getTime(),
      pendingMs: s.pendingMs,
      rngSeed: s.rngSeed,
      nonce: s.nonce,
    };
  }
  async commit(
    expectedVersion: number,
    s: SaveRecord,
    logs: Audit[],
    snapshotReason: string | null,
  ) {
    return this.db.$transaction(
      async (tx) => {
        // Database CAS remains the final fence if a Redis lease expires during work.
        const updated = await tx.save.updateMany({
          where: { userId: s.userId, version: expectedVersion },
          data: {
            version: s.version,
            stateJson: json(s.state),
            lastSyncAt: new Date(s.lastSyncAt),
            pendingMs: s.pendingMs,
            nonce: s.nonce,
          },
        });
        if (updated.count !== 1) return false;
        if (logs.length)
          await tx.actionLog.createMany({
            data: logs.map((l) => ({
              userId: s.userId,
              version: s.version,
              actionType: l.action.kind,
              payloadJson: json({ action: l.action, result: l.result }),
              nonce: l.nonce,
            })),
          });
        if (snapshotReason)
          await tx.saveSnapshot.create({
            data: {
              userId: s.userId,
              version: s.version,
              stateJson: json(s.state),
              reason: snapshotReason,
            },
          });
        return true;
      },
      { timeout: 15000 },
    );
  }
  async flag(userId: string, reason: string, detail: unknown) {
    await this.db.antiCheatFlag.create({
      data: { userId, reason, detailJson: json(detail), severity: 'warning' },
    });
  }
}
