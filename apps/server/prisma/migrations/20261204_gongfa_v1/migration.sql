CREATE TABLE "gongfa_migrations" (
  "userId" TEXT NOT NULL,
  "migrationId" TEXT NOT NULL,
  "sourceSnapshotHash" TEXT NOT NULL,
  "migratedVersion" INTEGER NOT NULL,
  "backupJson" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "gongfa_migrations_pkey" PRIMARY KEY ("userId", "migrationId")
);

ALTER TABLE "gongfa_migrations" ADD CONSTRAINT "gongfa_migrations_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
