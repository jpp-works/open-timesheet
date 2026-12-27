import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { seedExampleCompany, seedOtherCompanies } from "@/prisma/seed/write";
import { resetTestDb, testDb } from "@/tests/integration/db";
import { scopeToCompany, type ScopedDb } from "./scoped";
import { loadLineOptions, loadWeek } from "./timesheet";

// The grid from the seed (Main.dc.html; reference date 3 Dec 2026).

let db: ScopedDb;
let otherDb: ScopedDb;
let member: Map<string, string>;
const id = (who: string) => member.get(who)!;
const tenths = (view: Awaited<ReturnType<typeof loadWeek>>) =>
  view.lines.map((l) => [
    l.target.kind === "phase" ? l.target.projectCode : l.target.name,
    l.cells.map((c) => c.tenths / 10),
  ]);

beforeAll(async () => {
  await resetTestDb();
  const seeded = await seedExampleCompany(testDb);
  await seedOtherCompanies(testDb);
  db = scopeToCompany(testDb, seeded.companyId);
  member = seeded.memberIds as Map<string, string>;
  const other = await testDb.company.findFirstOrThrow({
    where: { id: { not: seeded.companyId } },
  });
  otherDb = scopeToCompany(testDb, other.id);
}, 120_000);

afterAll(async () => {
  await testDb.$disconnect();
});

describe("Ana's week 49 (submitted, awaiting approval)", () => {
  it("prototype lines and hours, 1 Dec public holiday and 4 Dec vacation", async () => {
    const week = await loadWeek(db, id("ana"), "2026-11-30");
    expect(week.status).toBe("SUBMITTED");
    expect(tenths(week)).toEqual([
      ["2026-014", [4, 0, 6, 3, 0, 0, 0]],
      ["2026-021", [3, 0, 2, 4.5, 0, 0, 0]],
      ["2026-009", [1, 0, 0, 0.5, 0, 0, 0]],
    ]);
    expect(week.lines[0].target).toMatchObject({
      kind: "phase",
      projectName: "Ponte pedonal do Freixo",
    });
    expect(week.days.map((d) => d.block)).toEqual([
      null,
      "holiday",
      null,
      null,
      "vacation",
      "weekend",
      "weekend",
    ]);
    expect(week.check).toMatchObject({ totalTenths: 400, missingTenths: 0, canSubmit: true });
    // Submitted and with no unlocks: nothing can be typed.
    expect(week.editableDays).toEqual([]);
  });

  it("week 48 is approved", async () => {
    const week = await loadWeek(db, id("ana"), "2026-11-23");
    expect(week.status).toBe("APPROVED");
    expect(week.lines.every((l) => l.status === "APPROVED")).toBe(true);
    expect(week.check.totalTenths).toBe(400);
  });
});

describe("weeks not started", () => {
  it("week 50: empty, editable on working days except the 8 Dec public holiday", async () => {
    const week = await loadWeek(db, id("ana"), "2026-12-07");
    expect(week).toMatchObject({ weekId: null, status: "DRAFT", lines: [] });
    expect(week.editableDays).toEqual(["2026-12-07", "2026-12-09", "2026-12-10", "2026-12-11"]);
    expect(week.check).toMatchObject({ totalTenths: 80, missingTenths: 320, canSubmit: false });
  });

  it("week 53: pending vacation blocks without counting; 1 Jan is a public holiday", async () => {
    const week = await loadWeek(db, id("ana"), "2026-12-28");
    expect(week.days.map((d) => [d.block, d.autoTenths])).toEqual([
      ["vacationPending", 0],
      ["vacationPending", 0],
      ["vacationPending", 0],
      ["vacationPending", 0],
      ["holiday", 80],
      ["weekend", 0],
      ["weekend", 0],
    ]);
    expect(week.editableDays).toEqual([]);
  });

  it("part-time: Inês has 20 h a week and the public holiday fills in 4 h", async () => {
    const week = await loadWeek(db, id("ines"), "2026-11-30");
    expect(week.weeklyTenths).toBe(200);
    expect(week.days[1].autoTenths).toBe(40);
  });
});

describe("absences in the grid", () => {
  it("João's day off in lieu on 24 Dec: pending absence line", async () => {
    const week = await loadWeek(db, id("joao"), "2026-12-21");
    expect(week.lines).toHaveLength(1);
    expect(week.lines[0]).toMatchObject({
      target: { kind: "absence", name: "Dia cedido" },
      status: "SUBMITTED",
      totalTenths: 80,
    });
    expect(week.lines[0].cells[3]).toEqual({ date: "2026-12-24", tenths: 80, status: "SUBMITTED" });
    expect(week.days[4].block).toBe("holiday"); // Christmas
  });
});

describe("lines that can be added", () => {
  it("team phases not yet in the week, internal activities and absences without vacation", async () => {
    const week = await loadWeek(db, id("ana"), "2026-11-30");
    const options = await loadLineOptions(
      db,
      id("ana"),
      week.lines.map((l) => l.target),
    );
    // Ana is in three Freixo phases; only the execution one is in this week.
    const inWeek = week.lines.flatMap((l) => (l.target.kind === "phase" ? [l.target.phaseId] : []));
    const offered = options.phases.flatMap((o) => (o.kind === "phase" ? [o.phaseId] : []));
    expect(offered.length).toBeGreaterThan(0);
    expect(offered.filter((phaseId) => inWeek.includes(phaseId))).toEqual([]);
    expect(options.internal.map((o) => (o.kind === "internal" ? o.name : ""))).toEqual([
      "Formação",
      "Horas não faturadas",
    ]);
    const absences = options.absences.map((o) => (o.kind === "absence" ? o.name : ""));
    expect(absences).toContain("Dia cedido");
    expect(absences).not.toContain("Férias");
  });
});

describe("isolation and unlocks", () => {
  it("another company sees neither the week nor the person's phases", async () => {
    const week = await loadWeek(otherDb, id("ana"), "2026-11-30");
    expect(week.lines).toEqual([]);
    const options = await loadLineOptions(otherDb, id("ana"));
    expect(options.phases).toEqual([]);
  });

  it("an unlock approved after submission opens those days", async () => {
    const week = await testDb.timesheetWeek.findFirstOrThrow({
      where: { memberId: id("ana"), weekStart: new Date("2026-11-30") },
      include: { lines: true },
    });
    const unlock = await testDb.unlockRequest.create({
      data: {
        companyId: week.companyId,
        memberId: id("ana"),
        phaseId: week.lines[0].phaseId!,
        startDate: new Date("2026-12-02"),
        endDate: new Date("2026-12-03"),
        reason: "Horas na fase errada",
        status: "APPROVED",
        decidedById: id("pedro"),
        decidedAt: new Date("2026-12-03T09:00:00Z"),
      },
    });
    const view = await loadWeek(db, id("ana"), "2026-11-30");
    expect(view.editableDays).toEqual(["2026-12-02", "2026-12-03"]);
    await testDb.unlockRequest.delete({ where: { id: unlock.id } });
  });
});
