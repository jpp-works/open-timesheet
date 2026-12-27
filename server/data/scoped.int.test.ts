import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { resetTestDb, testDb } from "@/tests/integration/db";
import { scopeToCompany, TenantScopeError } from "./scoped";

// Two companies with the same shape: team member, project, phase, week and line.
async function seedCompany(key: "a" | "b") {
  const company = await testDb.company.create({ data: { name: `Empresa ${key}` } });
  const user = await testDb.user.create({
    data: { id: `user-${key}`, name: `Pessoa ${key}`, email: `${key}@empresa.example` },
  });
  const member = await testDb.member.create({
    data: {
      companyId: company.id,
      userId: user.id,
      jobTitle: "Eng.",
      baseRateCents: 3800,
      vacationBaseDays: 25,
    },
  });
  const project = await testDb.project.create({
    data: {
      companyId: company.id,
      code: "2026-001",
      name: `Projeto ${key}`,
      client: "X",
      targetMarginBp: 2500,
    },
  });
  const phase = await testDb.phase.create({
    data: {
      companyId: company.id,
      projectId: project.id,
      name: "Execução",
      budgetCents: 3_200_000,
    },
  });
  const week = await testDb.timesheetWeek.create({
    data: { companyId: company.id, memberId: member.id, weekStart: new Date("2026-11-30") },
  });
  const line = await testDb.timesheetLine.create({
    data: { companyId: company.id, weekId: week.id, phaseId: phase.id, position: 0 },
  });
  return { company, user, member, project, phase, week, line };
}

let a: Awaited<ReturnType<typeof seedCompany>>;
let b: Awaited<ReturnType<typeof seedCompany>>;

beforeEach(async () => {
  await resetTestDb();
  a = await seedCompany("a");
  b = await seedCompany("b");
});

afterAll(async () => {
  await testDb.$disconnect();
});

describe("company-scoped client", () => {
  it("reads only its own company's records", async () => {
    const db = scopeToCompany(testDb, a.company.id);
    const projects = await db.project.findMany();
    expect(projects.map((p) => p.id)).toEqual([a.project.id]);
    expect(await db.member.count()).toBe(1);
  });

  it("does not find another company's record, even by id", async () => {
    const db = scopeToCompany(testDb, a.company.id);
    expect(await db.project.findUnique({ where: { id: b.project.id } })).toBeNull();
    expect(await db.phase.findFirst({ where: { id: b.phase.id } })).toBeNull();
  });

  it("refuses an explicit request for another company", async () => {
    const db = scopeToCompany(testDb, a.company.id);
    await expect(db.project.findMany({ where: { companyId: b.company.id } })).rejects.toThrow(
      TenantScopeError,
    );
  });

  it("does not change or delete another company's records", async () => {
    const db = scopeToCompany(testDb, a.company.id);
    const updated = await db.project.updateMany({
      where: { id: b.project.id },
      data: { name: "Roubado" },
    });
    expect(updated.count).toBe(0);
    await expect(
      db.project.update({ where: { id: b.project.id }, data: { name: "Roubado" } }),
    ).rejects.toThrow();
    const removed = await db.phaseMember.deleteMany({ where: { phaseId: b.phase.id } });
    expect(removed.count).toBe(0);
    const untouched = await testDb.project.findUniqueOrThrow({ where: { id: b.project.id } });
    expect(untouched.name).toBe("Projeto b");
  });

  it("always creates in the session's company", async () => {
    const db = scopeToCompany(testDb, a.company.id);
    const activity = await db.internalActivity.create({ data: { name: "Formação" } as never });
    expect(activity.companyId).toBe(a.company.id);
  });

  it("refuses to create for another company", async () => {
    const db = scopeToCompany(testDb, a.company.id);
    await expect(
      db.internalActivity.create({ data: { name: "Formação", companyId: b.company.id } }),
    ).rejects.toThrow(TenantScopeError);
    await expect(
      db.internalActivity.create({
        data: { name: "Formação", company: { connect: { id: b.company.id } } },
      }),
    ).rejects.toThrow(TenantScopeError);
  });

  it("does not allow moving a record to another company", async () => {
    const db = scopeToCompany(testDb, a.company.id);
    await expect(
      db.phase.update({ where: { id: a.phase.id }, data: { companyId: b.company.id } }),
    ).rejects.toThrow(TenantScopeError);
  });

  it("the company itself: only the session's", async () => {
    const db = scopeToCompany(testDb, a.company.id);
    expect((await db.company.findFirst())?.id).toBe(a.company.id);
    expect(await db.company.findUnique({ where: { id: b.company.id } })).toBeNull();
    await expect(db.company.findMany()).rejects.toThrow(TenantScopeError);
  });

  it("authentication tables stay out of the scoped client", async () => {
    const db = scopeToCompany(testDb, a.company.id);
    await expect(db.user.findMany()).rejects.toThrow(TenantScopeError);
    await expect(db.session.findMany()).rejects.toThrow(TenantScopeError);
  });

  it("nested write to another company: the database refuses", async () => {
    const db = scopeToCompany(testDb, a.company.id);
    // Putting company B's team member in company A's phase.
    await expect(
      db.phaseMember.create({
        data: { phaseId: a.phase.id, memberId: b.member.id, rateCents: 3600 } as never,
      }),
    ).rejects.toThrow(/foreign key|Foreign key/);
  });

  it("without a company there is no client", () => {
    expect(() => scopeToCompany(testDb, "")).toThrow(TenantScopeError);
  });
});

