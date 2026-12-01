CREATE TABLE "cultivation_economy" (
    "id" INTEGER NOT NULL,
    "effectiveAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "cultivation_economy_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "cultivation_economy_singleton" CHECK ("id" = 3)
);

CREATE TABLE "cultivation_migrations" (
    "userId" TEXT NOT NULL,
    "backupJson" JSONB NOT NULL,
    "migratedVersion" INTEGER NOT NULL,
    CONSTRAINT "cultivation_migrations_pkey" PRIMARY KEY ("userId"),
    CONSTRAINT "cultivation_migrations_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
