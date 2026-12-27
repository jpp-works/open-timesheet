import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { seedExampleCompany } from "@/prisma/seed/write";
import { loadCtxForUser } from "@/server/auth/context";
import { resetTestDb, testDb } from "@/tests/integration/db";
import {
  createDemoCopy,
  countDemoCopies,
  DEMO_IDLE_MS,
  demoUserFor,
  removeExpiredDemoCopies,
  touchDemoCopy,
} from "./copies";

// Demo copies per visitor (Phase 11 decisions).

// From now on: the session (loadCtxForUser) compares with the real clock.
const NOW = new Date();
const minutes = (n: number) => new Date(NOW.getTime() + n * 60_000);
let exampleId: string;

const emailOf = async (userId: string) =>
  (await testDb.user.findUniqueOrThrow({ where: { id: userId } })).email;
const expiryOf = async (companyId: string) =>
  (await testDb.company.findUniqueOrThrow({ where: { id: companyId } })).demoExpiresAt;

beforeAll(async () => {
  await resetTestDb();
  exampleId = (await seedExampleCompany(testDb)).companyId;
}, 120_000);

afterAll(async () => {
  await testDb.$disconnect();
});

describe("demo copies", () => {
  it("each visitor gets their own copy, with its own emails, and starts as Carlos (admin)", async () => {
    const a = await createDemoCopy(testDb, NOW);
    const b = await createDemoCopy(testDb, NOW);
    expect(a.companyId).not.toBe(b.companyId);

    const company = await testDb.company.findUniqueOrThrow({ where: { id: a.companyId } });
    expect(company.isDemo).toBe(true);
    expect(company.demoExpiresAt).toEqual(new Date(NOW.getTime() + DEMO_IDLE_MS));
    expect(await emailOf(a.adminUserId)).toMatch(/^carlos\.mendes\+[0-9a-f]{6}@exemplo\.example$/);
    expect(await emailOf(a.adminUserId)).not.toBe(await emailOf(b.adminUserId));
    // The same sample data as the seed company.
    const [copyEntries, seedEntries] = await Promise.all([
      testDb.timeEntry.count({ where: { companyId: a.companyId } }),
      testDb.timeEntry.count({ where: { companyId: exampleId } }),
    ]);
    expect(copyEntries).toBe(seedEntries);
    // No passwords: nobody gets into these accounts through the sign-in.
    expect(await testDb.account.count({ where: { userId: a.adminUserId } })).toBe(0);
    expect(await countDemoCopies(testDb, NOW)).toBe(2);
  }, 60_000);

  it("View as: Ana, Pedro and Carlos; another person with the same access if the seed one was deactivated", async () => {
    const { companyId } = await createDemoCopy(testDb, NOW);
    const ana = await demoUserFor(testDb, companyId, "USER");
    const pedro = await demoUserFor(testDb, companyId, "PM");
    expect(await emailOf(ana!)).toMatch(/^ana\.ribeiro\+/);
    expect(await emailOf(pedro!)).toMatch(/^pedro\.matos\+/);
    expect(await emailOf((await demoUserFor(testDb, companyId, "ADMIN"))!)).toMatch(/^carlos\./);

    await testDb.member.update({ where: { userId: pedro! }, data: { status: "INACTIVE" } });
    const otherPm = await demoUserFor(testDb, companyId, "PM");
    expect(otherPm).not.toBeNull();
    expect(otherPm).not.toBe(pedro);

    // Never an account from a real company.
    expect(await demoUserFor(testDb, exampleId, "ADMIN")).toBeNull();
  }, 60_000);

  it("the deadline is renewed with use, at most every 5 minutes, and an expired copy does not come back", async () => {
    const { companyId } = await createDemoCopy(testDb, NOW);
    await touchDemoCopy(testDb, companyId, minutes(3));
    expect(await expiryOf(companyId)).toEqual(minutes(120));
    await touchDemoCopy(testDb, companyId, minutes(10));
    expect(await expiryOf(companyId)).toEqual(minutes(130));
    await touchDemoCopy(testDb, companyId, minutes(200));
    expect(await expiryOf(companyId)).toEqual(minutes(130));
    // It does not touch a real company either.
    await touchDemoCopy(testDb, exampleId, minutes(10));
    expect(await expiryOf(exampleId)).toBeNull();
  }, 60_000);

  it("expired copy: the session stops being valid and the cleanup deletes everything, without touching the rest", async () => {
    const live = await createDemoCopy(testDb, minutes(60));
    const before = await testDb.company.count({ where: { isDemo: true } });
    const expiredUsers = await testDb.member.findMany({
      where: { company: { isDemo: true, demoExpiresAt: { lte: minutes(130) } } },
      select: { userId: true },
    });

    expect(await loadCtxForUser(testDb, live.adminUserId)).not.toBeNull();
    const removed = await removeExpiredDemoCopies(testDb, minutes(130));
    expect(removed).toBe(before - 1);
    expect(await testDb.company.count({ where: { isDemo: true } })).toBe(1);
    expect(
      await testDb.user.count({ where: { id: { in: expiredUsers.map((m) => m.userId) } } }),
    ).toBe(0);
    expect(await testDb.timeEntry.count({ where: { companyId: exampleId } })).toBeGreaterThan(0);

    // The remaining copy expires too: the session stops giving access before it is deleted.
    await testDb.company.update({ where: { id: live.companyId }, data: { demoExpiresAt: NOW } });
    expect(await loadCtxForUser(testDb, live.adminUserId)).toBeNull();
  }, 60_000);
});
