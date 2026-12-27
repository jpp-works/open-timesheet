import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { seedExampleCompany, seedOtherCompanies } from "@/prisma/seed/write";
import { resetTestDb, testDb } from "@/tests/integration/db";
import { loadMembers } from "./members";
import { scopeToCompany, type ScopedDb } from "./scoped";

// Management › Users with the seed (3 Dec 2026).

let db: ScopedDb;
let otherDb: ScopedDb;
let companyId: string;

beforeAll(async () => {
  await resetTestDb();
  ({ companyId } = await seedExampleCompany(testDb));
  await seedOtherCompanies(testDb);
  db = scopeToCompany(testDb, companyId);
  const other = await testDb.company.findFirstOrThrow({ where: { id: { not: companyId } } });
  otherDb = scopeToCompany(testDb, other.id);
}, 120_000);

afterAll(async () => {
  await testDb.$disconnect();
});

describe("users", () => {
  it("the company's people, by name, with the working time in force", async () => {
    const { members, companyWeeklyTenths } = await loadMembers(db, "2026-12-03");
    expect(companyWeeklyTenths).toBe(400);
    expect(members).toHaveLength(9);
    expect(members[0]).toMatchObject({
      name: "Ana Ribeiro",
      access: "USER",
      baseRateCents: 3800,
      vacationBaseDays: 25,
      weeklyTenths: 400,
      partTime: false,
      status: "ACTIVE",
    });
    expect(members.find((m) => m.name === "Inês Lopes")).toMatchObject({
      weeklyTenths: 200,
      partTime: true,
      status: "INVITED",
    });
    // Before her own working time (from 23 Nov), Inês followed the company's.
    const before = await loadMembers(db, "2026-11-20");
    expect(before.members.find((m) => m.name === "Inês Lopes")?.weeklyTenths).toBe(400);
  });

  it("another company does not see these people", async () => {
    const { members } = await loadMembers(otherDb, "2026-12-03");
    expect(members.map((m) => m.name)).not.toContain("Ana Ribeiro");
  });
});
