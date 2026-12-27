import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { isWeekend } from "@/lib/dates";
import { seedExampleCompany, seedOtherCompanies } from "@/prisma/seed/write";
import { resetTestDb, testDb } from "@/tests/integration/db";

// Management › Calendar and absences, with the seed and the session mocked.

const session = vi.hoisted(() => ({ ctx: null as unknown }));
vi.mock("@/server/auth/session", () => ({
  getCtx: async () => session.ctx,
  getActionCtx: async () => session.ctx,
}));
vi.mock("@/server/data/db", async () => {
  const { scopeToCompany } = await import("@/server/data/scoped");
  const { testDb } = await import("@/tests/integration/db");
  return { prisma: testDb, forCompany: (id: string) => scopeToCompany(testDb, id) };
});

const actions = await import("./calendar");
const { loadCalendar, loadCalendarAdmin } = await import("@/server/data/calendar");
const { scopeToCompany } = await import("@/server/data/scoped");

let companyId: string;
let member: Map<string, string>;
const db = () => scopeToCompany(testDb, companyId);
const as = (who: string, role: "PM" | "ADMIN") => {
  session.ctx = { kind: "member", memberId: member.get(who), companyId, userId: "u", role };
};

beforeAll(async () => {
  await resetTestDb();
  const seeded = await seedExampleCompany(testDb);
  await seedOtherCompanies(testDb);
  companyId = seeded.companyId;
  member = seeded.memberIds as Map<string, string>;
}, 120_000);

beforeEach(() => as("carlos", "ADMIN"));

afterAll(async () => {
  await testDb.$disconnect();
});

describe("year calendar", () => {
  it("2026 as in the prototype: 16 days, national ones without an id", async () => {
    const data = await loadCalendarAdmin(db(), 2026);
    expect(data.days).toHaveLength(16);
    expect(data.days.filter((d) => d.type === "national")).toHaveLength(13);
    expect(data.days.find((d) => d.date === "2026-06-24")).toMatchObject({
      type: "municipal",
      name: "São João",
    });
    expect(data.days.filter((d) => d.type === "company").map((d) => d.name)).toEqual([
      "Ponte de Ano Novo",
      "Carnaval",
    ]);
    expect(data.days.filter((d) => d.type === "national").every((d) => d.id === null)).toBe(true);
    expect(data.days.filter((d) => !isWeekend(d.date))).toHaveLength(12);
    // In 2027 the 2026 company days do not appear; the municipal one repeats.
    const next = await loadCalendarAdmin(db(), 2027);
    expect(next.days.filter((d) => d.type === "company")).toHaveLength(0);
    expect(next.days.find((d) => d.type === "municipal")?.date).toBe("2027-06-24");
    expect(data.absenceTypes[0]).toMatchObject({ name: "Férias", system: true });
    expect(data.activities.map((a) => a.name)).toEqual(["Formação", "Horas não faturadas"]);
  });
});

describe("days", () => {
  it("adds and removes (archives), with an audit log entry", async () => {
    expect(
      await actions.addCalendarDayAction({
        date: "2027-02-15",
        name: "Dia da empresa",
        type: "COMPANY",
      }),
    ).toEqual({ ok: true });
    expect(
      await actions.addCalendarDayAction({
        date: "2026-05-23",
        name: "Dia da cidade",
        type: "MUNICIPAL",
      }),
    ).toEqual({ ok: true });
    const calendar = await loadCalendar(db());
    expect(calendar.companyDays).toContainEqual({ date: "2027-02-15", name: "Dia da empresa" });
    expect(calendar.municipal).toContainEqual({ month: 5, day: 23, name: "Dia da cidade" });

    const row = (await loadCalendarAdmin(db(), 2027)).days.find((d) => d.date === "2027-02-15")!;
    expect(await actions.removeCalendarDayAction({ id: row.id })).toEqual({ ok: true });
    expect((await loadCalendar(db())).companyDays.map((d) => d.date)).not.toContain("2027-02-15");
    expect(await testDb.calendarDay.findUnique({ where: { id: row.id! } })).toMatchObject({
      archivedAt: expect.any(Date),
    });
    expect(
      await testDb.auditLog.count({
        where: { companyId, action: { in: ["calendarDay.created", "calendarDay.removed"] } },
      }),
    ).toBe(3);
  });

  it("does not allow setting a day that already has hours, not even as municipal in another year", async () => {
    // The seed has hours on 25 Nov and 19 Mar 2026.
    expect(
      await actions.addCalendarDayAction({ date: "2026-11-25", name: "Ponte", type: "COMPANY" }),
    ).toEqual({ ok: false, error: "dateHasRecords" });
    expect(
      await actions.addCalendarDayAction({
        date: "2027-03-19",
        name: "Dia de São José",
        type: "MUNICIPAL",
      }),
    ).toEqual({ ok: false, error: "dateHasRecords" });
  });

  it("does not allow setting the same date twice or 29 February as municipal", async () => {
    expect(
      await actions.addCalendarDayAction({ date: "2026-12-25", name: "Natal", type: "COMPANY" }),
    ).toEqual({ ok: false, error: "dateTaken" });
    expect(
      await actions.addCalendarDayAction({ date: "2026-06-24", name: "Outro", type: "COMPANY" }),
    ).toEqual({ ok: false, error: "dateTaken" });
    expect(
      await actions.addCalendarDayAction({
        date: "2028-02-29",
        name: "Bissexto",
        type: "MUNICIPAL",
      }),
    ).toEqual({ ok: false, error: "invalidInput" });
  });
});

