ALTER TABLE "cultivation_economy" DROP CONSTRAINT "cultivation_economy_known_cutover";
ALTER TABLE "cultivation_economy" ADD CONSTRAINT "cultivation_economy_known_cutover" CHECK ("id" IN (3, 4, 5));

CREATE TABLE "qi_economy_migrations" (
  "userId" TEXT NOT NULL,
  "migratedVersion" INTEGER NOT NULL,
  "backupJson" JSONB NOT NULL,
  CONSTRAINT "qi_economy_migrations_pkey" PRIMARY KEY ("userId"),
  CONSTRAINT "qi_economy_migrations_userId_fkey" FOREIGN KEY ("userId")
    REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "action_logs_userId_version_nonce_idx" ON "action_logs"("userId", "version", "nonce");
