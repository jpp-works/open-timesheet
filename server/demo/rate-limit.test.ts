import { describe, expect, it } from "vitest";
import { clientIp, createRateLimiter } from "./rate-limit";

describe("demo limits", () => {
  it("lets requests through up to the limit in the window and lets them through again when the window moves", () => {
    const limiter = createRateLimiter({ limit: 3, windowMs: 60_000 });
    expect([0, 1, 2, 3].map((t) => limiter.hit("1.2.3.4", t * 1000))).toEqual([
      true,
      true,
      true,
      false,
    ]);
    // Another IP has its own count.
    expect(limiter.hit("5.6.7.8", 3000)).toBe(true);
    // The refused request does not count: one minute after the first, there is room again.
    expect(limiter.hit("1.2.3.4", 60_001)).toBe(true);
    expect(limiter.hit("1.2.3.4", 60_002)).toBe(false);
  });

  it("the IP is the one the proxy saw, not the one written by the requester", () => {
    // The visitor can send their own X-Forwarded-For; the proxy appends at the end.
    expect(clientIp(new Headers({ "x-forwarded-for": "1.1.1.1, 203.0.113.7" }))).toBe(
      "203.0.113.7",
    );
    expect(
      clientIp(new Headers({ "x-real-ip": "198.51.100.2", "x-forwarded-for": "1.1.1.1" })),
    ).toBe("198.51.100.2");
    expect(clientIp(new Headers())).toBe("unknown");
  });
});
