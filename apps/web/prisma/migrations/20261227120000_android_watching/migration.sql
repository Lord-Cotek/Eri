-- Additive only: one enum, three columns, one index.
-- Nothing existing is changed, rewritten or removed. Every silence already on
-- record was a device that stopped checking in, which is what the default says.

-- A phone can check in on time and still not be able to look.
CREATE TYPE "SilenceKind" AS ENUM ('QUIET', 'NOT_WATCHING');
ALTER TABLE "Silence" ADD COLUMN "kind" "SilenceKind" NOT NULL DEFAULT 'QUIET';
ALTER TABLE "Device" ADD COLUMN "notWatchingSince" TIMESTAMP(3);

-- The device's own id for an event, so a retry never opens a second window.
ALTER TABLE "Event" ADD COLUMN "eventKey" TEXT;
CREATE UNIQUE INDEX "Event_deviceId_eventKey_key" ON "Event"("deviceId", "eventKey");
