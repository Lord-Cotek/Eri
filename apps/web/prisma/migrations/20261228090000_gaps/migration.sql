-- Additive only: one enum, one table. Nothing existing is read, changed or removed,
-- and the version before this one runs unchanged beside it.
CREATE TYPE "GapReason" AS ENUM ('OFF', 'STOPPED', 'BLOCKED', 'HIDDEN');

CREATE TABLE "Gap" (
    "id" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "gapKey" TEXT NOT NULL,
    "reason" "GapReason" NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "usedMinutes" INTEGER,
    "endedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "allyNotifiedAt" TIMESTAMP(3),
    "allyToldOverAt" TIMESTAMP(3),

    CONSTRAINT "Gap_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Gap_deviceId_gapKey_key" ON "Gap"("deviceId", "gapKey");
CREATE INDEX "Gap_deviceId_startedAt_idx" ON "Gap"("deviceId", "startedAt");
ALTER TABLE "Gap" ADD CONSTRAINT "Gap_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE CASCADE ON UPDATE CASCADE;
