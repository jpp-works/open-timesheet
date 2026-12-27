import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { seedDeveloper, seedExampleCompany, seedOtherCompanies } from "@/prisma/seed/write";
import { resetTestDb, testDb } from "@/tests/integration/db";
import { deleteCompanyOperations } from "./delete-company";
import { upsertDeveloperAccount } from "./developer-account";
import { purgeDueCompanies } from "./purge-companies";

// Platform jobs: deleting closed companies and creating the developer account.

let exampleId: string;

/** How many rows a company has in each client table (to see what remains). */
async function rowsOf(companyId: string) {
  const where = { companyId };
  const counts = await Promise.all([
    testDb.member.count({ where }),
    testDb.project.count({ where }),
    testDb.phase.count({ where }),
    testDb.timeEntry.count({ where }),
    testDb.timesheetWeek.count({ where }),
    testDb.absence.count({ where }),
    testDb.notification.count({ where }),
    testDb.auditLog.count({ where }),
  ]);
  return counts.reduce((a, b) => a + b, 0);
}

beforeAll(async () => {
  await resetTestDb();
  exampleId = (await seedExampleCompany(testDb)).companyId;
  await seedOtherCompanies(testDb);
}, 120_000);

afterAll(async () => {
  await testDb.$disconnect();
});

describe("deleting closed companies", () => {
  it("only those that reached their date: data, people and sessions; the others stay", async () => {
    const vouga = await testDb.company.findFirstOrThrow({
      where: { name: "Hidrotécnica do Vouga" },
    });
    const atelier = await testDb.company.findFirstOrThrow({
      where: { name: "Atelier Estrutura+" },
    });
    // Vouga has reached its date; Atelier has not yet.
    await testDb.company.update({
      where: { id: vouga.id },
      data: { status: "CLOSING", deletionScheduledAt: new Date("2027-01-02T00:00:00Z") },
    });
    await testDb.company.update({
      where: { id: atelier.id },
      data: { status: "CLOSING", deletionScheduledAt: new Date("2027-01-10T00:00:00Z") },
    });
    const demo = await testDb.company.create({
      data: {
        name: "Demonstração",
        isDemo: true,
        status: "CLOSING",
        deletionScheduledAt: new Date("2026-01-01T00:00:00Z"),
      },
    });
    const vougaUsers = (
      await testDb.member.findMany({ where: { companyId: vouga.id }, select: { userId: true } })
    ).map((m) => m.userId);
    await testDb.session.create({
      data: {
        id: "s-vouga",
        token: "t-vouga",
        userId: vougaUsers[0]!,
        expiresAt: new Date("2027-02-01T00:00:00Z"),
      },
    });
    const exampleBefore = await rowsOf(exampleId);
    const removed: string[] = [];

    const purged = await purgeDueCompanies(testDb, "2027-01-02", async (prefix) => {
      removed.push(prefix);
    });

    expect(purged).toEqual([{ id: vouga.id, name: "Hidrotécnica do Vouga" }]);
    expect(await testDb.company.findUnique({ where: { id: vouga.id } })).toBeNull();
    expect(await rowsOf(vouga.id)).toBe(0);
    expect(await testDb.user.count({ where: { id: { in: vougaUsers } } })).toBe(0);
    expect(await testDb.session.count({ where: { id: "s-vouga" } })).toBe(0);
    expect(removed).toEqual([`companies/${vouga.id}`]);
    expect(
      await testDb.auditLog.findFirst({
        where: { companyId: null, entityId: vouga.id, action: "company.purged" },
      }),
    ).not.toBeNull();

    // The others stay intact.
    expect(await testDb.company.findUnique({ where: { id: atelier.id } })).not.toBeNull();
    expect(await testDb.company.findUnique({ where: { id: demo.id } })).not.toBeNull();
    expect(await rowsOf(exampleId)).toBe(exampleBefore);
  });

  it("a company with vacation unlock requests is also deleted (purge and demo)", async () => {
    const atelier = await testDb.company.findFirstOrThrow({
      where: { name: "Atelier Estrutura+" },
    });
    const person = await testDb.member.findFirstOrThrow({ where: { companyId: atelier.id } });
    await testDb.vacationUnlockRequest.create({
      data: {
        companyId: atelier.id,
        memberId: person.id,
        dates: [new Date("2026-12-24T00:00:00Z")],
        reason: "Dia da empresa",
      },
    });
    await testDb.$transaction(await deleteCompanyOperations(testDb, atelier.id));
    expect(await testDb.company.findUnique({ where: { id: atelier.id } })).toBeNull();
    expect(await testDb.vacationUnlockRequest.count({ where: { companyId: atelier.id } })).toBe(0);
  });

  it("the sample company, with hours and audit log, is deleted in full", async () => {
    await testDb.company.update({
      where: { id: exampleId },
      data: { status: "CLOSING", deletionScheduledAt: new Date("2027-01-02T00:00:00Z") },
    });
    expect(await rowsOf(exampleId)).toBeGreaterThan(0);
    expect(await purgeDueCompanies(testDb, "2027-01-02")).toHaveLength(1);
    expect(await rowsOf(exampleId)).toBe(0);
    expect(await testDb.user.count({ where: { email: "ana.ribeiro@empresa.example" } })).toBe(0);
  });
});

describe("developer account", () => {
  it("creates it with a temporary password and, on running again, resets it and ends the sessions", async () => {
    const created = await upsertDeveloperAccount(testDb, {
      email: " Dev@Plataforma.example ",
      name: "João Pinto",
    });
    expect(created).toMatchObject({ ok: true, created: true });
    const user = await testDb.user.findUniqueOrThrow({
      where: { email: "dev@plataforma.example" },
      include: { accounts: true },
    });
    expect(user).toMatchObject({
      name: "João Pinto",
      isDeveloper: true,
      mustChangePassword: true,
      emailVerified: true,
    });
    expect(user.accounts).toHaveLength(1);

    await testDb.session.create({
      data: { id: "s-dev", token: "t-dev", userId: user.id, expiresAt: new Date("2027-02-01") },
    });
    const again = await upsertDeveloperAccount(testDb, {
      email: "dev@plataforma.example",
      name: "João Pinto",
    });
    expect(again).toMatchObject({ ok: true, created: false });
    expect((again as { temporaryPassword: string }).temporaryPassword).not.toBe(
      (created as { temporaryPassword: string }).temporaryPassword,
    );
    expect(await testDb.session.count({ where: { userId: user.id } })).toBe(0);
    expect(await testDb.account.count({ where: { userId: user.id } })).toBe(1);
  });

  it("an email belonging to someone in a company will not do", async () => {
    expect(
      await upsertDeveloperAccount(testDb, {
        email: "marta.ferreira@geonorte.example",
        name: "X",
      }),
    ).toEqual({ ok: false, error: "memberEmail" });
    await seedDeveloper(testDb, "outro.dev@plataforma.example", "x");
    expect(
      await upsertDeveloperAccount(testDb, { email: "outro.dev@plataforma.example", name: "Y" }),
    ).toMatchObject({ ok: true, created: false });
  });
});
