import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { seedExampleCompany, seedOtherCompanies } from "@/prisma/seed/write";
import { resetTestDb, testDb } from "@/tests/integration/db";

// Vacation year close: the admin carries over to 2027 the days left from 2026. Seed: Ana has 25 + 3
// days in 2026, 18 approved and 4 pending (28-31 Dec): 6 left. Today = 15 Jan 2027, unless the test
// says otherwise.

const mocks = vi.hoisted(() => ({
  ctx: null as unknown,
  today: "2027-01-15",
  hook: null as null | { model: string; operation: string; run: () => Promise<unknown> },
}));
vi.mock("@/server/auth/session", () => ({
  getCtx: async () => mocks.ctx,
  getActionCtx: async () => mocks.ctx,
}));
vi.mock("@/server/today", () => ({ appToday: () => mocks.today }));
vi.mock("@/server/notifications/email-warning", () => ({ warnByEmail: () => {} }));
vi.mock("@/server/email/send", () => ({ sendEmail: async () => {} }));
vi.mock("@/server/auth/better-auth", () => ({
  AUTH_ERRORS: {},
  auth: { $context: Promise.resolve({ password: { hash: async (p: string) => `hash:${p}` } }) },
}));
vi.mock("@/i18n/navigation", () => ({
  getPathname: ({ href, locale }: { href: string; locale: string }) => `/${locale}${href}`,
}));
// A hook saves what "someone else" does right after a chosen read (as in concurrency.int.test.ts).
vi.mock("@/server/data/db", async () => {
  const { scopeToCompany } = await import("@/server/data/scoped");
  const { testDb } = await import("@/tests/integration/db");
  const hooked = testDb.$extends({
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          const result = await query(args);
          const next = mocks.hook;
          if (next && next.model === model && next.operation === operation) {
            mocks.hook = null;
            await next.run();
          }
          return result;
        },
      },
    },
  });
  return {
    prisma: testDb,
    forCompany: (id: string) => scopeToCompany(hooked as unknown as typeof testDb, id),
  };
});

const { carryOverVacationAction } = await import("./vacation-year");
const { saveMemberAction } = await import("./members");
const { requestVacationAction } = await import("./vacation");
const { loadCarryOver } = await import("@/server/data/vacation-year");
const { loadVacationYear } = await import("@/server/data/vacation");
const { scopeToCompany } = await import("@/server/data/scoped");

let companyId: string;
let member: Map<string, string>;
const id = (who: string) => member.get(who)!;
const db = () => scopeToCompany(testDb, companyId);
const as = (who: string, role: "USER" | "PM" | "ADMIN") => {
  mocks.ctx = {
    kind: "member",
    memberId: id(who),
    companyId,
    userId: `user-${who}`,
    role,
    name: who,
    companyName: "Engenharia Exemplo, Lda.",
    locale: "pt",
    isDemo: false,
    mustChangePassword: false,
  };
};
const panel = async () => (await loadCarryOver(db(), mocks.today))!;
const rowOf = async (who: string) => (await panel()).rows.find((r) => r.memberId === id(who));
const record = (who: string, year: number) =>
  testDb.vacationBalance.findUnique({ where: { memberId_year: { memberId: id(who), year } } });

/** A new person, created on the given date, with the given vacation records. */
async function newPerson(
  key: string,
  createdAt: string,
  vacationBaseDays: number,
  balances: { year: number; baseDays: number }[],
) {
  const user = await testDb.user.create({
    data: { id: randomUUID(), name: `Pessoa ${key}`, email: `${key}@transitar.example` },
  });
  const created = await testDb.member.create({
    data: {
      companyId,
      userId: user.id,
      jobTitle: "Engenheira",
      baseRateCents: 3000,
      vacationBaseDays,
      status: "ACTIVE",
      createdAt: new Date(`${createdAt}T09:00:00Z`),
    },
  });
  for (const b of balances) {
    await testDb.vacationBalance.create({
      data: { companyId, memberId: created.id, year: b.year, baseDays: b.baseDays },
    });
  }
  member.set(key, created.id);
  return created.id;
}

