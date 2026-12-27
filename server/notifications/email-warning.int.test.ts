import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { seedExampleCompany, seedOtherCompanies } from "@/prisma/seed/write";
import { resetTestDb, testDb } from "@/tests/integration/db";

// Notification warning emails: who gets them, how many unread, at most one every 15 minutes, never
// to people who turned them off or in the demo.

const mocks = vi.hoisted(() => ({
  sent: [] as { kind: string; to: string; subject: string; text: string }[],
  later: [] as (() => Promise<void>)[],
}));
vi.mock("next/server", () => ({ after: (task: () => Promise<void>) => mocks.later.push(task) }));
vi.mock("@/server/email/send", () => ({
  sendEmail: async (email: { kind: string; to: string; subject: string; text: string }) => {
    mocks.sent.push(email);
  },
}));
vi.mock("@/i18n/navigation", () => ({
  getPathname: ({ href, locale }: { href: string; locale: string }) =>
    `/${locale}${locale === "en" && href === "/horas" ? "/hours" : href}`,
}));
vi.mock("@/server/data/db", async () => {
  const { testDb } = await import("@/tests/integration/db");
  return { prisma: testDb };
});

const { sendNotificationWarnings, warnByEmail } = await import("./email-warning");

let companyId: string;
let member: Map<string, string>;
const T0 = new Date("2026-12-03T10:00:00Z");
const minutes = (n: number) => new Date(T0.getTime() + n * 60_000);

async function notify(key: string) {
  await testDb.notification.create({
    data: {
      companyId,
      recipientId: member.get(key)!,
      type: "HOURS_APPROVED",
      entityType: "TimesheetWeek",
      entityId: "w",
      data: { week: 49 },
    },
  });
}

beforeAll(async () => {
  await resetTestDb();
  const seeded = await seedExampleCompany(testDb);
  await seedOtherCompanies(testDb);
  companyId = seeded.companyId;
  member = seeded.memberIds as Map<string, string>;
}, 120_000);

beforeEach(() => {
  mocks.sent = [];
  mocks.later = [];
});

afterAll(async () => {
  await testDb.$disconnect();
});

describe("notification warning emails", () => {
  it("says how many are unread, in the person's language, without details", async () => {
    const ana = member.get("ana")!;
    const unread = await testDb.notification.count({
      where: { recipientId: ana, readAt: null },
    });
    expect(await sendNotificationWarnings([ana], T0)).toEqual([ana]);
    expect(mocks.sent).toHaveLength(1);
    expect(mocks.sent[0]).toMatchObject({
      kind: "notifications",
      to: "ana.ribeiro@empresa.example",
      subject: "Tem notificações novas no Timesheet",
    });
    expect(unread).toBe(1);
    expect(mocks.sent[0]!.text).toContain("Tem 1 notificação por ler no Timesheet.");
    expect(mocks.sent[0]!.text).toContain("/pt/horas");
  });

  it("at most one every 15 minutes per person", async () => {
    const ana = member.get("ana")!;
    await notify("ana");
    expect(await sendNotificationWarnings([ana], minutes(10))).toEqual([]);
    expect(await sendNotificationWarnings([ana], minutes(16))).toEqual([ana]);
  });

  it("never to people who turned the emails off, are inactive or have nothing unread", async () => {
    const joao = member.get("joao")!;
    const tiago = member.get("tiago")!;
    const marta = member.get("marta")!;
    await testDb.member.update({ where: { id: joao }, data: { notificationEmails: false } });
    await notify("joao");
    await notify("tiago");
    await testDb.notification.updateMany({
      where: { recipientId: marta },
      data: { readAt: T0 },
    });
    expect(await sendNotificationWarnings([joao, tiago, marta], T0)).toEqual([]);
    expect(mocks.sent).toHaveLength(0);
  });

  it("never in the demo", async () => {
    const pedro = member.get("pedro")!;
    await notify("pedro");
    await testDb.company.update({ where: { id: companyId }, data: { isDemo: true } });
    expect(await sendNotificationWarnings([pedro], T0)).toEqual([]);
    await testDb.company.update({ where: { id: companyId }, data: { isDemo: false } });
  });

  it("warnByEmail schedules it for after the response, once per person", async () => {
    const sofia = member.get("sofia")!;
    await notify("sofia");
    warnByEmail([sofia, sofia]);
    expect(mocks.sent).toHaveLength(0);
    expect(mocks.later).toHaveLength(1);
    await mocks.later[0]!();
    expect(mocks.sent.map((e) => e.to)).toEqual(["sofia.almeida@empresa.example"]);
    warnByEmail([]);
    expect(mocks.later).toHaveLength(1);
  });
});
