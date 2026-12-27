import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetTestDb, testDb } from "@/tests/integration/db";

vi.mock("@/server/data/db", async () => {
  const { testDb } = await import("@/tests/integration/db");
  return { prisma: testDb };
});

// Better Auth's limiter stays on (it is only turned off in the end-to-end tests), so that its
// cleanup really runs in the test of our own table.
vi.stubEnv("AUTH_IP_RATE_LIMIT", "");
const { countOf, release, reserve } = await import("./rate-limit");
const { removeStaleRateLimits } = await import("@/server/jobs/rate-limit-cleanup");
const { auth } = await import("./better-auth");

const MIN = 60_000;
const DAY = 24 * 60 * MIN;

describe("limit counter", () => {
  beforeEach(async () => {
    await resetTestDb();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("10 reservations at the same time with a limit of 5: exactly 5 go through", async () => {
    const results = await Promise.all(
      Array.from({ length: 10 }, () => reserve("t:paralelo", 5, 15 * MIN)),
    );
    expect(results.filter(Boolean)).toHaveLength(5);
    expect(await countOf("t:paralelo")).toBe(5);
  });

  it("15 minutes after the last accepted reservation, the counter restarts; before that, it does not", async () => {
    const t0 = Date.UTC(2026, 10, 22, 9, 0);
    const at = (min: number) => reserve("t:janela", 5, 15 * MIN, { now: t0 + min * MIN });
    for (let i = 0; i < 5; i++) expect(await at(i)).toBe(true);
    // The last accepted one was at 4 min: blocked until 19 min.
    expect(await at(18)).toBe(false);
    expect(await at(19)).toBe(true);
    expect(await countOf("t:janela")).toBe(1);
  });

  it("a refused reservation does not count or postpone the end of the block", async () => {
    const t0 = Date.UTC(2026, 10, 22, 9, 0);
    const at = (min: number) => reserve("t:recusa", 3, 10 * MIN, { now: t0 + min * MIN });
    for (let i = 0; i < 3; i++) await at(0);
    for (let i = 1; i <= 9; i++) expect(await at(i)).toBe(false);
    expect(await countOf("t:recusa")).toBe(3);
    expect(await at(10)).toBe(true);
  });

  it("counting from the first request, the counter restarts once the window since that request has passed", async () => {
    const t0 = Date.UTC(2026, 10, 22, 9, 0);
    const at = (min: number) => reserve("t:dia", 3, DAY, { now: t0 + min * MIN, from: "first" });
    expect(await at(0)).toBe(true);
    expect(await at(300)).toBe(true);
    expect(await at(1430)).toBe(true);
    // 3 on the same day: the 4th waits until 24 h after the first, not the last.
    expect(await at(1439)).toBe(false);
    expect(await at(1440)).toBe(true);
  });

  it("returning a reservation never leaves the counter below 0 or creates rows", async () => {
    await release("t:nada");
    // Changed on 22 Nov 2026: the table is now AppRateLimit (it read the old RateLimit).
    expect(await testDb.appRateLimit.count({ where: { key: "t:nada" } })).toBe(0);

    await reserve("t:devolver", 5, MIN);
    await release("t:devolver");
    await release("t:devolver");
    expect(await countOf("t:devolver")).toBe(0);
  });

  it("the app's counters survive Better Auth's cleanup", async () => {
    // Better Auth deletes from its table whatever has not changed for 15 min each time the window
    // of one of its keys restarts (60 s on the recovery link). A "per day" ceiling has to survive.
    // Changed on 22 Nov 2026: it used get-session, which no longer has a limit.
    vi.useFakeTimers({ toFake: ["Date"] });
    const t0 = Date.UTC(2026, 10, 22, 9, 0);
    vi.setSystemTime(t0);
    await reserve("t:dia", 10, DAY, { now: t0 - 20 * MIN, from: "first" });
    // Witness: an old Better Auth row, which its cleanup has to delete.
    await testDb.rateLimit.create({
      data: { id: "testemunha", key: "testemunha", count: 1, lastRequest: BigInt(t0 - 20 * MIN) },
    });
    const resetLink = () =>
      auth.handler(
        new Request(
          new URL(
            "/api/auth/reset-password/token-de-teste?callbackURL=/x",
            process.env.BETTER_AUTH_URL,
          ),
        ),
      );
    await resetLink();
    vi.setSystemTime(t0 + 61_000);
    await resetLink();

    expect(await testDb.rateLimit.findUnique({ where: { key: "testemunha" } })).toBeNull();
    expect(await countOf("t:dia")).toBe(1);
  });

  it("the daily cleanup deletes only the counters with no requests for over 2 days", async () => {
    const now = Date.UTC(2026, 10, 22, 3, 0);
    await reserve("t:velho", 5, DAY, { now: now - 2 * DAY - MIN });
    await reserve("t:recente", 5, DAY, { now: now - 2 * DAY + MIN });
    const old = BigInt(now - 3 * DAY);
    await testDb.rateLimit.create({ data: { id: "ba", key: "ba", count: 1, lastRequest: old } });

    expect(await removeStaleRateLimits(testDb, now)).toBe(1);
    expect(await countOf("t:velho")).toBe(0);
    expect(await countOf("t:recente")).toBe(1);
    // Better Auth's table is its own: the daily cleanup does not touch it.
    expect(await testDb.rateLimit.count({ where: { key: "ba" } })).toBe(1);
  });
});
