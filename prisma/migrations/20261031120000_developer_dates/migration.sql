-- Developer panel (Phase 8): suspended since when, and the last sign-in of each person.
ALTER TABLE "Company" ADD COLUMN "suspendedAt" TIMESTAMP(3);
ALTER TABLE "Member" ADD COLUMN "lastSeenAt" TIMESTAMP(3);
