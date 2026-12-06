ALTER TABLE "ForeverRaidEvent" DROP CONSTRAINT "ForeverRaidEvent_status_check";
ALTER TABLE "ForeverRaidEvent" ADD CONSTRAINT "ForeverRaidEvent_status_check"
  CHECK ("status" IN ('open','locked','cancelled','finished'));

CREATE TABLE "ForeverRaidResult" (
  "eventId" TEXT PRIMARY KEY REFERENCES "ForeverRaidEvent"("id") ON DELETE RESTRICT,
  "draft" JSONB NOT NULL,
  "published" JSONB,
  "version" INTEGER NOT NULL DEFAULT 1,
  "publishedVersion" INTEGER NOT NULL DEFAULT 0,
  "deliveredVersion" INTEGER NOT NULL DEFAULT 0,
  "publishedAt" TIMESTAMPTZ(3),
  "publishedBy" TEXT,
  "requestKey" TEXT,
  "requestHash" TEXT,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "threadId" TEXT UNIQUE,
  "archiveDone" BOOLEAN NOT NULL DEFAULT FALSE,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "lastError" TEXT,
  "nextAttemptAt" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "leaseId" TEXT,
  "leaseUntil" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  CHECK ("status" IN ('draft','pending','delivering','uncertain','sent','blocked'))
);
CREATE INDEX "ForeverRaidResult_status_nextAttemptAt_idx" ON "ForeverRaidResult"("status", "nextAttemptAt");
REVOKE ALL ON "ForeverRaidResult" FROM PUBLIC;
