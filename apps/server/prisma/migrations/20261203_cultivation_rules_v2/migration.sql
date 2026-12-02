ALTER TABLE "cultivation_economy" DROP CONSTRAINT "cultivation_economy_singleton";
ALTER TABLE "cultivation_economy" ADD CONSTRAINT "cultivation_economy_known_cutover"
    CHECK ("id" IN (3, 4));

CREATE TABLE "cultivation_rules_migrations" (
    "userId" TEXT NOT NULL,
    "targetRulesVersion" INTEGER NOT NULL,
    "backupJson" JSONB NOT NULL,
    "migratedVersion" INTEGER NOT NULL,
    CONSTRAINT "cultivation_rules_migrations_pkey" PRIMARY KEY ("userId", "targetRulesVersion"),
    CONSTRAINT "cultivation_rules_migrations_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
