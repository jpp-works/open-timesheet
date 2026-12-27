import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { REFERENCE_DATE } from "@/prisma/seed/example-company";
import { seedExampleCompany, seedOtherCompanies } from "@/prisma/seed/write";
import { resetTestDb, testDb } from "@/tests/integration/db";
import {
  dashboardPms,
  dashboardProjects,
  loadOverview,
  loadProjectDashboard,
  type ProjectDashboard,
} from "./dashboard";
import { scopeToCompany } from "./scoped";

// Dashboard with the seed: the numbers of the acceptance table and those of
// DashboardProjeto.dc.html for Freixo.

let companyId: string;
let member: Map<string, string>;
let project: Map<string, string>;
const db = () => scopeToCompany(testDb, companyId);
const euros = (cents: number) => Math.round(cents / 100);
const hours = (tenths: number) => tenths / 10;

beforeAll(async () => {
  await resetTestDb();
  const seeded = await seedExampleCompany(testDb);
  await seedOtherCompanies(testDb);
  companyId = seeded.companyId;
  member = seeded.memberIds as Map<string, string>;
  project = seeded.projectIds as Map<string, string>;
}, 120_000);

afterAll(async () => {
  await testDb.$disconnect();
});

describe("overview", () => {
  it("company: totals and most critical first", async () => {
    const overview = await loadOverview(db(), REFERENCE_DATE, { order: "critical" });
    expect(overview.projects.map((p) => p.code)).toEqual([
      "2026-006",
      "2026-009",
      "2026-011",
      "2026-019",
      "2026-021",
      "2026-014",
      "2026-023",
      "2026-017",
    ]);
    const c = overview.company;
    expect(euros(c.valueCents)).toBe(168_400);
    expect(euros(c.costCents)).toBe(94_100);
    expect(euros(c.availableCents)).toBe(31_710);
    expect(euros(c.pendingCostCents)).toBe(3_856);
    expect(Math.round(c.averageTargetMarginBp! / 100)).toBe(25);
    expect(c.lights).toEqual({ green: 3, amber: 3, red: 2 });
    expect(overview.projects.find((p) => p.code === "2026-014")).toMatchObject({
      client: "Construções Lima & Filhos",
      pmNames: ["Pedro Matos"],
    });
  });

  it("by PM: only Pedro's projects, by name", async () => {
    const overview = await loadOverview(db(), REFERENCE_DATE, {
      managedBy: member.get("pedro"),
      order: "name",
    });
    expect(overview.projects.map((p) => p.name)).toEqual([
      "Edifício Boavista 1280",
      "Muro de suporte, Variante Norte",
      "Ponte pedonal do Freixo",
    ]);
    expect(overview.company.projectCount).toBe(3);
  });

  it("selectors: PMs with active projects and visible projects", async () => {
    expect((await dashboardPms(db())).map((p) => p.name)).toEqual([
      "Pedro Matos",
      "Rui Costa",
      "Sofia Almeida",
    ]);
    expect(await dashboardProjects(db(), member.get("rui"))).toHaveLength(2);
    expect(await dashboardProjects(db())).toHaveLength(8);
  });
});