describe("removing a public holiday does not change past weeks (bug 14)", () => {
  it("São João removed in November still applies in June of that year", async () => {
    const { blockedCalendar } = await import("@/server/data/calendar");
    const row = (await loadCalendarAdmin(db(), 2026)).days.find((d) => d.date === "2026-06-24")!;
    // Removed on 14 Nov 2026: the holiday applies until that date; not afterwards.
    await testDb.calendarDay.update({
      where: { id: row.id! },
      data: { archivedAt: new Date("2026-11-14T10:00:00Z") },
    });
    const dates = blockedCalendar(await loadCalendar(db()), [2026, 2027]).map((d) => d.date);
    expect(dates).toContain("2026-06-24");
    expect(dates).not.toContain("2027-06-24");
    // It no longer appears in Settings (only the days in force).
    expect((await loadCalendarAdmin(db(), 2027)).days.map((d) => d.date)).not.toContain(
      "2027-06-24",
    );
  });

  it("a company day removed before its date stops counting", async () => {
    const created = await testDb.calendarDay.create({
      data: {
        companyId,
        type: "COMPANY",
        name: "Ponte",
        date: new Date("2027-04-30"),
        archivedAt: new Date("2026-11-14T10:00:00Z"),
      },
    });
    const dates = (await loadCalendar(db())).companyDays.map((d) => d.date);
    expect(dates).not.toContain("2027-04-30");
    await testDb.calendarDay.delete({ where: { id: created.id } });
  });
});

describe("absence types and internal activities", () => {
  it("creates, refuses repeated names and archives; Férias cannot be removed", async () => {
    expect(await actions.addAbsenceTypeAction({ name: "Casamento" })).toEqual({ ok: true });
    expect(await actions.addAbsenceTypeAction({ name: " casamento " })).toEqual({
      ok: false,
      error: "nameTaken",
    });
    const types = (await loadCalendarAdmin(db(), 2026)).absenceTypes;
    const wedding = types.find((t) => t.name === "Casamento")!;
    expect(await actions.removeAbsenceTypeAction({ id: wedding.id })).toEqual({ ok: true });
    expect(await actions.removeAbsenceTypeAction({ id: types[0].id })).toEqual({
      ok: false,
      error: "systemType",
    });
    const after = (await loadCalendarAdmin(db(), 2026)).absenceTypes.map((t) => t.name);
    expect(after).not.toContain("Casamento");
    expect(await testDb.absenceType.count({ where: { companyId, name: "Casamento" } })).toBe(1);

    expect(await actions.addActivityAction({ name: "Propostas" })).toEqual({ ok: true });
    const propostas = (await loadCalendarAdmin(db(), 2026)).activities.find(
      (a) => a.name === "Propostas",
    )!;
    expect(await actions.removeActivityAction({ id: propostas.id })).toEqual({ ok: true });
    expect((await loadCalendarAdmin(db(), 2026)).activities.map((a) => a.name)).toEqual([
      "Formação",
      "Horas não faturadas",
    ]);
  });

  it("admin only", async () => {
    as("pedro", "PM");
    expect(await actions.addActivityAction({ name: "Reuniões" })).toEqual({
      ok: false,
      error: "forbidden",
    });
    expect(
      await actions.addCalendarDayAction({ date: "2026-08-14", name: "Ponte", type: "COMPANY" }),
    ).toEqual({ ok: false, error: "forbidden" });
  });
});
