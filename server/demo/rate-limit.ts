// Request limits per demo visitor (Phase 11 decisions), per IP and in memory: the app runs in a
// single instance. If there are ever more, they move to the database.

export type RateLimiter = {
  /**
   * Counts a request; false if already over the limit in the window (and then it does not count).
   */
  hit(key: string, now?: number): boolean;
};

export function createRateLimiter({
  limit,
  windowMs,
}: {
  limit: number;
  windowMs: number;
}): RateLimiter {
  const hits = new Map<string, number[]>();
  return {
    hit(key, now = Date.now()) {
      const since = now - windowMs;
      const recent = (hits.get(key) ?? []).filter((t) => t > since);
      const allowed = recent.length < limit;
      if (allowed) recent.push(now);
      hits.set(key, recent);
      // Without growing forever: every now and then, whoever has no more requests in the window is
      // dropped.
      if (hits.size > 10_000) {
        for (const [k, list] of hits) if (!list.some((t) => t > since)) hits.delete(k);
      }
      return allowed;
    },
  };
}

/**
 * The requester's IP, as Railway's proxy saw it: X-Real-IP, or the last one in X-Forwarded-For (the
 * one the proxy appends). The first can be written by the requester, and changing it on every
 * request escaped the limits.
 */
export function clientIp(headers: Headers): string {
  const real = headers.get("x-real-ip")?.trim();
  const forwarded = headers.get("x-forwarded-for")?.split(",").at(-1)?.trim();
  return real || forwarded || "unknown";
}

/** Turned off only in the end-to-end tests, on localhost (like Better Auth's limits). */
const off =
  process.env.AUTH_IP_RATE_LIMIT === "off" &&
  (process.env.BETTER_AUTH_URL ?? "").startsWith("http://localhost");
const unlimited: RateLimiter = { hit: () => true };

/** 10 entries to /demo (new copies) per hour. */
export const demoEntryLimiter = off
  ? unlimited
  : createRateLimiter({ limit: 10, windowMs: 60 * 60 * 1000 });
/** 60 actions per minute in the demo. */
export const demoActionLimiter = off
  ? unlimited
  : createRateLimiter({ limit: 60, windowMs: 60 * 1000 });
