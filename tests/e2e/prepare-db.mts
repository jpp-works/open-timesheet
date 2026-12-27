// Runs with tsx (the generated Prisma client is ESM; Playwright's setup is CommonJS). Test database
// migrated, empty and with the seed data, passwords included.
import "dotenv/config";
import { seedDeveloper, seedExampleCompany, seedOtherCompanies } from "../../prisma/seed/write.ts";
import { prepareTestDatabase } from "../integration/global-setup.ts";
import { resetTestDb, testDb } from "../integration/db.ts";
import {
  A11Y_DEVELOPER,
  HEADERS_DEVELOPER,
  PANEL_DEVELOPER,
  SHELL_DEVELOPER,
  SHELL_DOMAINS,
} from "./constants.ts";

await prepareTestDatabase();
await resetTestDb();
const passwords = {
  regular: process.env.SEED_PASSWORD ?? "Timesheet2026!",
  temporary: process.env.SEED_TEMP_PASSWORD ?? "Temporaria2026!",
};
await seedExampleCompany(testDb, { passwords });
for (const [key, emailDomain] of Object.entries(SHELL_DOMAINS)) {
  const seeded = await seedExampleCompany(testDb, { passwords, emailDomain });
  // Year close (vacation-year.spec.ts): today is 3 Dec 2026, so 2025 is the one that closes. Ana
  // was already in the app in 2024 and 2025; Marta only in 2025 (first year).
  if (key === "carryOver") {
    const ids = seeded.memberIds as Map<string, string>;
    await testDb.vacationBalance.createMany({
      data: [
        { companyId: seeded.companyId, memberId: ids.get("ana")!, year: 2024, baseDays: 25 },
        { companyId: seeded.companyId, memberId: ids.get("ana")!, year: 2025, baseDays: 25 },
        { companyId: seeded.companyId, memberId: ids.get("marta")!, year: 2025, baseDays: 22 },
      ],
    });
  }
}
await seedOtherCompanies(testDb, passwords);
await seedDeveloper(
  testDb,
  process.env.DEVELOPER_EMAIL ?? "developer@timesheet.local",
  passwords.regular,
);
await seedDeveloper(testDb, SHELL_DEVELOPER, passwords.regular);
await seedDeveloper(testDb, PANEL_DEVELOPER, passwords.regular);
await seedDeveloper(testDb, A11Y_DEVELOPER, passwords.regular);
await seedDeveloper(testDb, HEADERS_DEVELOPER, passwords.regular);
await testDb.$disconnect();
console.log("Test database ready for the end-to-end tests.");
