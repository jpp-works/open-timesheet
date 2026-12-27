import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { REFERENCE_DATE } from "@/prisma/seed/example-company";
import { seedExampleCompany, seedOtherCompanies } from "@/prisma/seed/write";
import { resetTestDb, testDb } from "@/tests/integration/db";
import { loadCompanySummary, type CompanySummary } from "./figures";
import { scopeToCompany } from "./scoped";

// Phase 1 acceptance criterion: after the seed, the calculations made from the database give the
// dashboard numbers (1% tolerance).

let summary: CompanySummary;
let companyId: string;

beforeAll(async () => {
  await resetTestDb();
  ({ companyId } = await seedExampleCompany(testDb));
  await seedOtherCompanies(testDb);
  summary = await loadCompanySummary(scopeToCompany(testDb, companyId), REFERENCE_DATE);
}, 120_000);

afterAll(async () => {
  await testDb.$disconnect();
});

const euros = (cents: number) => cents / 100;
const byCode = (code: string) => summary.projects.find((p) => p.code === code)!.figures;
const days = (d: ReturnType<typeof byCode>["daysToExhaust"]) =>
  d?.kind === "days" ? Math.round(d.days) : d?.kind;
const within1pct = (actual: number, expected: number) =>
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(Math.abs(expected) * 0.01);

describe("Phase 1 acceptance (3 Dec 2026)", () => {
  it("pace: W45 to W48, 20 working days", () => {
    expect(summary.pace).toEqual({ from: "2026-11-02", to: "2026-11-29", workdays: 20 });
  });

  it("company: only the 8 projects of Engenharia Exemplo, with the dashboard totals", () => {
    const c = summary.company;
    expect(c.projectCount).toBe(8);
    expect(euros(c.valueCents)).toBe(168_400);
    expect(euros(c.costCents)).toBe(94_100);
    expect(euros(c.availableCents)).toBe(31_710);
    expect(Math.round(c.averageTargetMarginBp! / 100)).toBe(25);
    expect(c.lights).toEqual({ green: 3, amber: 3, red: 2 });
    // Submitted hours pending approval (Marta W48; Ana, João and Pedro W49), at the current hourly
    // cost.
    expect(euros(c.pendingCostCents)).toBe(3_856);
  });

  // Final table (option A): usage %, B €, H, D, traffic light.
  it.each([
    ["2026-014", "Freixo", 59, 14_600, 471, 36, "green"],
    ["2026-021", "Boavista", 77, 5_750, 198, 39, "amber"],
    ["2026-009", "Breiner", 108, -1_400, -32, "exhausted", "red"],
    ["2026-017", "Maia", 42, 8_460, 310, 178, "green"],
    ["2026-011", "Muro", 97, 303, 8, 3, "amber"],
    ["2026-023", "Gaia", 51, 2_250, 85, 85, "green"],
    ["2026-019", "Leça", 78, 2_604, 72, 23, "amber"],
    ["2026-006", "Valongo", 112, -857, -29, "exhausted", "red"],
  ] as const)("%s %s", (code, _name, pct, available, hours, d, light) => {
    const f = byCode(code);
    expect(Math.round(f.consumption! * 100)).toBe(pct);
    expect(euros(f.availableCents)).toBe(available);
    expect(Math.round(f.remainingHours!)).toBe(hours);
    expect(days(f.daysToExhaust)).toBe(d);
    expect(f.light).toBe(light);
  });

  it("Freixo: the numbers of DashboardProjeto.dc.html", () => {
    const f = byCode("2026-014");
    expect(euros(f.valueCents)).toBe(48_000);
    expect(euros(f.costCents)).toBe(21_400);
    expect(f.phases.map((p) => euros(p.costCents))).toEqual(
      expect.arrayContaining([5_904, 13_532, 1_964]),
    );
    expect(Math.round(f.averageRateCents! / 100)).toBe(30);
    within1pct(f.dailyRateCents! / 100, 405);
  });

  it("prototype values kept, within 1 %", () => {
    // Cost and available budget from the prototypes.
    const prototype: Record<string, [number, number]> = {
      "2026-014": [21_400, 14_600],
      "2026-021": [19_800, 5_750],
      "2026-009": [17_900, -1_400],
      "2026-017": [6_100, 8_460],
      "2026-011": [9_300, 300],
      "2026-023": [2_300, 2_250],
      "2026-019": [9_400, 2_600],
      "2026-006": [7_900, -850],
    };
    for (const [code, [cost, available]] of Object.entries(prototype)) {
      const f = byCode(code);
      within1pct(euros(f.costCents), cost);
      within1pct(euros(f.availableCents), available);
    }
  });

  it("Ana's vacation balance: 6 days available, 4 pending", async () => {
    const db = scopeToCompany(testDb, companyId);
    const ana = await db.member.findFirstOrThrow({
      where: { user: { email: "ana.ribeiro@empresa.example" } },
    });
    const balance = await db.vacationBalance.findFirstOrThrow({
      where: { memberId: ana.id, year: 2026 },
    });
    const count = (status: "APPROVED" | "SUBMITTED") =>
      db.absence.count({
        where: { memberId: ana.id, status, absenceType: { systemKey: "VACATION" } },
      });
    const [approved, pending] = await Promise.all([count("APPROVED"), count("SUBMITTED")]);
    expect(pending).toBe(4);
    expect(balance.baseDays + balance.carriedOverDays - approved - pending).toBe(6);
  });

  it("the other companies do not enter the numbers", async () => {
    const others = await testDb.company.findMany({ where: { id: { not: companyId } } });
    expect(others).toHaveLength(3);
    const otherSummary = await loadCompanySummary(
      scopeToCompany(testDb, others[0]!.id),
      REFERENCE_DATE,
    );
    expect(otherSummary.projects).toHaveLength(0);
  });
});
