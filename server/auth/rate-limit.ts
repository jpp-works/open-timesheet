import "server-only";
import { randomUUID } from "node:crypto";
import { prisma } from "@/server/data/db";

// Limit counters, in the AppRateLimit table: they apply across app instances and survive restarts.
// They cannot be in RateLimit, which belongs to Better Auth: it deletes from there anything that
// has not changed for 15 min, and some of these count up to 24 h. The daily job deletes the old
// ones (server/jobs/rate-limit-cleanup.ts).
//
// By default the window counts from the last accepted request: the block always lasts the whole
// window after it, with no bursts when the window changes. The "per day" ceilings count from the
// first request in the window (`from: "first"`): counting from the last, someone who signs in every
// day would never see the counter go back to zero.

/**
 * Counts a request and says whether it passes, in a single SQL statement: parallel requests do not
 * all pass the check before any of them counts. A refused request neither counts nor postpones the
 * end of the block.
 */
export async function reserve(
  key: string,
  max: number,
  windowMs: number,
  { now = Date.now(), from = "last" }: { now?: number; from?: "last" | "first" } = {},
): Promise<boolean> {
  const at = BigInt(now);
  const window = BigInt(windowMs);
  const fromFirst = from === "first";
  const rows = await prisma.$queryRaw<{ count: number }[]>`
    INSERT INTO "AppRateLimit" ("id", "key", "count", "lastRequest")
    VALUES (${randomUUID()}, ${key}, 1, ${at})
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE
        WHEN ${at} - "AppRateLimit"."lastRequest" >= ${window} THEN 1
        ELSE "AppRateLimit"."count" + 1
      END,
      "lastRequest" = CASE
        WHEN ${fromFirst} AND ${at} - "AppRateLimit"."lastRequest" < ${window}
          THEN "AppRateLimit"."lastRequest"
        ELSE ${at}
      END
    WHERE "AppRateLimit"."count" < ${max}
       OR ${at} - "AppRateLimit"."lastRequest" >= ${window}
    RETURNING "count"`;
  return rows.length === 1;
}

/** Gives back a reservation (the request ended up not counting): never below 0, never creates. */
export async function release(key: string): Promise<void> {
  await prisma.$executeRaw`
    UPDATE "AppRateLimit" SET "count" = "count" - 1 WHERE "key" = ${key} AND "count" > 0`;
}

/** Deletes the counters (e.g. correct sign-in, recovered password). */
export async function clear(...keys: string[]): Promise<void> {
  await prisma.appRateLimit.deleteMany({ where: { key: { in: keys } } });
}

/** How many requests count right now (for the tests). */
export async function countOf(key: string): Promise<number> {
  return (await prisma.appRateLimit.findUnique({ where: { key } }))?.count ?? 0;
}
