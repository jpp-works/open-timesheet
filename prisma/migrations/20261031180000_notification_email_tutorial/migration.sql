-- Phase 9: last notification warning email and when the person saw the tutorial.
ALTER TABLE "Member" ADD COLUMN "lastNotificationEmailAt" TIMESTAMP(3);
ALTER TABLE "User" ADD COLUMN "tutorialSeenAt" TIMESTAMP(3);
