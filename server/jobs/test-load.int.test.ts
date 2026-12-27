import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { calendarDays, isWeekend } from "@/lib/dates";
import { COMPANY, REFERENCE_DATE } from "@/prisma/seed/example-company";
import { seedExampleCompany, seedOtherCompanies } from "@/prisma/seed/write";
import { resetTestDb, testDb } from "@/tests/integration/db";
import { loadOverview } from "../data/dashboard";
import { scopeToCompany } from "../data/scoped";
import { deleteCompanyOperations } from "./delete-company";
import { loadTestYear } from "./test-load";

// A year of test load: only in the given company, once, and with data the app accepts (hours per
// day, overtime, the phase's hourly cost).

let companyId: string;
const others = () => testDb.timeEntry.count({ where: { companyId: { not: companyId } } });

beforeAll(async () => {
  await resetTestDb();
  companyId = (await seedExampleCompany(testDb)).companyId;
  await seedOtherCompanies(testDb);
}, 120_000);

afterAll(async () => {
  await testDb.$disconnect();
});

describe("a year of test load", () => {
  it("without --write it writes nothing", async () => {
    const before = await testDb.timeEntry.count();
    const summary = await loadTestYear(testDb, COMPANY.name, REFERENCE_DATE, { write: false });
    expect(summary.projects).toBe(24);
    expect(summary.people).toBe(19);
    expect(summary.entries).toBeGreaterThan(5_000);
    expect(await testDb.timeEntry.count()).toBe(before);
  });

  it("refuses a company that does not exist", async () => {
    await expect(
      loadTestYear(testDb, "Empresa que não existe", REFERENCE_DATE, { write: false }),
    ).rejects.toThrow(/found 0/);
  });

  it("writes to the given company, only once, without touching the others", async () => {
    const otherEntries = await others();
    const summary = await loadTestYear(testDb, COMPANY.name, REFERENCE_DATE, { write: true });
    expect(
      await testDb.timeEntry.count({
        where: { companyId, phase: { project: { code: { startsWith: "CT-" } } } },
      }),
    ).toBeGreaterThan(0);
    expect(await others()).toBe(otherEntries);
    expect(summary.pendingWeeks).toBe(19);
    await expect(
      loadTestYear(testDb, COMPANY.name, REFERENCE_DATE, { write: true }),
    ).rejects.toThrow(/already done/);
  }, 120_000);

  it("each day has the expected hours; above that it is marked as overtime", async () => {
    const blocked = new Set(
      [2025, 2026].flatMap((y) => calendarDays(y, COMPANY.calendar)).map((d) => d.date),
    );
    const people = await testDb.member.findMany({
      where: { companyId, user: { email: { endsWith: "@ensaio.invalid" } } },
    });
    expect(people).toHaveLength(19);
    const ids = people.map((p) => p.id);
    const [entries, absences] = await Promise.all([
      testDb.timeEntry.findMany({ where: { memberId: { in: ids } } }),
      testDb.absence.findMany({ where: { memberId: { in: ids } } }),
    ]);
    const total = new Map<string, { hours: number; overtime: boolean }>();
    for (const e of entries) {
      const key = `${e.memberId}:${e.date.toISOString().slice(0, 10)}`;
      const t = total.get(key) ?? { hours: 0, overtime: false };
      total.set(key, { hours: t.hours + e.hoursTenths, overtime: t.overtime || e.isOvertime });
    }
    for (const a of absences) {
      const key = `${a.memberId}:${a.date.toISOString().slice(0, 10)}`;
      expect(total.has(key)).toBe(false);
    }
    for (const [key, t] of total) {
      const date = key.slice(-10);
      expect(isWeekend(date) || blocked.has(date)).toBe(false);
      expect(t.hours).toBeGreaterThanOrEqual(80);
      expect(t.hours).toBeLessThanOrEqual(100);
      expect(t.hours % 5).toBe(0);
      expect(t.overtime).toBe(t.hours > 80);
    }
  });

  it("the approved cost uses the person's hourly cost in the phase, and the PM or the admin decides", async () => {
    const entries = await testDb.timeEntry.findMany({
      where: { companyId, status: "APPROVED", phase: { project: { code: { startsWith: "CT-" } } } },
      include: {
        member: true,
        phase: { include: { team: true, project: { include: { managers: true } } } },
      },
    });
    const admin = await testDb.member.findFirstOrThrow({ where: { companyId, access: "ADMIN" } });
    for (const e of entries) {
      const rate = e.phase!.team.find((m) => m.memberId === e.memberId)!.rateCents;
      expect(e.approvedRateCents).toBe(rate);
      const pm = e.phase!.project.managers[0]!.memberId;
      const self = pm === e.memberId || e.member.access === "ADMIN";
      expect(e.decidedById).toBe(self ? admin.id : pm);
    }
  });

  it("the company dashboard loads with the new projects", async () => {
    const overview = await loadOverview(scopeToCompany(testDb, companyId), REFERENCE_DATE, {
      order: "critical",
    });
    expect(overview.projects.some((p) => p.code.startsWith("CT-"))).toBe(true);
  });

  it("closing the company deletes the whole load", async () => {
    await testDb.$transaction(await deleteCompanyOperations(testDb, companyId));
    expect(await testDb.user.count({ where: { email: { endsWith: "@ensaio.invalid" } } })).toBe(0);
    expect(await testDb.timeEntry.count({ where: { companyId } })).toBe(0);
  });
});
