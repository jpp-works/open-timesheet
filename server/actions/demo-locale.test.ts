import { beforeEach, describe, expect, it, vi } from "vitest";

// The demo language comes from the client: a value that does not exist is refused before creating
// or switching the copy.

const mocks = vi.hoisted(() => ({
  createDemoCopy: vi.fn(),
  demoUserFor: vi.fn(),
  userUpdate: vi.fn(),
}));

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/server", () => ({ after: vi.fn() }));
vi.mock("@/i18n/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/server/auth/better-auth", () => ({ auth: { api: {} } }));
vi.mock("@/server/auth/context", () => ({ loadCtxForUser: vi.fn() }));
vi.mock("@/server/auth/session", () => ({
  getCtx: async () => null,
  getActionCtx: async () => ({ kind: "member", isDemo: true, companyId: "c1" }),
}));
vi.mock("@/server/data/db", () => ({ prisma: { user: { update: mocks.userUpdate } } }));
vi.mock("@/server/demo/copies", () => ({
  countDemoCopies: async () => 0,
  createDemoCopy: mocks.createDemoCopy,
  DEMO_MAX_COPIES: 200,
  DEMO_ROLES: ["USER", "PM", "ADMIN"],
  demoUserFor: mocks.demoUserFor,
  removeExpiredDemoCopies: vi.fn(),
}));
vi.mock("@/server/demo/rate-limit", () => ({
  clientIp: () => "1.2.3.4",
  demoEntryLimiter: { hit: () => true },
}));

const { startDemoAction, switchDemoRoleAction } = await import("./demo");

beforeEach(() => vi.clearAllMocks());

describe("demo language", () => {
  it("a language that does not exist is refused and does not enter the copy", async () => {
    expect(await startDemoAction("xx" as never)).toEqual({ ok: false, error: "generic" });
    expect(mocks.createDemoCopy).not.toHaveBeenCalled();
    expect(mocks.userUpdate).not.toHaveBeenCalled();
  });

  it("switching role with a language that does not exist is refused", async () => {
    expect(await switchDemoRoleAction("xx" as never, "PM")).toEqual({
      ok: false,
      error: "generic",
    });
    expect(mocks.demoUserFor).not.toHaveBeenCalled();
    expect(mocks.userUpdate).not.toHaveBeenCalled();
  });
});
