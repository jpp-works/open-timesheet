import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { seedExampleCompany, seedOtherCompanies } from "@/prisma/seed/write";
import { resetTestDb, testDb } from "@/tests/integration/db";

// Management › Settings, with the seed and the session mocked. The logos go to a temporary folder.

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

const storageDir = await mkdtemp(join(tmpdir(), "timesheet-storage-"));
process.env.STORAGE_DIR = storageDir;
delete process.env.S3_BUCKET;

const { removeLogoAction, saveSettingsAction, uploadLogoAction } = await import("./settings");
const { loadSettings } = await import("@/server/data/settings");
const { fileStorage } = await import("@/server/storage");
const { scopeToCompany } = await import("@/server/data/scoped");

let companyId: string;
let member: Map<string, string>;
const db = () => scopeToCompany(testDb, companyId);
const as = (who: string, role: "PM" | "ADMIN", isDemo = false) => {
  session.ctx = { kind: "member", memberId: member.get(who), companyId, userId: "u", role, isDemo };
};
const TODAY = "2026-12-03";

const form = {
  companyName: "Engenharia Exemplo, Lda.",
  dailyHours: "8",
  dailyFrom: "2026-12-07",
  overtimeAllowed: true,
  maxDailyHours: "10",
  weekendEntryAllowed: false,
  weekendCountsAsOvertime: false,
  amberPct: "75",
  redPct: "100",
};

const logo = (bytes: Uint8Array<ArrayBuffer> | string, name = "logo.png") => {
  const data = new FormData();
  data.set("logo", new File([bytes], name));
  return data;
};
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const SVG = '<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg"></svg>';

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
  await rm(storageDir, { recursive: true, force: true });
});

describe("settings", () => {
  it("reads the seed's, with the traffic light examples", async () => {
    const view = await loadSettings(db(), TODAY);
    expect(view).toMatchObject({
      companyName: "Engenharia Exemplo, Lda.",
      logoUrl: null,
      nextMonday: "2026-12-07",
      dailyTenths: 80,
      overtimeAllowed: true,
      maxDailyTenths: 100,
      weekendEntryAllowed: false,
      amberPct: 75,
      redPct: 100,
    });
    expect(view.examples.map((e) => e.consumptionPct)).toEqual([41.9, 112.2]);
  });

  it("saves everything and the new working time only from the given Monday, with an audit log entry", async () => {
    expect(
      await saveSettingsAction({
        ...form,
        companyName: "Engenharia Exemplo, S.A.",
        dailyHours: "7,5",
        dailyFrom: "2027-01-04",
        maxDailyHours: "9",
        weekendEntryAllowed: true,
        weekendCountsAsOvertime: true,
        amberPct: "80",
        redPct: "110",
      }),
    ).toEqual({ ok: true });
    expect((await loadSettings(db(), TODAY)).dailyTenths).toBe(80);
    expect((await loadSettings(db(), "2027-01-01")).dailyTenths).toBe(75);
    expect(await loadSettings(db(), TODAY)).toMatchObject({
      companyName: "Engenharia Exemplo, S.A.",
      maxDailyTenths: 90,
      weekendEntryAllowed: true,
      weekendCountsAsOvertime: true,
      amberPct: 80,
      redPct: 110,
    });
    const log = await testDb.auditLog.findFirstOrThrow({
      where: { companyId, action: "settings.updated" },
    });
    expect(log.before).toMatchObject({
      companyName: "Engenharia Exemplo, Lda.",
      redThresholdPct: 100,
    });
    expect(log.after).toMatchObject({ weeklyHoursTenths: 375, from: "2027-01-04" });
  });

  it("a new working time on the same Monday replaces the previous one (bug 11)", async () => {
    const rows = () =>
      testDb.scheduleChange.findMany({
        where: { companyId, memberId: null, effectiveFrom: new Date("2027-01-04") },
      });
    expect(await saveSettingsAction({ ...form, dailyHours: "7", dailyFrom: "2027-01-04" })).toEqual(
      { ok: true },
    );
    expect((await rows()).map((r) => r.weeklyHoursTenths)).toEqual([350]);
    expect((await loadSettings(db(), "2027-01-01")).dailyTenths).toBe(70);
  });

  it("does not change the working time of already submitted weeks", async () => {
    expect(await saveSettingsAction({ ...form, dailyHours: "7", dailyFrom: "2026-11-30" })).toEqual(
      { ok: false, error: "scheduleLocked" },
    );
  });

  it("validates on the server and admin only", async () => {
    expect(await saveSettingsAction({ ...form, amberPct: "120" })).toEqual({
      ok: false,
      error: "invalidInput",
    });
    as("pedro", "PM");
    expect(await saveSettingsAction(form)).toEqual({ ok: false, error: "forbidden" });
  });
});

describe("logo", () => {
  it("uploads PNG or SVG by content, up to 1 MB, and removes it", async () => {
    expect(await uploadLogoAction(logo("não é imagem", "logo.png"))).toEqual({
      ok: false,
      error: "logoType",
    });
    expect(await uploadLogoAction(logo(new Uint8Array(1024 * 1024 + 1)))).toEqual({
      ok: false,
      error: "logoSize",
    });
    expect(await uploadLogoAction(logo(PNG))).toEqual({ ok: true });
    const view = await loadSettings(db(), TODAY);
    const key = decodeURIComponent(view.logoUrl!.split("k=")[1]);
    expect(key).toMatch(new RegExp(`^companies/${companyId}/logo-.+\\.png$`));
    expect(await fileStorage().get(key)).toMatchObject({ contentType: "image/png" });

    expect(await uploadLogoAction(logo(SVG, "logo.svg"))).toEqual({ ok: true });
    expect((await loadSettings(db(), TODAY)).logoUrl).toMatch(/\.svg$/);

    expect(await removeLogoAction()).toEqual({ ok: true });
    expect((await loadSettings(db(), TODAY)).logoUrl).toBeNull();
    expect(
      await testDb.auditLog.count({ where: { companyId, action: "company.logoChanged" } }),
    ).toBe(3);
  });

  it("turned off in the demo", async () => {
    as("carlos", "ADMIN", true);
    expect(await uploadLogoAction(logo(PNG))).toEqual({ ok: false, error: "demoDisabled" });
  });

  it("in the demo, removing the logo is refused and the logo stays", async () => {
    await testDb.company.update({
      where: { id: companyId },
      data: { logoKey: "companies/x/logo.png" },
    });
    as("carlos", "ADMIN", true);
    expect(await removeLogoAction()).toEqual({ ok: false, error: "demoDisabled" });
    const company = await testDb.company.findUniqueOrThrow({ where: { id: companyId } });
    expect(company.logoKey).toBe("companies/x/logo.png");
  });
});
