import type { PrismaClient } from "@/generated/prisma/client";

// Daily cleanup of the app's limit counters (AppRateLimit table; RateLimit is Better Auth's, which
// cleans it by itself). The longest window is 24 h: a counter with no requests for over 2 days no
// longer counts for anything, and deleting it is the same as it never having existed.

export const STALE_AFTER_MS = 2 * 24 * 60 * 60 * 1000;

/** Deletes the counters with no requests for over 2 days; returns how many it deleted. */
export async function removeStaleRateLimits(db: PrismaClient, now: number): Promise<number> {
  const { count } = await db.appRateLimit.deleteMany({
    where: { lastRequest: { lt: BigInt(now - STALE_AFTER_MS) } },
  });
  return count;
}
