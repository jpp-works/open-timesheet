import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetTestDb, testDb } from "@/tests/integration/db";

// The per-IP limits turned off, as in the end-to-end tests (every request comes from the same IP):
// only with AUTH_IP_RATE_LIMIT=off and the app on localhost. Separate file because the decision is
// made when the Better Auth module loads.

vi.mock("@/server/data/db", async () => {
  const { testDb } = await import("@/tests/integration/db");
  return { prisma: testDb };
});
vi.mock("@/server/email/send", () => ({ sendEmail: async () => {} }));

vi.stubEnv("AUTH_IP_RATE_LIMIT", "off");
vi.stubEnv("BETTER_AUTH_URL", "http://localhost:3000");
const { auth } = await import("./better-auth");
const { authErrorKey } = await import("./errors");

describe("limits per IP turned off", () => {
  beforeEach(async () => {
    await resetTestDb();
  });

  it("with the limits per IP turned off, nothing is counted per IP", async () => {
    const headers = new Headers({ "x-real-ip": "198.51.100.1" });
    for (let i = 0; i < 25; i++) {
      const result = await auth.api
        .signInEmail({
          body: { email: `ninguem-${i}@example.invalid`, password: "Errada2026!" },
          headers,
        })
        .then(() => "ok", authErrorKey);
      expect(result).toBe("invalidCredentials");
    }
    for (let i = 0; i < 12; i++) {
      await auth.api.requestPasswordReset({
        body: { email: `ninguem-${i % 3}@example.invalid`, redirectTo: "/pt/repor-password" },
        headers,
      });
    }
    const byIp = await testDb.appRateLimit.count({
      where: { OR: [{ key: { startsWith: "login-ip:" } }, { key: { startsWith: "reset-ip:" } }] },
    });
    expect(byIp).toBe(0);
  });
});
