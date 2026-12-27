// Scheduled job: deletes the demo copies unused for over 2 hours (pnpm jobs:demo-cleanup). This
// also happens on every new visit to /demo; here it catches the ones left overnight. In production
// it runs once a day (scripts/daily.sh).
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client";
import { removeExpiredDemoCopies } from "../server/demo/copies";

const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});

async function main() {
  try {
    const removed = await removeExpiredDemoCopies(db, new Date());
    console.log(`Demo: ${removed} expired copy(ies) deleted.`);
  } finally {
    await db.$disconnect();
  }
}

void main();