/** A person's form, as the user panel fills it in. */
async function formOf(who: string) {
  const m = await testDb.member.findUniqueOrThrow({
    where: { id: id(who) },
    include: { user: true },
  });
  return {
    id: m.id,
    name: m.user.name,
    email: m.user.email,
    jobTitle: m.jobTitle,
    access: m.access,
    vacationBaseDays: String(m.vacationBaseDays),
    carriedOverDays: "0",
    weeklyHours: "",
    weeklyFrom: "2027-01-18",
    baseRate: String(m.baseRateCents / 100),
    active: m.status !== "INACTIVE",
    scheduleTouched: false,
  };
}

beforeAll(async () => {
  await resetTestDb();
  const seeded = await seedExampleCompany(testDb);
  await seedOtherCompanies(testDb);
  companyId = seeded.companyId;
  member = seeded.memberIds as Map<string, string>;
  // Ana, Marta and Sofia were already in the app in 2025 (it is not their first year).
  for (const who of ["ana", "marta", "sofia"]) {
    await testDb.vacationBalance.create({
      data: { companyId, memberId: id(who), year: 2025, baseDays: 25 },
    });
  }
}, 120_000);

beforeEach(() => {
  mocks.today = "2027-01-15";
  mocks.hook = null;
  as("carlos", "ADMIN");
});

afterAll(async () => {
  mocks.hook = null;
  await testDb.$disconnect();
});

