-- Keep sub-second time between requests without accepting a client time remainder.
ALTER TABLE "saves" ADD COLUMN "pendingMs" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "saves" ADD CONSTRAINT "saves_pendingMs_range"
  CHECK ("pendingMs" >= 0 AND "pendingMs" < 1000);
