import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { seedDeveloper, seedExampleCompany, seedOtherCompanies } from "@/prisma/seed/write";
import { resetTestDb, testDb } from "@/tests/integration/db";

// Developer panel: creating companies with their first admin and resending the invitation.

const mocks = vi.hoisted(() => ({
  ctx: null as unknown,
  sent: [] as { kind: string; to: string; text: string; subject: string }[],
}));
vi.mock("@/server/auth/session", () => ({
  getCtx: async () => mocks.ctx,
  getActionCtx: async () => mocks.ctx,
}));
vi.mock("@/server/today", () => ({
  appToday: () => "2026-12-03",
  appNow: () => new Date("2026-12-03T10:00:00Z"),
}));
vi.mock("@/server/email/send", () => ({
  sendEmail: async (email: { kind: string; to: string; text: string; subject: string }) => {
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
  const { testDb } = await import("@/tests/integration/db");
  return { prisma: testDb };
});

const actions = await import("./companies");
const { createCompanyAction, resendAdminInviteAction } = actions;
const { loadCompanies } = await import("@/server/data/companies");

const byName = async (name: string) => (await loadCompanies()).find((c) => c.name === name)!;

let developerId: string;
const asDeveloper = (locale = "pt") => {
  mocks.ctx = {
    kind: "developer",
    role: "DEVELOPER",
    userId: developerId,
    locale,
    name: "Dev",
    email: "developer@timesheet.local",
  };
};

beforeAll(async () => {
  await resetTestDb();
  await seedExampleCompany(testDb);
  await seedOtherCompanies(testDb);
  developerId = (await seedDeveloper(testDb, "dev@plataforma.example", "x")).id;
}, 120_000);

beforeEach(() => {
  asDeveloper();
  mocks.sent = [];
});

afterAll(async () => {
  await testDb.$disconnect();
});

describe("new company", () => {
  it("creates the company in setup, with the defaults and the first admin", async () => {
    const result = await createCompanyAction({
      companyName: "Estruturas do Norte, Lda.",
      adminName: "Rita Sousa",
      adminEmail: " Rita.Sousa@EstruturasNorte.pt ",
    });
    expect(result).toMatchObject({ ok: true });
    const id = (result as { id: string }).id;

    const company = (await loadCompanies()).find((c) => c.id === id)!;
    expect(company).toMatchObject({
      name: "Estruturas do Norte, Lda.",
      status: "SETUP",
      admin: { name: "Rita Sousa", email: "rita.sousa@estruturasnorte.pt" },
      activeUsers: 0,
      invites: 1,
      lastSeenAt: null,
    });
    const types = await testDb.absenceType.findMany({ where: { companyId: id } });
    expect(types.find((t) => t.systemKey === "VACATION")?.name).toBe("Férias");
    expect(types).toHaveLength(6);
    expect(await testDb.internalActivity.count({ where: { companyId: id } })).toBe(2);
    expect(await testDb.companySettings.count({ where: { companyId: id } })).toBe(1);
    expect(await testDb.scheduleChange.findFirst({ where: { companyId: id } })).toMatchObject({
      weeklyHoursTenths: 400,
      memberId: null,
      effectiveFrom: new Date("2000-01-01T00:00:00Z"),
    });
    const admin = await testDb.member.findFirstOrThrow({
      where: { companyId: id },
      include: { user: true },
    });
    expect(admin).toMatchObject({
      access: "ADMIN",
      status: "INVITED",
      jobTitle: "Administrador",
      baseRateCents: 0,
      vacationBaseDays: 22,
      user: { mustChangePassword: true, locale: "pt" },
    });
    expect(mocks.sent).toHaveLength(1);
    expect(mocks.sent[0]).toMatchObject({
      kind: "companyAdmin",
      to: "rita.sousa@estruturasnorte.pt",
      subject: "A sua empresa no Timesheet · Estruturas do Norte, Lda.",
    });
    expect(
      await testDb.auditLog.count({
        where: { companyId: id, action: "company.created", actorUserId: developerId },
      }),
    ).toBe(1);
  });

  it("in English, with the names of the defaults in English", async () => {
    asDeveloper("en");
    const result = await createCompanyAction({
      companyName: "Northern Structures",
      adminName: "Sam Lee",
      adminEmail: "sam@northern.example",
    });
    const id = (result as { id: string }).id;
    const names = (await testDb.absenceType.findMany({ where: { companyId: id } })).map(
      (t) => t.name,
    );
    expect(names).toContain("Vacation");
    expect(mocks.sent[0]!.subject).toBe("Your company on Timesheet · Northern Structures");
  });

  it("email already used on the platform, invalid data and developer only", async () => {
    expect(
      await createCompanyAction({
        companyName: "Outra",
        adminName: "Carlos",
        adminEmail: "CARLOS.MENDES@empresa.example",
      }),
    ).toEqual({ ok: false, error: "emailTaken" });
    expect(
      await createCompanyAction({ companyName: "", adminName: "X", adminEmail: "x@y.pt" }),
    ).toEqual({ ok: false, error: "invalidInput" });
    mocks.ctx = { kind: "member", role: "ADMIN" };
    expect(
      await createCompanyAction({ companyName: "Y", adminName: "Y", adminEmail: "y@y.pt" }),
    ).toEqual({ ok: false, error: "forbidden" });
    expect(mocks.sent).toHaveLength(0);
  });
});

describe("resend invitation", () => {
  it("only in setup: new temporary password for the admin", async () => {
    const atelier = (await loadCompanies()).find((c) => c.name === "Atelier Estrutura+")!;
    expect(await resendAdminInviteAction({ companyId: atelier.id })).toMatchObject({ ok: true });
    // The test seed has no credential: the action creates it with the new temporary password.
    const account = await testDb.account.findFirstOrThrow({
      where: { user: { email: "rui@estruturamais.pt" }, providerId: "credential" },
      include: { user: true },
    });
    expect(account.password).toMatch(/^hash:/);
    expect(account.user.mustChangePassword).toBe(true);
    expect(mocks.sent[0]).toMatchObject({ kind: "companyAdmin", to: "rui@estruturamais.pt" });

    const geo = (await loadCompanies()).find((c) => c.name === "Geocontenção Norte, Lda.")!;
    expect(await resendAdminInviteAction({ companyId: geo.id })).toEqual({
      ok: false,
      error: "notSetup",
    });
  });
});

describe("suspend, reactivate and close", () => {
  it("suspending ends the sessions; reactivating makes it active again", async () => {
    const geo = await byName("Geocontenção Norte, Lda.");
    const admin = await testDb.user.findFirstOrThrow({
      where: { email: "marta.ferreira@geonorte.example" },
    });
    await testDb.session.create({
      data: {
        id: "s-geo",
        token: "t-geo",
        userId: admin.id,
        expiresAt: new Date("2027-01-01T00:00:00Z"),
      },
    });
    expect(
      await actions.suspendCompanyAction({
        companyId: geo.id,
        code: await codeFor("suspend", geo.id),
      }),
    ).toMatchObject({ ok: true });
    expect(await byName("Geocontenção Norte, Lda.")).toMatchObject({
      status: "SUSPENDED",
      suspendedAt: expect.any(Date),
    });
    expect(await testDb.session.count({ where: { userId: admin.id } })).toBe(0);
    expect(await actions.suspendCompanyAction({ companyId: geo.id, code: "000000" })).toEqual({
      ok: false,
      error: "invalidState",
    });

    expect(
      await actions.reactivateCompanyAction({
        companyId: geo.id,
        code: await codeFor("reactivate", geo.id),
      }),
    ).toMatchObject({ ok: true });
    expect(await byName("Geocontenção Norte, Lda.")).toMatchObject({
      status: "ACTIVE",
      suspendedAt: null,
    });
    expect(
      await testDb.auditLog.count({
        where: { companyId: geo.id, action: { in: ["company.suspended", "company.reactivated"] } },
      }),
    ).toBe(2);
  });

  it("closing asks for the name and schedules deletion for 30 days from now", async () => {
    const atelier = await byName("Atelier Estrutura+");
    expect(
      await actions.closeCompanyAction({
        companyId: atelier.id,
        confirmName: "Atelier",
        code: "000000",
      }),
    ).toEqual({ ok: false, error: "confirmMismatch" });
    expect(
      await actions.closeCompanyAction({
        companyId: atelier.id,
        confirmName: " Atelier Estrutura+ ",
        code: await codeFor("close", atelier.id),
      }),
    ).toMatchObject({ ok: true });
    expect(await byName("Atelier Estrutura+")).toMatchObject({
      status: "CLOSING",
      deletionScheduledAt: new Date("2027-01-02T00:00:00Z"),
    });
    // Nobody has signed in: reactivating returns it to "Em configuração".
    expect(
      await actions.reactivateCompanyAction({
        companyId: atelier.id,
        code: await codeFor("reactivate", atelier.id),
      }),
    ).toMatchObject({ ok: true });
    expect(await byName("Atelier Estrutura+")).toMatchObject({
      status: "SETUP",
      deletionScheduledAt: null,
    });
  });

  it("the demo cannot be suspended or closed; developer only", async () => {
    const demo = await testDb.company.create({
      data: { name: "Demonstração", status: "ACTIVE", isDemo: true },
    });
    expect(await actions.suspendCompanyAction({ companyId: demo.id, code: "000000" })).toEqual({
      ok: false,
      error: "demo",
    });
    expect(
      await actions.requestCompanyCodeAction({ companyId: demo.id, action: "suspend" }),
    ).toEqual({ ok: false, error: "demo" });
    expect(
      await actions.closeCompanyAction({
        companyId: demo.id,
        confirmName: "Demonstração",
        code: "000000",
      }),
    ).toEqual({ ok: false, error: "demo" });
    mocks.ctx = { kind: "member", role: "ADMIN" };
    expect(await actions.suspendCompanyAction({ companyId: demo.id, code: "000000" })).toEqual({
      ok: false,
      error: "forbidden",
    });
  });
});

describe("email code before suspending, reactivating and closing (6 Nov 2026)", () => {
  it("without the right code it does not happen; the email states the action and the company", async () => {
    const geo = await byName("Geocontenção Norte, Lda.");
    // Suspended in the tests above and reactivated: it is active.
    expect(await actions.suspendCompanyAction({ companyId: geo.id, code: "" })).toEqual({
      ok: false,
      error: "noCode",
    });
    expect(
      await actions.requestCompanyCodeAction({ companyId: geo.id, action: "reactivate" }),
    ).toEqual({ ok: false, error: "invalidState" });
    const code = await codeFor("suspend", geo.id);
    const email = mocks.sent.at(-1)!;
    expect(email).toMatchObject({ kind: "actionCode", to: "developer@timesheet.local" });
    expect(email.subject).toBe(`${code} é o código para suspender Geocontenção Norte, Lda.`);
    const wrong = code === "000000" ? "111111" : "000000";
    expect(await actions.suspendCompanyAction({ companyId: geo.id, code: wrong })).toEqual({
      ok: false,
      error: "wrongCode",
    });
    expect(await byName("Geocontenção Norte, Lda.")).toMatchObject({ status: "ACTIVE" });
    // The suspend code does not work for closing.
    expect(
      await actions.closeCompanyAction({
        companyId: geo.id,
        confirmName: "Geocontenção Norte, Lda.",
        code,
      }),
    ).toEqual({ ok: false, error: "noCode" });
    expect(await actions.suspendCompanyAction({ companyId: geo.id, code })).toMatchObject({
      ok: true,
    });
  });
});

/** Requests the code as the panel does and reads it from the sent email. */
async function codeFor(action: "suspend" | "reactivate" | "close", companyId: string) {
  expect(await actions.requestCompanyCodeAction({ companyId, action })).toMatchObject({ ok: true });
  const email = mocks.sent.at(-1)!;
  expect(email.kind).toBe("actionCode");
  return email.text.match(/\b\d{6}\b/)![0];
}
