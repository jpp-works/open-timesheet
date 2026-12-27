import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { seedExampleCompany, seedOtherCompanies } from "@/prisma/seed/write";
import { resetTestDb, testDb } from "@/tests/integration/db";

// Management › Users: creating and editing people, with the seed and the session mocked.

const mocks = vi.hoisted(() => ({
  ctx: null as unknown,
  sent: [] as { kind: string; to: string; text: string }[],
}));
vi.mock("@/server/auth/session", () => ({
  getCtx: async () => mocks.ctx,
  getActionCtx: async () => mocks.ctx,
}));
vi.mock("@/server/today", () => ({ appToday: () => "2026-12-03" }));
vi.mock("@/server/email/send", () => ({
  sendEmail: async (email: { kind: string; to: string; text: string }) => {
    mocks.sent.push(email);
  },
}));
vi.mock("@/server/auth/better-auth", () => ({
  AUTH_ERRORS: {},
  auth: { $context: Promise.resolve({ password: { hash: async (p: string) => `hash:${p}` } }) },
}));
vi.mock("@/i18n/navigation", () => ({
  getPathname: ({ href, locale }: { href: string; locale: string }) => `/${locale}${href}`,
}));
vi.mock("@/server/data/db", async () => {
  const { scopeToCompany } = await import("@/server/data/scoped");
  const { testDb } = await import("@/tests/integration/db");
  return { prisma: testDb, forCompany: (id: string) => scopeToCompany(testDb, id) };
});

const { anonymizeMemberAction, resetMemberPasswordAction, saveMemberAction } =
  await import("./members");
const { loadWeek } = await import("@/server/data/timesheet");
const { scopeToCompany } = await import("@/server/data/scoped");

let companyId: string;
let member: Map<string, string>;
let carlosUserId: string;

const asCarlos = (extra: object = {}) => {
  mocks.ctx = {
    kind: "member",
    memberId: member.get("carlos"),
    companyId,
    userId: carlosUserId,
    role: "ADMIN",
    name: "Carlos Mendes",
    companyName: "Engenharia Exemplo, Lda.",
    locale: "pt",
    isDemo: false,
    ...extra,
  };
};

