import { describe, expect, it, vi } from "vitest";

// The developer with the temporary password still unchanged: the session exists, but the actions
// refuse as if there were none.

const developer = { kind: "developer", userId: "d1", mustChangePassword: true };
const touched = vi.hoisted(() =>
  vi.fn(() => {
    throw new Error("should not touch the database");
  }),
);

vi.mock("@/server/auth/session", () => ({
  getCtx: async () => developer,
  getActionCtx: async () => null,
  getActiveCtx: async () => null,
}));
vi.mock("@/server/auth/better-auth", () => ({ auth: {}, AUTH_ERRORS: {} }));
vi.mock("@/i18n/navigation", () => ({ getPathname: vi.fn(), redirect: vi.fn() }));
vi.mock("@/server/data/db", () => ({
  prisma: new Proxy({}, { get: () => new Proxy({}, { get: () => touched }) }),
}));
vi.mock("@/server/email/send", () => ({ sendEmail: touched }));

const { createCompanyAction } = await import("./companies");

describe("developer with the temporary password", () => {
  it("a developer who has not changed the temporary password cannot create companies", async () => {
    const result = await createCompanyAction({
      companyName: "Nova, Lda.",
      adminName: "Ana Nova",
      adminEmail: "ana@nova.example",
    });
    expect(result).toEqual({ ok: false, error: "forbidden" });
    expect(touched).not.toHaveBeenCalled();
  });
});
