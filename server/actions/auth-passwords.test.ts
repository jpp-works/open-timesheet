import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MemberCtx } from "@/server/auth/context";

// First access, recovery and change of password, without a database or a real request.

const mocks = vi.hoisted(() => ({
  getCtx: vi.fn(),
  hash: vi.fn(async () => "hash"),
  updatePassword: vi.fn(),
  revokeOtherSessions: vi.fn(),
  resetPassword: vi.fn(),
  changePassword: vi.fn(),
  userUpdate: vi.fn(),
  order: [] as string[],
}));

vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({}) }));
vi.mock("@/i18n/navigation", () => ({ redirect: vi.fn(), getPathname: vi.fn() }));
vi.mock("@/server/auth/session", () => ({ getCtx: mocks.getCtx, getActionCtx: mocks.getCtx }));
vi.mock("@/server/auth/better-auth", () => ({
  AUTH_ERRORS: {},
  auth: {
    $context: Promise.resolve({
      password: { hash: mocks.hash },
      internalAdapter: { updatePassword: mocks.updatePassword },
    }),
    api: {
      revokeOtherSessions: mocks.revokeOtherSessions,
      resetPassword: mocks.resetPassword,
      changePassword: mocks.changePassword,
    },
  },
}));
vi.mock("@/server/data/db", () => {
  const tx = {
    user: { update: mocks.userUpdate },
    member: { updateMany: vi.fn() },
    company: { updateMany: vi.fn(async () => ({ count: 0 })) },
    auditLog: { create: vi.fn() },
  };
  return {
    prisma: {
      $transaction: async (run: (t: typeof tx) => Promise<unknown>) => {
        await run(tx);
        mocks.order.push("transaction");
      },
      auditLog: { create: vi.fn() },
    },
  };
});

const { changePasswordAction, resetPasswordAction, setFirstPasswordAction } =
  await import("./auth");

const pending = {
  kind: "member",
  userId: "u1",
  memberId: "m1",
  companyId: "c1",
  isDemo: false,
  mustChangePassword: true,
} as MemberCtx;
const tooLong = "a".repeat(129);

beforeEach(() => {
  vi.clearAllMocks();
  mocks.order.length = 0;
  mocks.getCtx.mockResolvedValue(pending);
  mocks.revokeOtherSessions.mockImplementation(async () => {
    mocks.order.push("revoke");
  });
});

describe("passwords longer than 128 characters", () => {
  it("a password longer than 128 characters is refused with its own message on first access", async () => {
    expect(await setFirstPasswordAction("pt", { password: tooLong, confirm: tooLong })).toEqual({
      ok: false,
      error: "passwordTooLong",
    });
    expect(mocks.updatePassword).not.toHaveBeenCalled();
  });

  it("a password longer than 128 characters is refused with its own message on recovery", async () => {
    expect(
      await resetPasswordAction("token", "pt", { password: tooLong, confirm: tooLong }),
    ).toEqual({
      ok: false,
      error: "passwordTooLong",
    });
    expect(mocks.resetPassword).not.toHaveBeenCalled();
  });

  it("a password longer than 128 characters is refused with its own message when changing it", async () => {
    mocks.getCtx.mockResolvedValue({ ...pending, mustChangePassword: false });
    expect(
      await changePasswordAction({ current: "Antiga2026!", password: tooLong, confirm: tooLong }),
    ).toEqual({ ok: false, error: "passwordTooLong" });
    expect(mocks.changePassword).not.toHaveBeenCalled();
  });

  it("128 characters are still fine", async () => {
    const max = "a".repeat(128);
    await setFirstPasswordAction("pt", { password: max, confirm: max });
    expect(mocks.updatePassword).toHaveBeenCalledOnce();
  });
});

describe("first access", () => {
  it("on first access, the other sessions end after the new password is saved", async () => {
    await setFirstPasswordAction("pt", { password: "NovaPassword1", confirm: "NovaPassword1" });
    expect(mocks.order).toEqual(["transaction", "revoke"]);
  });

  it("a language that does not exist is not saved", async () => {
    await setFirstPasswordAction("xx" as never, {
      password: "NovaPassword1",
      confirm: "NovaPassword1",
    });
    expect(mocks.userUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ locale: "pt" }) }),
    );
  });
});
