CREATE TABLE "ForeverRaidFollowup" (
  "id" TEXT PRIMARY KEY,
  "sourceEventId" TEXT NOT NULL UNIQUE REFERENCES "ForeverRaidEvent"("id") ON DELETE RESTRICT,
  "targetEventId" TEXT UNIQUE REFERENCES "ForeverRaidEvent"("id") ON DELETE RESTRICT,
  "actorId" TEXT NOT NULL REFERENCES "ForeverMember"("id") ON DELETE RESTRICT,
  "requestHash" TEXT NOT NULL,
  "input" JSONB NOT NULL,
  "publicationStatus" TEXT NOT NULL DEFAULT 'pending' CHECK ("publicationStatus" IN ('pending','publishing','sent','blocked','uncertain')),
  "publicationAttempts" INTEGER NOT NULL DEFAULT 0,
  "publicationError" TEXT,
  "publicationNextAttemptAt" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "publicationLeaseId" TEXT,
  "publicationLeaseUntil" TIMESTAMPTZ(3),
  "threadId" TEXT UNIQUE CHECK ("threadId" ~ '^[0-9]{17,20}$'),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW()
);
CREATE INDEX "ForeverRaidFollowup_publicationStatus_publicationNextAttemptAt_idx"
  ON "ForeverRaidFollowup"("publicationStatus","publicationNextAttemptAt");

CREATE TABLE "ForeverRaidFollowupInvitation" (
  "id" TEXT PRIMARY KEY,
  "followupId" TEXT NOT NULL REFERENCES "ForeverRaidFollowup"("id") ON DELETE RESTRICT,
  "memberId" TEXT NOT NULL REFERENCES "ForeverMember"("id") ON DELETE RESTRICT,
  "discordId" TEXT NOT NULL,
  "characterId" TEXT NOT NULL,
  "character" JSONB NOT NULL,
  "role" TEXT NOT NULL CHECK ("role" IN ('tank','healer','damage','participant')),
  "state" TEXT NOT NULL DEFAULT 'pending' CHECK ("state" IN ('pending','signed_up','declined')),
  "deliveryStatus" TEXT NOT NULL DEFAULT 'pending' CHECK ("deliveryStatus" IN ('pending','sending','sent','blocked','failed','uncertain','skipped','cancelled')),
  "nonce" TEXT NOT NULL UNIQUE,
  "termsHash" TEXT,
  "channelId" TEXT,
  "messageId" TEXT,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "nextAttemptAt" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "leaseId" TEXT,
  "leaseUntil" TIMESTAMPTZ(3),
  "lastError" TEXT,
  "repliedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  CONSTRAINT "ForeverRaidFollowupInvitation_followupId_memberId_key" UNIQUE ("followupId","memberId")
);
CREATE INDEX "ForeverRaidFollowupInvitation_deliveryStatus_nextAttemptAt_idx"
  ON "ForeverRaidFollowupInvitation"("deliveryStatus","nextAttemptAt");
REVOKE ALL ON "ForeverRaidFollowup" FROM PUBLIC;
REVOKE ALL ON "ForeverRaidFollowupInvitation" FROM PUBLIC;
