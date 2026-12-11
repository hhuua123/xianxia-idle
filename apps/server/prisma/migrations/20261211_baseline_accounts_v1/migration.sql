-- 2026-12-11 清档后重建的迁移基线（合并此前 8 个迁移，并加入账号与角色字段）。
-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "playerNo" SERIAL NOT NULL,
    "displayName" TEXT,
    "gender" TEXT,
    "avatarId" TEXT,
    "profileCreatedAt" TIMESTAMP(3),
    "registerDeviceId" TEXT NOT NULL,
    "registerIp" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gongfa_migrations" (
    "userId" TEXT NOT NULL,
    "migrationId" TEXT NOT NULL,
    "sourceSnapshotHash" TEXT NOT NULL,
    "migratedVersion" INTEGER NOT NULL,
    "backupJson" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "gongfa_migrations_pkey" PRIMARY KEY ("userId","migrationId")
);

-- CreateTable
CREATE TABLE "saves" (
    "userId" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "stateJson" JSONB NOT NULL,
    "lastSyncAt" TIMESTAMP(3) NOT NULL,
    "pendingMs" INTEGER NOT NULL DEFAULT 0,
    "rngSeed" TEXT NOT NULL,
    "nonce" BIGINT NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "saves_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "action_logs" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "actionType" TEXT NOT NULL,
    "payloadJson" JSONB NOT NULL,
    "nonce" BIGINT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "action_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "anti_cheat_flags" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "detailJson" JSONB NOT NULL,
    "severity" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "anti_cheat_flags_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "save_snapshots" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "stateJson" JSONB NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "save_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cultivation_economy" (
    "id" INTEGER NOT NULL,
    "effectiveAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cultivation_economy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cultivation_migrations" (
    "userId" TEXT NOT NULL,
    "backupJson" JSONB NOT NULL,
    "migratedVersion" INTEGER NOT NULL,

    CONSTRAINT "cultivation_migrations_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "cultivation_rules_migrations" (
    "userId" TEXT NOT NULL,
    "targetRulesVersion" INTEGER NOT NULL,
    "backupJson" JSONB NOT NULL,
    "migratedVersion" INTEGER NOT NULL,

    CONSTRAINT "cultivation_rules_migrations_pkey" PRIMARY KEY ("userId","targetRulesVersion")
);

-- CreateTable
CREATE TABLE "qi_economy_migrations" (
    "userId" TEXT NOT NULL,
    "migratedVersion" INTEGER NOT NULL,
    "backupJson" JSONB NOT NULL,

    CONSTRAINT "qi_economy_migrations_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "qi_economy_v2_migrations" (
    "userId" TEXT NOT NULL,
    "migratedVersion" INTEGER NOT NULL,
    "backupJson" JSONB NOT NULL,

    CONSTRAINT "qi_economy_v2_migrations_pkey" PRIMARY KEY ("userId")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_username_key" ON "users"("username");

-- CreateIndex
CREATE UNIQUE INDEX "users_playerNo_key" ON "users"("playerNo");

-- CreateIndex
CREATE INDEX "users_registerDeviceId_idx" ON "users"("registerDeviceId");

-- CreateIndex
CREATE INDEX "users_registerIp_createdAt_idx" ON "users"("registerIp", "createdAt");

-- CreateIndex
CREATE INDEX "action_logs_userId_createdAt_idx" ON "action_logs"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "action_logs_userId_version_nonce_idx" ON "action_logs"("userId", "version", "nonce");

-- CreateIndex
CREATE INDEX "anti_cheat_flags_userId_createdAt_idx" ON "anti_cheat_flags"("userId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "save_snapshots_userId_version_key" ON "save_snapshots"("userId", "version");

-- AddForeignKey
ALTER TABLE "gongfa_migrations" ADD CONSTRAINT "gongfa_migrations_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "saves" ADD CONSTRAINT "saves_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "action_logs" ADD CONSTRAINT "action_logs_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "anti_cheat_flags" ADD CONSTRAINT "anti_cheat_flags_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "save_snapshots" ADD CONSTRAINT "save_snapshots_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cultivation_migrations" ADD CONSTRAINT "cultivation_migrations_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cultivation_rules_migrations" ADD CONSTRAINT "cultivation_rules_migrations_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qi_economy_migrations" ADD CONSTRAINT "qi_economy_migrations_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qi_economy_v2_migrations" ADD CONSTRAINT "qi_economy_v2_migrations_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- 玩家编号从 10001 开始。
ALTER SEQUENCE "users_playerNo_seq" RESTART WITH 10001;

-- 以下为原迁移中 Prisma 无法表达的手写约束与索引，重建基线时原样保留。
ALTER TABLE "saves" ADD CONSTRAINT "saves_pendingMs_range"
  CHECK ("pendingMs" >= 0 AND "pendingMs" < 1000);
ALTER TABLE "cultivation_economy" ADD CONSTRAINT "cultivation_economy_known_cutover"
  CHECK ("id" IN (3, 4, 5, 6));
CREATE INDEX "action_logs_qi_request_receipt_idx"
ON "action_logs" ("userId", ("payloadJson"->>'qiRequestId'), "version")
WHERE ("payloadJson"->>'qiRequestId') IS NOT NULL;