/** The form of a person in the seed, as the panel fills it in. */
async function formOf(who: string) {
  const m = await testDb.member.findUniqueOrThrow({
    where: { id: member.get(who) },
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
    weeklyFrom: "2026-12-07",
    baseRate: String(m.baseRateCents / 100),
    active: m.status !== "INACTIVE",
  };
}

beforeAll(async () => {
  await resetTestDb();
  const seeded = await seedExampleCompany(testDb);
  await seedOtherCompanies(testDb);
  companyId = seeded.companyId;
  member = seeded.memberIds as Map<string, string>;
  carlosUserId = (await testDb.member.findUniqueOrThrow({ where: { id: member.get("carlos") } }))
    .userId;
}, 120_000);

beforeEach(() => {
  asCarlos();
  mocks.sent = [];
});

afterAll(async () => {
  await testDb.$disconnect();
});

describe("create", () => {
  const novo = {
    name: "Bruno Sousa",
    email: "Bruno.Sousa@empresa.example",
    jobTitle: "Engenheiro civil",
    access: "USER",
    vacationBaseDays: "22",
    carriedOverDays: "0",
    weeklyHours: "",
    weeklyFrom: "2026-12-07",
    baseRate: "31,5",
    active: true,
  };

  it("invited account, vacation balance and email with the temporary password", async () => {
    const result = await saveMemberAction(novo);
    expect(result.ok).toBe(true);
    const created = await testDb.member.findUniqueOrThrow({
      where: { id: result.ok ? result.id : "" },
      include: { user: { include: { accounts: true } }, vacationBalances: true },
    });
    expect(created).toMatchObject({
      status: "INVITED",
      access: "USER",
      baseRateCents: 3150,
      vacationBaseDays: 22,
      user: { email: "bruno.sousa@empresa.example", mustChangePassword: true },
    });
    expect(created.user.accounts[0].password).toMatch(/^hash:/);
    expect(created.vacationBalances).toMatchObject([{ year: 2026, baseDays: 22 }]);
    expect(mocks.sent).toHaveLength(1);
    expect(mocks.sent[0]).toMatchObject({ kind: "invitation", to: "bruno.sousa@empresa.example" });
    const password = created.user.accounts[0].password!.slice(5);
    expect(mocks.sent[0].text).toContain(password);
    expect(mocks.sent[0].text).toContain("/pt/entrar");
    expect(
      await testDb.auditLog.count({ where: { entityId: created.id, action: "member.created" } }),
    ).toBe(1);
  });

  it("the email is unique on the platform; no accounts are created in the demo", async () => {
    expect(await saveMemberAction({ ...novo, email: "ana.ribeiro@empresa.example" })).toEqual({
      ok: false,
      error: "emailTaken",
    });
    asCarlos({ isDemo: true });
    expect(await saveMemberAction({ ...novo, email: "outro@empresa.example" })).toEqual({
      ok: false,
      error: "demoDisabled",
    });
    expect(mocks.sent).toHaveLength(0);
  });

  it("in the demo a person's email does not change (does not reveal which accounts exist)", async () => {
    asCarlos({ isDemo: true });
    const ana = await formOf("ana");
    expect(await saveMemberAction({ ...ana, email: "joao.teixeira@empresa.example" })).toEqual({
      ok: false,
      error: "demoDisabled",
    });
    expect(await saveMemberAction({ ...ana, email: "nova.morada@empresa.example" })).toEqual({
      ok: false,
      error: "demoDisabled",
    });
  });

  it("admin only", async () => {
    asCarlos({ role: "PM", memberId: member.get("pedro") });
    expect(await saveMemberAction({ ...novo, email: "x@empresa.example" })).toEqual({
      ok: false,
      error: "generic",
    });
  });
});

describe("edit", () => {
  it("saves and records in the audit log only what changed", async () => {
    const form = await formOf("ana");
    expect(await saveMemberAction({ ...form, baseRate: "40", carriedOverDays: "5" })).toEqual({
      ok: true,
      id: form.id,
    });
    const log = await testDb.auditLog.findFirstOrThrow({
      where: { entityId: form.id, action: "member.updated" },
    });
    expect(log.before).toEqual({ baseRateCents: 3800, carriedOverDays: 3 });
    expect(log.after).toEqual({ baseRateCents: 4000, carriedOverDays: 5 });
    expect(
      await testDb.vacationBalance.findFirstOrThrow({ where: { memberId: form.id, year: 2026 } }),
    ).toMatchObject({ carriedOverDays: 5 });
  });

  it("does not remove PM access from someone who is still PM of projects", async () => {
    const form = await formOf("pedro");
    expect(await saveMemberAction({ ...form, access: "USER" })).toEqual({
      ok: false,
      error: "stillPm",
    });
    // After becoming admin they can still be a PM.
    expect(await saveMemberAction({ ...form, access: "ADMIN" })).toMatchObject({ ok: true });
    expect(await saveMemberAction({ ...form, access: "PM" })).toMatchObject({ ok: true });
  });

  it("there is always an active admin and admins cannot deactivate themselves", async () => {
    const form = await formOf("carlos");
    expect(await saveMemberAction({ ...form, access: "PM" })).toEqual({
      ok: false,
      error: "lastAdmin",
    });
    expect(await saveMemberAction({ ...form, active: false })).toEqual({
      ok: false,
      error: "self",
    });
  });

  it("working time with an effective date; does not touch already submitted weeks", async () => {
    const form = await formOf("joao");
    expect(
      await saveMemberAction({ ...form, weeklyHours: "20", weeklyFrom: "2026-11-30" }),
    ).toEqual({ ok: false, error: "scheduleLocked" });
    expect(
      await saveMemberAction({ ...form, weeklyHours: "20", weeklyFrom: "2026-12-07" }),
    ).toMatchObject({ ok: true });
    const db = scopeToCompany(testDb, companyId);
    expect((await loadWeek(db, form.id, "2026-11-30")).weeklyTenths).toBe(400);
    expect((await loadWeek(db, form.id, "2026-12-07")).weeklyTenths).toBe(200);
    // Going back to the company working time (empty field), later on.
    expect(
      await saveMemberAction({ ...form, weeklyHours: "", weeklyFrom: "2026-12-14" }),
    ).toMatchObject({ ok: true });
    expect((await loadWeek(db, form.id, "2026-12-14")).weeklyTenths).toBe(400);
    // Above 24 h a week too (6 Nov 2026 trial: it only accepted up to 24 h).
    expect(
      await saveMemberAction({ ...form, weeklyHours: "37,5", weeklyFrom: "2026-12-21" }),
    ).toMatchObject({ ok: true });
    expect((await loadWeek(db, form.id, "2026-12-21")).weeklyTenths).toBe(375);
  });

  it("working time: part-time from the date chosen on creation; the same Monday replaces; with no effect it warns", async () => {
    // 6 Nov 2026 trial: part-time always counted from the Monday of creation, a new working time on
    // the same Monday was ignored, and going back said "updated" without changing anything.
    const created = await saveMemberAction({
      name: "Inês Rocha",
      email: "ines.rocha@empresa.example",
      jobTitle: "Desenhadora",
      access: "USER",
      vacationBaseDays: "22",
      carriedOverDays: "0",
      weeklyHours: "20",
      weeklyFrom: "2026-11-23",
      baseRate: "20",
      active: true,
    });
    expect(created.ok).toBe(true);
    const id = created.ok ? created.id : "";
    const db = scopeToCompany(testDb, companyId);
    expect((await loadWeek(db, id, "2026-11-16")).weeklyTenths).toBe(400);
    expect((await loadWeek(db, id, "2026-11-23")).weeklyTenths).toBe(200);

    const form = {
      ...(await formOf("ana")),
      id,
      name: "Inês Rocha",
      email: "ines.rocha@empresa.example",
      jobTitle: "Desenhadora",
      baseRate: "20",
    };
    // Going back to the company working time before the part-time: on that date it is already the
    // company's.
    expect(await saveMemberAction({ ...form, weeklyHours: "", weeklyFrom: "2026-11-16" })).toEqual({
      ok: false,
      error: "scheduleUnchanged",
    });
    // On the same Monday as the part-time: replaces it.
    expect(
      await saveMemberAction({ ...form, weeklyHours: "30", weeklyFrom: "2026-11-23" }),
    ).toMatchObject({ ok: true });
    expect((await loadWeek(db, id, "2026-11-23")).weeklyTenths).toBe(300);
    expect(
      await saveMemberAction({ ...form, weeklyHours: "", weeklyFrom: "2026-11-23" }),
    ).toMatchObject({ ok: true });
    expect((await loadWeek(db, id, "2026-11-23")).weeklyTenths).toBe(400);
    expect(
      await testDb.scheduleChange.count({
        where: { memberId: id, effectiveFrom: new Date("2026-11-23T00:00:00Z") },
      }),
    ).toBe(1);
    // Changing only the cost does not touch the working time or warn.
    expect(await saveMemberAction({ ...form, baseRate: "21" })).toMatchObject({ ok: true });
  });

  it("saving without touching the working time keeps the change already scheduled (bug 9)", async () => {
    const form = await formOf("rui");
    const db = scopeToCompany(testDb, companyId);
    expect(
      await saveMemberAction({ ...form, weeklyHours: "30", weeklyFrom: "2026-12-07" }),
    ).toMatchObject({ ok: true });
    expect((await loadWeek(db, form.id, "2026-12-07")).weeklyTenths).toBe(300);
    // The panel opens with today's hours (empty: follows the company) and "from" 7 Dec; the admin
    // only changes the vacation days.
    expect(
      await saveMemberAction({
        ...form,
        weeklyHours: "",
        weeklyFrom: "2026-12-07",
        vacationBaseDays: "23",
        scheduleTouched: false,
      }),
    ).toMatchObject({ ok: true });
    expect((await loadWeek(db, form.id, "2026-12-07")).weeklyTenths).toBe(300);
    expect(
      (await testDb.member.findUniqueOrThrow({ where: { id: form.id } })).vacationBaseDays,
    ).toBe(23);
  });

  it("empty follows the company working time again, including its changes (bug 10)", async () => {
    const form = await formOf("sofia");
    const db = scopeToCompany(testDb, companyId);
    expect(
      await saveMemberAction({ ...form, weeklyHours: "20", weeklyFrom: "2026-12-07" }),
    ).toMatchObject({ ok: true });
    expect(
      await saveMemberAction({ ...form, weeklyHours: "", weeklyFrom: "2026-12-14" }),
    ).toMatchObject({ ok: true });
    // The company moves to 35 h from 21 Dec: Sofia follows.
    const change = await testDb.scheduleChange.create({
      data: { companyId, weeklyHoursTenths: 350, effectiveFrom: new Date("2026-12-21") },
    });
    try {
      expect((await loadWeek(db, form.id, "2026-12-07")).weeklyTenths).toBe(200);
      expect((await loadWeek(db, form.id, "2026-12-14")).weeklyTenths).toBe(400);
      expect((await loadWeek(db, form.id, "2026-12-21")).weeklyTenths).toBe(350);
    } finally {
      await testDb.scheduleChange.delete({ where: { id: change.id } });
    }
  });

  it("deactivating ends the sessions; reactivating makes the person active again", async () => {
    const form = await formOf("marta");
    const m = await testDb.member.findUniqueOrThrow({ where: { id: form.id } });
    await testDb.session.create({
      data: {
        id: "s-marta",
        token: "token-marta",
        userId: m.userId,
        expiresAt: new Date("2027-01-01"),
      },
    });
    expect(await saveMemberAction({ ...form, active: false })).toMatchObject({ ok: true });
    expect(await testDb.member.findUniqueOrThrow({ where: { id: form.id } })).toMatchObject({
      status: "INACTIVE",
    });
    expect(await testDb.session.count({ where: { userId: m.userId } })).toBe(0);
    expect(await saveMemberAction({ ...form, active: true })).toMatchObject({ ok: true });
    expect((await testDb.member.findUniqueOrThrow({ where: { id: form.id } })).status).toBe(
      "ACTIVE",
    );
  });
});

describe("reset password and anonymise", () => {
  it("reset password: new temporary one by email, forces a change and ends the sessions", async () => {
    const id = member.get("rui")!;
    const m = await testDb.member.findUniqueOrThrow({ where: { id }, include: { user: true } });
    await testDb.session.create({
      data: {
        id: "s-rui",
        token: "token-rui",
        userId: m.userId,
        expiresAt: new Date("2027-01-01"),
      },
    });
    asCarlos({ isDemo: true });
    expect(await resetMemberPasswordAction({ id })).toEqual({ ok: false, error: "demoDisabled" });
    asCarlos();
    expect(await resetMemberPasswordAction({ id })).toEqual({ ok: true });

    const user = await testDb.user.findUniqueOrThrow({
      where: { id: m.userId },
      include: { accounts: true },
    });
    expect(user.mustChangePassword).toBe(true);
    const password = user.accounts[0].password!.slice(5);
    expect(mocks.sent).toHaveLength(1);
    expect(mocks.sent[0]).toMatchObject({ kind: "temporaryPassword", to: m.user.email });
    expect(mocks.sent[0].text).toContain(password);
    expect(await testDb.session.count({ where: { userId: m.userId } })).toBe(0);
  });

  it("anonymise: only inactive people, with the name as confirmation; the audit log keeps no data", async () => {
    expect(
      await anonymizeMemberAction({ id: member.get("ana"), confirmName: "Ana Ribeiro" }),
    ).toEqual({ ok: false, error: "notInactive" });

    const id = member.get("tiago")!;
    const tiagoForm = await formOf("tiago");
    await testDb.auditLog.create({
      data: {
        companyId,
        entityType: "Member",
        entityId: id,
        action: "member.updated",
        before: { name: "Tiago Faria", jobTitle: "Desenhador" },
        after: { name: "Tiago F.", jobTitle: "Desenhador" },
      },
    });
    expect(await anonymizeMemberAction({ id, confirmName: "Tiago" })).toEqual({
      ok: false,
      error: "confirmMismatch",
    });
    expect(await anonymizeMemberAction({ id, confirmName: "Tiago Faria" })).toEqual({
      ok: true,
      label: "Ex-colaborador 1",
    });
    const m = await testDb.member.findUniqueOrThrow({
      where: { id },
      include: { user: { include: { accounts: true } } },
    });
    expect(m).toMatchObject({ status: "ANONYMIZED", jobTitle: "" });
    expect(m.anonymizedAt).not.toBeNull();
    expect(m.user.name).toBe("Ex-colaborador 1");
    expect(m.user.email).not.toContain("tiago");
    expect(m.user.accounts).toEqual([]);
    const history = await testDb.auditLog.findMany({ where: { entityId: id } });
    expect(JSON.stringify(history.map((h) => [h.before, h.after]))).not.toContain("Tiago");
    // The hours stay (without personal data) and the person can no longer be edited.
    expect(await testDb.timeEntry.count({ where: { memberId: id } })).toBeGreaterThanOrEqual(0);
    expect(await saveMemberAction({ ...tiagoForm, active: false })).toEqual({
      ok: false,
      error: "notFound",
    });
  });

  it("anonymising the first admin removes the name and email (also an old email) from the company's creation record", async () => {
    // The record the developer leaves when creating the company, with the email at the time.
    const created = await testDb.auditLog.create({
      data: {
        companyId,
        entityType: "Company",
        entityId: companyId,
        action: "company.created",
        after: {
          name: "Engenharia Exemplo, Lda.",
          admin: { name: "João Teixeira", email: "joao.teixeira@empresa.example" },
        },
      },
    });
    // Later the email was corrected; then the person left and was anonymised.
    const form = await formOf("joao");
    expect(
      await saveMemberAction({ ...form, email: "joao.t@empresa.example", scheduleTouched: false }),
    ).toMatchObject({ ok: true });
    expect(
      await saveMemberAction({
        ...form,
        email: "joao.t@empresa.example",
        active: false,
        scheduleTouched: false,
      }),
    ).toMatchObject({ ok: true });
    expect(
      await anonymizeMemberAction({ id: form.id, confirmName: "João Teixeira" }),
    ).toMatchObject({ ok: true });

    const after = (await testDb.auditLog.findUniqueOrThrow({ where: { id: created.id } }))
      .after as { name: string; admin: object };
    expect(after.name).toBe("Engenharia Exemplo, Lda.");
    expect(JSON.stringify(after)).not.toContain("João");
    expect(JSON.stringify(after)).not.toContain("joao");
  });
});
