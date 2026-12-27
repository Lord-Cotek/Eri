-- Until when an event went on. Null for every event already on record.
ALTER TABLE "Event" ADD COLUMN "lastSeenAt" TIMESTAMP(3);