describe("save or create (upsert) in the scoped client", () => {
  const create = () => ({
    companyId: a.company.id,
    code: "2026-009",
    name: "Novo",
    client: "X",
    targetMarginBp: 2500,
  });

  it("save or create does not let a record move to another company", async () => {
    const db = scopeToCompany(testDb, a.company.id);
    await expect(
      db.project.upsert({
        where: { id: a.project.id },
        create: create(),
        update: { companyId: b.company.id },
      }),
    ).rejects.toThrow(TenantScopeError);
    await expect(
      db.project.upsert({
        where: { id: a.project.id },
        create: create(),
        update: { company: { connect: { id: b.company.id } } },
      }),
    ).rejects.toThrow(TenantScopeError);
    expect(
      (await testDb.project.findUniqueOrThrow({ where: { id: a.project.id } })).companyId,
    ).toBe(a.company.id);
  });

  it("save or create refuses to search in another company", async () => {
    const db = scopeToCompany(testDb, a.company.id);
    await expect(
      db.project.upsert({
        where: { id: b.project.id, companyId: b.company.id },
        create: create(),
        update: { name: "Mudado" },
      }),
    ).rejects.toThrow(TenantScopeError);
    expect(await testDb.project.count({ where: { companyId: a.company.id } })).toBe(1);
  });

  it("save or create in the person's own company still works", async () => {
    const db = scopeToCompany(testDb, a.company.id);
    await db.project.upsert({
      where: { id: a.project.id },
      create: create(),
      update: { name: "Mudado" },
    });
    expect((await testDb.project.findUniqueOrThrow({ where: { id: a.project.id } })).name).toBe(
      "Mudado",
    );
  });
});

describe("save (update) in the scoped client", () => {
  // Nor the company relation.
  it("the scoped update refuses to change company through the company relation", async () => {
    const activity = await testDb.internalActivity.create({
      data: { companyId: a.company.id, name: "Formação" },
    });
    const db = scopeToCompany(testDb, a.company.id);
    await expect(
      db.internalActivity.update({
        where: { id: activity.id },
        data: { company: { connect: { id: b.company.id } } },
      }),
    ).rejects.toThrow(TenantScopeError);
    const after = await testDb.internalActivity.findUniqueOrThrow({ where: { id: activity.id } });
    expect(after.companyId).toBe(a.company.id);
  });
});

describe("database rules (CHECK)", () => {
  const entry = (extra: Record<string, unknown>) => ({
    companyId: a.company.id,
    lineId: a.line.id,
    memberId: a.member.id,
    phaseId: a.phase.id,
    date: new Date("2026-12-02"),
    hoursTenths: 40,
    ...extra,
  });

  it("hours only in multiples of 0.5 h", async () => {
    await expect(testDb.timeEntry.create({ data: entry({ hoursTenths: 7 }) })).rejects.toThrow(
      /TimeEntry_hours_check/,
    );
    await expect(
      testDb.timeEntry.create({ data: entry({ hoursTenths: 75 }) }),
    ).resolves.toBeTruthy();
  });

  it("rejecting requires a note (neither missing nor blank)", async () => {
    await expect(testDb.timeEntry.create({ data: entry({ status: "REJECTED" }) })).rejects.toThrow(
      /rejection_note_check/,
    );
    await expect(
      testDb.timeEntry.create({ data: entry({ status: "REJECTED", decisionNote: "   " }) }),
    ).rejects.toThrow(/rejection_note_check/);
    await expect(
      testDb.timeEntry.create({ data: entry({ status: "REJECTED", decisionNote: "Fase errada" }) }),
    ).resolves.toBeTruthy();
  });

  it("approving always stores the hourly cost and the date", async () => {
    await expect(
      testDb.timeEntry.create({ data: entry({ status: "APPROVED", decidedAt: new Date() }) }),
    ).rejects.toThrow(/TimeEntry_approval_check/);
    await expect(
      testDb.timeEntry.create({
        data: entry({ status: "APPROVED", decidedAt: new Date(), approvedRateCents: 3800 }),
      }),
    ).resolves.toBeTruthy();
  });

  it("a line has exactly one target", async () => {
    const activity = await testDb.internalActivity.create({
      data: { companyId: a.company.id, name: "Formação" },
    });
    await expect(
      testDb.timesheetLine.create({
        data: {
          companyId: a.company.id,
          weekId: a.week.id,
          phaseId: a.phase.id,
          internalActivityId: activity.id,
          position: 1,
        },
      }),
    ).rejects.toThrow(/TimesheetLine_target_check/);
  });

  it("the week starts on Monday", async () => {
    await expect(
      testDb.timesheetWeek.create({
        data: { companyId: a.company.id, memberId: a.member.id, weekStart: new Date("2026-12-01") },
      }),
    ).rejects.toThrow(/TimesheetWeek_monday_check/);
  });

  it("budget never negative and margin below 100 %", async () => {
    await expect(
      testDb.phase.create({
        data: { companyId: a.company.id, projectId: a.project.id, name: "X", budgetCents: -1 },
      }),
    ).rejects.toThrow(/Phase_budget_check/);
    await expect(
      testDb.project.update({ where: { id: a.project.id }, data: { targetMarginBp: 10_000 } }),
    ).rejects.toThrow(/Project_margin_check/);
  });

  it("calendar: municipal with month and day, company day with a date", async () => {
    await expect(
      testDb.calendarDay.create({
        data: {
          companyId: a.company.id,
          type: "MUNICIPAL",
          name: "São João",
          date: new Date("2026-06-24"),
        },
      }),
    ).rejects.toThrow(/CalendarDay_shape_check/);
    await expect(
      testDb.calendarDay.create({
        data: { companyId: a.company.id, type: "MUNICIPAL", name: "São João", month: 6, day: 24 },
      }),
    ).resolves.toBeTruthy();
  });
});
