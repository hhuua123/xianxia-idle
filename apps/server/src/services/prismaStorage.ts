import { PrismaClient, Prisma } from '@prisma/client';
import { GONGFA_MIGRATION_ID, isMonsterId, type PlayerState } from '@xianxia/shared';
import type { MailClaim, Storage, SaveRecord, Audit, ActionReceipt, CultivationBackup, GongfaBackup, RegisterMeta, ProfileInput } from './storage';
const json = (value: unknown): Prisma.InputJsonValue => JSON.parse(JSON.stringify(value));
export class PrismaStorage implements Storage {
  constructor(readonly db: PrismaClient) {}
  async cultivationEffectiveAt(proposedAt?: number, id: 3 | 4 | 5 | 6 = 3) {
    if (proposedAt === undefined)
      return (await this.db.cultivationEconomy.findUnique({where:{id}}))?.effectiveAt.getTime() ?? null;
    const effectiveAt = new Date(proposedAt);
    await this.db.cultivationEconomy.createMany({data:[{id,effectiveAt}],skipDuplicates:true});
    const row = await this.db.cultivationEconomy.findUniqueOrThrow({where:{id}});
    return row.effectiveAt.getTime();
  }
  async createUser(username: string, passwordHash: string, save: Omit<SaveRecord, 'userId'>, meta: RegisterMeta) {
    try {
      return await this.db.user.create({
        data: {
          username,
          passwordHash,
          registerDeviceId: meta.deviceId,
          registerIp: meta.ip,
          createdAt: new Date(meta.createdAt),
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
  countDeviceRegistrations(deviceId: string) {
    return this.db.user.count({ where: { registerDeviceId: deviceId } });
  }
  countIpRegistrations(ip: string, since: number) {
    return this.db.user.count({ where: { registerIp: ip, createdAt: { gte: new Date(since) } } });
  }
  async createProfile(userId: string, profile: ProfileInput, save: Omit<SaveRecord, 'userId'>, now: number) {
    return this.db.$transaction(async (tx) => {
      // 只有尚未定道号的账号能写入；条件更新保证并发请求只有一个成功。
      const claimed = await tx.user.updateMany({
        where: { id: userId, status: 'active', displayName: null },
        data: { ...profile, profileCreatedAt: new Date(now) },
      });
      if (claimed.count !== 1) return null;
      await tx.saveSnapshot.deleteMany({ where: { userId } });
      await tx.actionLog.deleteMany({ where: { userId } });
      await tx.save.update({
        where: { userId },
        data: {
          version: save.version,
          stateJson: json(save.state),
          lastSyncAt: new Date(save.lastSyncAt),
          pendingMs: save.pendingMs,
          rngSeed: save.rngSeed,
          nonce: save.nonce,
        },
      });
      return tx.user.findUniqueOrThrow({ where: { id: userId } });
    });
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
  async committedActions(userId: string, version: number) {
    const rows = await this.db.actionLog.findMany({
      where: { userId, version }, orderBy: { nonce: 'asc' }, select: { payloadJson: true },
    });
    return rows.map(row => row.payloadJson as unknown as ActionReceipt);
  }
  async historicalBestiaryIds(userId:string):Promise<string[]> {
    // Extract only enemy identities in SQL; do not load entire historical battle logs.
    const rows=await this.db.$queryRaw<{id:string|null}[]>`
      SELECT DISTINCT CASE WHEN jsonb_typeof(member.value) = 'string'
        THEN member.value#>>'{}' ELSE member.value->>'monsterId' END AS id
      FROM "action_logs" AS history
      CROSS JOIN LATERAL jsonb_array_elements(
        jsonb_path_query_array(history."payloadJson", '$.result.battles[*].report.roster[*] ? (@.side == "enemy")') ||
        jsonb_path_query_array(history."payloadJson", '$.result.report.roster[*] ? (@.side == "enemy")') ||
        jsonb_path_query_array(history."payloadJson", '$.result.bestiarySightings.seenIds[*]')
      ) AS member(value)
      WHERE history."userId" = ${userId} AND history."actionType" IN ('map', 'pet')
    `;
    return [...new Set(rows.map(row=>row.id).filter(isMonsterId))].sort();
  }
  async committedQiRequest(userId: string, requestId: string) {
    // Use the first commit if an older build left duplicate audit rows.
    const [commit] = await this.db.$queryRaw<{version: number}[]>`
      SELECT "version" FROM "action_logs"
      WHERE "userId" = ${userId} AND "payloadJson"->>'qiRequestId' = ${requestId}
      ORDER BY "version" LIMIT 1
    `;
    return commit ? {version:commit.version, receipts:await this.committedActions(userId, commit.version)} : null;
  }
  async commit(
    expectedVersion: number,
    s: SaveRecord,
    logs: Audit[],
    snapshotReason: string | null,
    cultivationBackup?: CultivationBackup,
    rulesBackup?: CultivationBackup,
    gongfaBackup?: GongfaBackup,
    qiBackup?: CultivationBackup,
    qiV2Backup?: CultivationBackup,
    mail?: MailClaim,
  ) {
    return this.db.$transaction(
      async (tx) => {
        const active = await tx.$queryRaw<{id:string}[]>`SELECT id FROM users WHERE id=${s.userId} AND status='active' FOR SHARE`;
        if (!active.length) return false;
        if (mail) {
          await tx.$queryRaw`SELECT id FROM ops_campaigns WHERE id=${mail.campaignId} FOR SHARE`;
          const delivery = await tx.opsDelivery.findFirst({
            where: {id:mail.deliveryId, userId:s.userId, campaignId:mail.campaignId, claimedAt:null,
              user:{displayName:{not:null}},
              campaign:{kind:'mail',status:'active',expiresAt:{gt:new Date()},gifts:{equals:json(mail.gifts)}}},
            select: {id:true},
          });
          if (!delivery) return false;
        }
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
        if (mail) {
          const now = new Date();
          const receipt = await tx.opsDelivery.updateMany({
            where: {id:mail.deliveryId, userId:s.userId, claimedAt:null},
            data: {claimedAt:now},
          });
          if (receipt.count !== 1) throw Error('邮件已处理');
          await tx.opsDelivery.updateMany({where:{id:mail.deliveryId,readAt:null},data:{readAt:now}});
        }
        if (cultivationBackup)
          await tx.cultivationMigration.create({data:{
            userId:s.userId,migratedVersion:s.version,backupJson:json(cultivationBackup),
          }});
        if (rulesBackup)
          await tx.cultivationRulesMigration.create({data:{
            userId:s.userId,targetRulesVersion:2,migratedVersion:s.version,backupJson:json(rulesBackup),
          }});
        if (gongfaBackup)
          await tx.gongfaMigration.create({data:{
            userId: s.userId, migrationId: GONGFA_MIGRATION_ID,
            sourceSnapshotHash: gongfaBackup.sourceSnapshotHash,
            migratedVersion: s.version, backupJson: json(gongfaBackup),
          }});
        if (qiBackup)
          await tx.qiEconomyMigration.create({ data: {
            userId: s.userId, migratedVersion: s.version, backupJson: json(qiBackup),
          } });
        if (qiV2Backup)
          await tx.qiEconomyV2Migration.create({ data: {
            userId: s.userId, migratedVersion: s.version, backupJson: json(qiV2Backup),
          } });
        if (logs.length)
          await tx.actionLog.createMany({
            data: logs.map((l) => ({
              userId: s.userId,
              version: s.version,
              actionType: l.action.kind,
              payloadJson: json({ action: l.action, result: l.result, qiRequestId: l.qiRequestId }),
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
