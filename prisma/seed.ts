// The prototypes' sample data for development (pnpm db:seed). Only runs on a database without
// companies: never deletes anything. To seed again, the database has to be reset first (pnpm exec
// prisma migrate reset), with consent.
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client";
import {
  ensureDevAccounts,
  seedDeveloper,
  seedExampleCompany,
  seedOtherCompanies,
  type SeedPasswords,
} from "./seed/write";

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is missing from .env (see .env.example).`);
  return value;
}

async function main() {
  const passwords: SeedPasswords = {
    regular: required("SEED_PASSWORD"),
    temporary: required("SEED_TEMP_PASSWORD"),
  };
  const developerEmail = required("DEVELOPER_EMAIL");

  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
  });
  try {
    const existing = await db.company.count();
    if (existing > 0) {
      const added = await ensureDevAccounts(db, passwords, developerEmail);
      console.log(
        `Seed: the database already has ${existing} company(ies); only added ${added.credentials} password(s)${added.developerCreated ? " and the developer account" : ""}.`,
      );
      return;
    }
    const started = Date.now();
    const { companyId } = await seedExampleCompany(db, { passwords });
    await seedOtherCompanies(db, passwords);
    await seedDeveloper(db, developerEmail, passwords.regular);
    const [entries, weeks, absences] = await Promise.all([
      db.timeEntry.count({ where: { companyId } }),
      db.timesheetWeek.count({ where: { companyId } }),
      db.absence.count({ where: { companyId } }),
    ]);
    console.log(
      `Seed: Engenharia Exemplo with ${weeks} weeks, ${entries} time entries and ${absences} absence days; plus 3 companies and the developer account (${developerEmail}). (${Date.now() - started} ms)`,
    );
  } finally {
    await db.$disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
