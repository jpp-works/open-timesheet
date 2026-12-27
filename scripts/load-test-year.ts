// Performance test load: a year of hours in a trial company (see server/jobs/test-load.ts). Without
// --write it only counts what it would create.
// pnpm jobs:load-test-year --company "Ensaio Arquitetura, Lda." [--write]
import "dotenv/config";
import { parseArgs } from "node:util";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client";
import { loadTestYear } from "../server/jobs/test-load";
import { appToday } from "../server/today";

const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});

async function main() {
  const { values } = parseArgs({
    options: { company: { type: "string" }, write: { type: "boolean", default: false } },
  });
  if (!values.company) throw new Error('Missing --company "<exact company name>".');
  try {
    const started = Date.now();
    const summary = await loadTestYear(db, values.company, appToday(), { write: values.write });
    console.log(values.write ? "Written:" : "Simulation (without --write, nothing was written):");
    console.log(summary);
    console.log(`${((Date.now() - started) / 1000).toFixed(1)} s`);
  } finally {
    await db.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
