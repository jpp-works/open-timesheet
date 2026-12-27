import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MemberCtx } from "./context";

// Temporary password still unchanged: the pages send the person to "set password"; the actions have
// to refuse on the server.

const mocks = vi.hoisted(() => ({ getSession: vi.fn(), loadCtxForUser: vi.fn() }));

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/server", () => ({ after: vi.fn() }));
vi.mock("@/server/data/db", () => ({ prisma: {} }));
vi.mock("@/server/demo/copies", () => ({ touchDemoCopy: vi.fn() }));
vi.mock("./better-auth", () => ({ auth: { api: { getSession: mocks.getSession } } }));
vi.mock("./context", () => ({ loadCtxForUser: mocks.loadCtxForUser }));

const { getActionCtx, getActiveCtx } = await import("./session");

const member = (mustChangePassword: boolean) =>
  ({ kind: "member", userId: "u1", isDemo: false, mustChangePassword }) as MemberCtx;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getSession.mockResolvedValue({ user: { id: "u1" } });
});

describe("action context", () => {
  it("while the temporary password has not been changed, actions respond as if there were no session", async () => {
    mocks.loadCtxForUser.mockResolvedValue(member(true));
    expect(await getActionCtx()).toBeNull();
    expect(await getActiveCtx()).toBeNull();
  });

  it("after changing the password, actions work", async () => {
    mocks.loadCtxForUser.mockResolvedValue(member(false));
    expect(await getActionCtx()).toMatchObject({ userId: "u1" });
    expect(await getActiveCtx()).toMatchObject({ userId: "u1" });
  });
});
