import { beforeEach, describe, expect, it, vi } from "vitest";

// The real Better Auth needs the database; here it only matters whether the request reaches it.
const betterAuth = vi.hoisted(() => vi.fn(async () => new Response("better-auth")));
vi.mock("@/server/auth/better-auth", () => ({ auth: {} }));
vi.mock("better-auth/next-js", () => ({
  toNextJsHandler: () => ({ GET: betterAuth, POST: betterAuth }),
}));

const { GET, POST } = await import("./route");

const request = (method: string, path: string) =>
  new Request(`http://localhost:3000/api/auth${path}`, { method });

describe("/api/auth", () => {
  beforeEach(() => betterAuth.mockClear());

  it("a closed address answers 404 without reaching Better Auth", async () => {
    const closed = [
      await GET(request("GET", "/ok")),
      await GET(request("GET", "/list-sessions")),
      await POST(request("POST", "/two-factor/disable")),
      await POST(request("POST", "/update-user")),
    ];
    expect(closed.map((r) => r.status)).toEqual([404, 404, 404, 404]);
    expect(betterAuth).not.toHaveBeenCalled();
  });

  it("the session request and the recovery link go through to Better Auth", async () => {
    expect(await (await GET(request("GET", "/get-session"))).text()).toBe("better-auth");
    expect(
      await (await GET(request("GET", "/reset-password/abc123?callbackURL=%2Fpt"))).text(),
    ).toBe("better-auth");
    expect(betterAuth).toHaveBeenCalledTimes(2);
  });
});