describe("project view: Freixo", () => {
  let freixo: ProjectDashboard;
  beforeAll(async () => {
    freixo = (await loadProjectDashboard(db(), REFERENCE_DATE, project.get("freixo")!, {}))!;
  });

  it("chart: the dashed segment is only the current week's pending part (bug 17)", () => {
    // €2,348 pending in total; €520 are Marta's in week 48 (26 h at €20/h). In week 49: Ana 13 h at
    // €38, João 32 h at €22 and Pedro 14 h at €45 = €1,828.
    expect(euros(freixo.project.figures.pendingCostCents)).toBe(2_348);
    expect(euros(freixo.chartPendingCents)).toBe(1_828);
  });

  it("chart: approved hours from future weeks go into the current week (bug 18)", async () => {
    const phaseIds = freixo.project.phases.map((p) => p.id);
    const entry = await testDb.timeEntry.findFirstOrThrow({
      where: { phaseId: { in: phaseIds }, status: "APPROVED" },
      orderBy: { date: "asc" },
    });
    // With no other entry on the same day (each line has one per day).
    await testDb.timeEntry.update({
      where: { id: entry.id },
      data: { date: new Date("2026-12-16") },
    });
    try {
      const moved = (await loadProjectDashboard(db(), REFERENCE_DATE, project.get("freixo")!, {}))!;
      const last = moved.weeks.at(-1)!;
      expect(last.week).toBe(49);
      expect(last.cumulativeCents).toBe(moved.project.figures.costCents);
    } finally {
      await testDb.timeEntry.update({ where: { id: entry.id }, data: { date: entry.date } });
    }
  });

  it("KPIs and phases", () => {
    const f = freixo.project.figures;
    expect(euros(f.valueCents)).toBe(48_000);
    expect(euros(f.costCents)).toBe(21_400);
    expect(euros(f.availableCents)).toBe(14_600);
    expect(Math.round(f.remainingHours!)).toBe(471);
    expect(euros(freixo.spendableCents)).toBe(36_000);
    expect(freixo.project.phases.map((p) => p.name)).toEqual([
      "Estudo prévio",
      "Projeto de execução",
      "Assistência em obra",
    ]);
  });

  it("team as in the prototype", () => {
    expect(
      freixo.team.map((t) => [t.name, hours(t.hoursTenths), euros(t.rateCents!), t.isPm]),
    ).toEqual([
      ["Ana Ribeiro", 240, 38, false],
      ["João Teixeira", 210, 22, false],
      ["Marta Silva", 167, 20, false],
      ["Pedro Matos", 96, 45, true],
    ]);
    const ana = freixo.team[0]!;
    expect(euros(ana.costCents)).toBe(9_120);
    expect(Math.round(ana.aloneHours!)).toBe(384);
  });

  it("cumulative cost per week, from W35 to W49", () => {
    expect(freixo.weeks[0]!.week).toBe(35);
    expect(freixo.weeks.at(-1)).toMatchObject({ week: 49, cumulativeCents: 2_140_000 });
    // W49 has no approved hours yet: it stays the same as W48.
    expect(freixo.weeks.at(-2)!.cumulativeCents).toBe(2_140_000);
    expect(freixo.project.figures.pendingCostCents).toBeGreaterThan(0);
  });

  it("record: the admin sees every project; the PM only their own", async () => {
    const ana = freixo.profiles.find((p) => p.name === "Ana Ribeiro")!;
    expect(ana.baseRateCents).toBe(3_800);
    // The open project first, in phase order.
    expect(ana.lines.slice(0, 3).map((l) => l.phaseName)).toEqual([
      "Estudo prévio",
      "Projeto de execução",
      "Assistência em obra",
    ]);
    expect(ana.lines.map((l) => [l.projectName, l.phaseName, euros(l.rateCents)])).toEqual(
      expect.arrayContaining([
        ["Ponte pedonal do Freixo", "Estudo prévio", 38],
        ["Pavilhão industrial da Maia", "Projeto de execução", 35],
      ]),
    );
    const asPedro = (await loadProjectDashboard(db(), REFERENCE_DATE, project.get("freixo")!, {
      managedBy: member.get("pedro"),
    }))!;
    const projects = new Set(
      asPedro.profiles.find((p) => p.name === "Ana Ribeiro")!.lines.map((l) => l.projectCode),
    );
    expect(projects.has("2026-017")).toBe(false);
    expect(projects.has("2026-014")).toBe(true);
  });

  it("project from another company or that does not exist: nothing", async () => {
    const others = await testDb.company.findMany({ where: { id: { not: companyId } } });
    expect(
      await loadProjectDashboard(
        scopeToCompany(testDb, others[0]!.id),
        REFERENCE_DATE,
        project.get("freixo")!,
        {},
      ),
    ).toBeNull();
  });
});
