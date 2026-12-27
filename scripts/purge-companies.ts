// Scheduled job: deletes the closed companies whose deletion date has come (pnpm jobs:purge). In
// production it runs once a day (cron service).
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client";
import { purgeDueCompanies } from "../server/jobs/purge-companies";
import { fileStorage } from "../server/storage";
import { appToday } from "../server/today";

const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});

async function main() {
  try {
    const today = appToday();
    const purged = await purgeDueCompanies(db, today, (prefix) =>
      fileStorage().removePrefix(prefix),
    );
    console.log(
      purged.length === 0
        ? `${today}: no companies to delete.`
        : `${today}: ${purged.length} company(ies) deleted: ${purged.map((c) => c.name).join(", ")}.`,
    );
  } finally {
    await db.$disconnect();
  }
}

void main();
