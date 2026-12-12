-- CreateTable
CREATE TABLE "ops_campaigns" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "audience" JSONB NOT NULL,
    "gifts" JSONB NOT NULL,
    "total" INTEGER NOT NULL,
    "version" TEXT,
    "digest" TEXT,
    "percent" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "revision" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3),

    CONSTRAINT "ops_campaigns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ops_deliveries" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "rank" INTEGER NOT NULL,
    "readAt" TIMESTAMP(3),
    "claimedAt" TIMESTAMP(3),
    "offeredAt" TIMESTAMP(3),

    CONSTRAINT "ops_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ops_audits" (
    "id" TEXT NOT NULL,
    "actor" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "detail" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ops_audits_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ops_campaigns_kind_status_createdAt_idx" ON "ops_campaigns"("kind", "status", "createdAt");

-- CreateIndex
CREATE INDEX "ops_deliveries_userId_campaignId_idx" ON "ops_deliveries"("userId", "campaignId");

-- CreateIndex
CREATE INDEX "ops_deliveries_campaignId_rank_idx" ON "ops_deliveries"("campaignId", "rank");

-- CreateIndex
CREATE UNIQUE INDEX "ops_deliveries_campaignId_userId_key" ON "ops_deliveries"("campaignId", "userId");

-- CreateIndex
CREATE INDEX "ops_audits_createdAt_idx" ON "ops_audits"("createdAt");

-- AddForeignKey
ALTER TABLE "ops_deliveries" ADD CONSTRAINT "ops_deliveries_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "ops_campaigns"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ops_deliveries" ADD CONSTRAINT "ops_deliveries_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