describe("vacation year close", () => {
  it("in 2027, the panel shows what each person has left from 2026 and warns about people with pending requests", async () => {
    const view = await panel();
    expect(view.year).toBe(2026);
    expect(view.carried).toBe(false);
    expect(await rowOf("ana")).toMatchObject({
      baseDays: 25,
      carriedOverDays: 3,
      approvedDays: 18,
      pendingDays: 4,
      leftoverDays: 6,
      firstYear: false,
      suggested: 6,
      saved: null,
    });
    // Marta has 28-31 Dec approved and no pending request.
    expect((await rowOf("marta"))?.pendingDays).toBe(0);
  });

  it("saving stores the days carried over to 2027; Ana sees 2027 with them and can request vacation; the 2026 balance does not change", async () => {
    expect(
      await carryOverVacationAction({ year: 2026, rows: [{ memberId: id("ana"), days: 6 }] }),
    ).toEqual({ ok: true, people: 1 });
    expect(await record("ana", 2027)).toMatchObject({
      baseDays: 25,
      carriedOverDays: 6,
      carriedAt: expect.any(Date),
    });
    expect((await loadVacationYear(db(), id("ana"), 2027)).balance).toMatchObject({
      baseDays: 25,
      carriedOverDays: 6,
      availableDays: 31,
    });
    expect((await loadVacationYear(db(), id("ana"), 2026)).balance.availableDays).toBe(6);

    // 1 Jun to 9 Jul 2027: more than 25 working days, only possible with the carried-over ones.
    as("ana", "USER");
    const dates = Array.from({ length: 39 }, (_, i) =>
      new Date(Date.UTC(2027, 5, 1 + i)).toISOString().slice(0, 10),
    );
    const result = await requestVacationAction({ dates });
    expect(result).toMatchObject({ ok: true, approved: false });
    expect(result.ok && result.days).toBeGreaterThan(25);
  });

  it("carrying over again shows the saved values and warns if what is left has changed", async () => {
    let view = await panel();
    expect(view.carried).toBe(true);
    expect(await rowOf("ana")).toMatchObject({ saved: 6, leftoverAtClose: 6, leftoverDays: 6 });
    // One of the pending days of 2026 stops counting: now 7 are left.
    await testDb.absence.updateMany({
      where: { memberId: id("ana"), date: new Date("2026-12-31"), status: "SUBMITTED" },
      data: { status: "CANCELLED" },
    });
    view = await panel();
    expect(await rowOf("ana")).toMatchObject({ saved: 6, leftoverAtClose: 6, leftoverDays: 7 });
    expect(view.rows.find((r) => r.memberId === id("marta"))?.saved).toBeNull();
  });

  it("people who joined in 2027 do not appear in the 2026 close; people whose first year was 2026 come at 0, with a notice", async () => {
    await newPerson("nova", "2027-01-10", 22, [{ year: 2027, baseDays: 22 }]);
    const rows = (await panel()).rows;
    expect(rows.some((r) => r.memberId === id("nova"))).toBe(false);
    // Rui only has a 2026 record: first year in the app.
    const rui = rows.find((r) => r.memberId === id("rui"))!;
    expect(rui.firstYear).toBe(true);
    expect(rui.leftoverDays).toBeGreaterThan(0);
    expect(rui.suggested).toBe(0);
    expect(
      await carryOverVacationAction({ year: 2026, rows: [{ memberId: id("nova"), days: 3 }] }),
    ).toEqual({ ok: false, error: "notFound" });
  });

  it("deactivated people do not appear in the close and cannot be carried over; once reactivated, they appear again", async () => {
    // Tiago has been deactivated since the database was prepared.
    expect((await panel()).rows.some((r) => r.memberId === id("tiago"))).toBe(false);
    expect(
      await carryOverVacationAction({ year: 2026, rows: [{ memberId: id("tiago"), days: 3 }] }),
    ).toEqual({ ok: false, error: "notFound" });
    expect(await record("tiago", 2027)).toBeNull();

    await testDb.member.update({ where: { id: id("tiago") }, data: { status: "ACTIVE" } });
    try {
      expect((await panel()).rows.some((r) => r.memberId === id("tiago"))).toBe(true);
    } finally {
      await testDb.member.update({ where: { id: id("tiago") }, data: { status: "INACTIVE" } });
    }
  });

  it("saving a person in January before the close does not make the year look carried over", async () => {
    const form = await formOf("marta");
    expect(await saveMemberAction({ ...form, baseRate: "21", carriedTouched: false })).toEqual({
      ok: true,
      id: id("marta"),
    });
    expect(await record("marta", 2027)).toMatchObject({ carriedOverDays: 0, carriedAt: null });
    expect(await rowOf("marta")).toMatchObject({ saved: null, leftoverAtClose: null });
  });

  it("saving the person without touching the carried-over days does not erase the close value", async () => {
    // Ana's panel was opened before the close and still shows 0 carried over.
    const form = await formOf("ana");
    expect(await saveMemberAction({ ...form, baseRate: "39", carriedTouched: false })).toEqual({
      ok: true,
      id: id("ana"),
    });
    expect(await record("ana", 2027)).toMatchObject({
      carriedOverDays: 6,
      carriedAt: expect.any(Date),
    });
    // When the admin touches the field, what they typed is saved.
    expect(
      await saveMemberAction({
        ...form,
        baseRate: "39",
        carriedOverDays: "8",
        carriedTouched: true,
      }),
    ).toEqual({ ok: true, id: id("ana") });
    expect((await record("ana", 2027))?.carriedOverDays).toBe(8);
  });

  it("admin only; previous year only; never people from another company or anonymised ones; values outside 0 to 60 refused", async () => {
    await newPerson("anonimizada", "2026-02-01", 22, [{ year: 2026, baseDays: 22 }]);
    await testDb.member.update({
      where: { id: id("anonimizada") },
      data: { status: "ANONYMIZED", anonymizedAt: new Date() },
    });
    const before = await testDb.vacationBalance.findMany({
      orderBy: [{ memberId: "asc" }, { year: "asc" }],
    });
    const ok = (days: number, who = "marta") => ({
      year: 2026,
      rows: [{ memberId: id(who), days }],
    });

    as("pedro", "PM");
    expect(await carryOverVacationAction(ok(5))).toEqual({ ok: false, error: "generic" });
    as("carlos", "ADMIN");
    expect(await carryOverVacationAction({ ...ok(5), year: 2025 })).toEqual({
      ok: false,
      error: "wrongYear",
    });
    expect(await carryOverVacationAction({ ...ok(5), year: 2027 })).toEqual({
      ok: false,
      error: "wrongYear",
    });
    // In December vacation for that year can still be booked: 2026 only closes from 1 Jan 2027.
    mocks.today = "2026-12-31";
    expect(await carryOverVacationAction(ok(5))).toEqual({ ok: false, error: "wrongYear" });
    mocks.today = "2027-01-15";

    const outsider = await testDb.member.findFirstOrThrow({
      where: { companyId: { not: companyId } },
    });
    expect(
      await carryOverVacationAction({ year: 2026, rows: [{ memberId: outsider.id, days: 5 }] }),
    ).toEqual({ ok: false, error: "notFound" });
    expect((await panel()).rows.some((r) => r.memberId === id("anonimizada"))).toBe(false);
    expect(await carryOverVacationAction(ok(5, "anonimizada"))).toEqual({
      ok: false,
      error: "notFound",
    });

    for (const days of [-1, 61, 2.5]) {
      expect(await carryOverVacationAction(ok(days))).toEqual({
        ok: false,
        error: "invalidInput",
      });
    }
    expect(
      await carryOverVacationAction({
        year: 2026,
        rows: [
          { memberId: id("marta"), days: 1 },
          { memberId: id("marta"), days: 2 },
        ],
      }),
    ).toEqual({ ok: false, error: "invalidInput" });
    expect(
      await testDb.vacationBalance.findMany({ orderBy: [{ memberId: "asc" }, { year: "asc" }] }),
    ).toEqual(before);
  });

  it("changing the base days no longer changes the balance of a past year without a record", async () => {
    // A 2025 record with 22 days, none for 2026; today the person has 30.
    await newPerson("antiga", "2025-03-01", 30, [{ year: 2025, baseDays: 22 }]);
    expect((await loadVacationYear(db(), id("antiga"), 2026)).balance).toMatchObject({
      baseDays: 22,
      carriedOverDays: 0,
    });
    expect(await rowOf("antiga")).toMatchObject({ baseDays: 22, leftoverDays: 22 });
  });

  it("closing the year and saving the person at the same time gives no error and loses no values", async () => {
    // The admin saves Sofia; between reading her and saving, another admin carries over 2026.
    expect(await record("sofia", 2027)).toBeNull();
    const form = await formOf("sofia");
    mocks.hook = {
      model: "Member",
      operation: "findFirst",
      run: () =>
        carryOverVacationAction({ year: 2026, rows: [{ memberId: id("sofia"), days: 5 }] }),
    };
    expect(await saveMemberAction({ ...form, baseRate: "45", carriedTouched: false })).toEqual({
      ok: true,
      id: id("sofia"),
    });
    expect(mocks.hook).toBeNull();
    expect(await record("sofia", 2027)).toMatchObject({
      carriedOverDays: 5,
      carriedAt: expect.any(Date),
    });
    expect(
      (await testDb.member.findUniqueOrThrow({ where: { id: id("sofia") } })).baseRateCents,
    ).toBe(4500);
  });

  it("each carry-over is recorded in the audit log", async () => {
    expect(
      await carryOverVacationAction({ year: 2026, rows: [{ memberId: id("ana"), days: 7 }] }),
    ).toEqual({ ok: true, people: 1 });
    const logs = await testDb.auditLog.findMany({
      where: { companyId, entityId: id("ana"), action: "vacation.carriedOver" },
      orderBy: { at: "asc" },
    });
    expect(logs.map((l) => [l.before, l.after])).toEqual([
      [null, { year: 2027, carriedOverDays: 6, leftoverDays: 6 }],
      [
        { year: 2027, carriedOverDays: 8 },
        { year: 2027, carriedOverDays: 7, leftoverDays: 7 },
      ],
    ]);
    expect(logs.every((l) => l.actorUserId === "user-carlos")).toBe(true);
  });
});
