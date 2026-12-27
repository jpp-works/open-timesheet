// Scheduled job: deletes the app's limit counters with no requests for over 2 days (pnpm
// jobs:rate-limit-cleanup). In production it runs once a day (scripts/daily.sh), before the
// database copy.
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client";
import { removeStaleRateLimits } from "../server/jobs/rate-limit-cleanup";

const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});

async function main() {
  try {
    const removed = await removeStaleRateLimits(db, Date.now());
    console.log(`Limits: ${removed} old counter(s) deleted.`);
  } finally {
    await db.$disconnect();
  }
}

void main();
