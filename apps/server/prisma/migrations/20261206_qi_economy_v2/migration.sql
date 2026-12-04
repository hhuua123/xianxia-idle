ALTER TABLE "cultivation_economy" DROP CONSTRAINT "cultivation_economy_known_cutover";
ALTER TABLE "cultivation_economy" ADD CONSTRAINT "cultivation_economy_known_cutover" CHECK ("id" IN (3, 4, 5, 6));

CREATE TABLE "qi_economy_v2_migrations" (
  "userId" TEXT NOT NULL PRIMARY KEY REFERENCES "users"("id") ON DELETE CASCADE,
  "migratedVersion" INTEGER NOT NULL,
  "backupJson" JSONB NOT NULL
);
