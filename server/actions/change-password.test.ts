import { APIError } from "better-auth/api";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MemberCtx } from "@/server/auth/context";

// Change password: validation, blocking in the demo and Better Auth errors, without a database or a
// real request (the session and Better Auth are mocked).

const mocks = vi.hoisted(() => ({
  getCtx: vi.fn(),
  changePassword: vi.fn(),
  revokeOtherSessions: vi.fn(),
  auditCreate: vi.fn(),
}));

vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({}) }));
vi.mock("@/i18n/navigation", () => ({ redirect: vi.fn(), getPathname: vi.fn() }));
vi.mock("@/server/auth/session", () => ({ getCtx: mocks.getCtx, getActionCtx: mocks.getCtx }));
vi.mock("@/server/auth/better-auth", () => ({
  AUTH_ERRORS: {},
  auth: {
    api: {
      changePassword: mocks.changePassword,
      revokeOtherSessions: mocks.revokeOtherSessions,
    },
  },
}));
vi.mock("@/server/data/db", () => ({ prisma: { auditLog: { create: mocks.auditCreate } } }));

const { changePasswordAction } = await import("./auth");

const member = (isDemo: boolean): MemberCtx =>
  ({
    kind: "member",
    userId: "u1",
    memberId: "m1",
    companyId: "c1",
    isDemo,
  }) as MemberCtx;
const valid = { current: "Antiga2026!", password: "NovaPassword1", confirm: "NovaPassword1" };

beforeEach(() => {
  vi.clearAllMocks();
});

describe("changePasswordAction", () => {
  it("changes it, ends the other sessions and records it in the audit log", async () => {
    mocks.getCtx.mockResolvedValue(member(false));
    expect(await changePasswordAction(valid)).toEqual({ ok: true });
    expect(mocks.changePassword).toHaveBeenCalledWith(
      expect.objectContaining({
        body: { currentPassword: "Antiga2026!", newPassword: "NovaPassword1" },
      }),
    );
    expect(mocks.revokeOtherSessions).toHaveBeenCalledOnce();
    expect(mocks.auditCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({ companyId: "c1", action: "password.changed" }),
    });
  });

  it("in the demo it refuses on the server, without calling Better Auth", async () => {
    mocks.getCtx.mockResolvedValue(member(true));
    expect(await changePasswordAction(valid)).toEqual({ ok: false, error: "demoDisabled" });
    expect(mocks.changePassword).not.toHaveBeenCalled();
  });

  it("validates on the server with the same schema", async () => {
    mocks.getCtx.mockResolvedValue(member(false));
    for (const input of [
      { ...valid, current: "" },
      { ...valid, password: "curta", confirm: "curta" },
      { ...valid, confirm: "outra" },
      null,
    ]) {
      expect(await changePasswordAction(input)).toEqual({ ok: false, error: "invalidInput" });
    }
    expect(mocks.changePassword).not.toHaveBeenCalled();
  });

  it("wrong current password", async () => {
    mocks.getCtx.mockResolvedValue(member(false));
    mocks.changePassword.mockRejectedValue(
      new APIError("BAD_REQUEST", { code: "INVALID_PASSWORD", message: "Invalid password" }),
    );
    expect(await changePasswordAction(valid)).toEqual({
      ok: false,
      error: "currentPasswordWrong",
    });
    expect(mocks.revokeOtherSessions).not.toHaveBeenCalled();
    expect(mocks.auditCreate).not.toHaveBeenCalled();
  });

  it("without a session it does nothing", async () => {
    mocks.getCtx.mockResolvedValue(null);
    expect(await changePasswordAction(valid)).toEqual({ ok: false, error: "generic" });
    expect(mocks.changePassword).not.toHaveBeenCalled();
  });
});
