-- Additive only: one nullable column, one enum value, one new table.
-- Nothing existing is changed, rewritten or removed.

-- The subject's own time zone, so 01:14 is reported as 01:14 where he is.
ALTER TABLE "User" ADD COLUMN "timeZone" TEXT;

-- Retiring a device is something the ally is told about.
ALTER TYPE "NotificationKind" ADD VALUE 'DEVICE_RETIRED';

-- Request counters. The key is an HMAC; no address, email or id is stored.
CREATE TABLE "RateLimit" (
    "key" TEXT NOT NULL,
    "windowStart" TIMESTAMP(3) NOT NULL,
    "count" INTEGER NOT NULL,

    CONSTRAINT "RateLimit_pkey" PRIMARY KEY ("key")
);

CREATE INDEX "RateLimit_windowStart_idx" ON "RateLimit"("windowStart");
