import { beforeEach, describe, expect, it, vi } from "vitest";

// Excel export and logo while the temporary password is still unchanged: the proxy does not protect
// /api, so the routes refuse.

const admin = { kind: "member", userId: "u1", companyId: "c1", access: "ADMIN", isDemo: false };
const pending = { ...admin, mustChangePassword: true };

vi.mock("@/server/auth/session", () => ({
  // The session exists, but the temporary password has not been changed yet.
  getCtx: async () => pending,
  getActiveCtx: async () => null,
  getActionCtx: async () => null,
}));
vi.mock("@/server/auth/context", () => ({ ctxCan: () => true }));
// Only records calls: some modules already ask for the database client when they load.
const readData = vi.hoisted(() => vi.fn());
vi.mock("@/server/data/dashboard", () => ({
  dashboardPms: readData,
  loadApprovedHours: readData,
  loadOverview: readData,
  loadProjectDashboard: readData,
}));
vi.mock("@/server/data/db", () => ({ forCompany: readData }));
vi.mock("@/server/storage", () => ({ fileStorage: readData }));

const exportRoute = await import("./route");
const logoRoute = await import("../logo/route");

beforeEach(() => readData.mockClear());

describe("routes while the temporary password has not been changed", () => {
  it("with the temporary password not changed yet, the Excel export is refused", async () => {
    const response = await exportRoute.GET(new Request("http://localhost/api/export"));
    expect(response.status).toBe(401);
    expect(readData).not.toHaveBeenCalled();
  });

  it("with the temporary password not changed yet, the logo is not served", async () => {
    const response = await logoRoute.GET(new Request("http://localhost/api/logo?k=x"));
    expect(response.status).toBe(401);
    expect(readData).not.toHaveBeenCalled();
  });
});
