import { describe, expect, it } from "vitest";
import { appNow, appToday } from "./today";

const now = new Date("2026-10-30T10:00:00Z");

describe("appToday", () => {
  it("uses APP_TODAY on localhost", () => {
    const env = { APP_TODAY: "2026-12-03", BETTER_AUTH_URL: "http://localhost:3000" };
    expect(appToday(now, env)).toBe("2026-12-03");
  });

  it("ignores APP_TODAY outside localhost or with an invalid date", () => {
    expect(appToday(now, { APP_TODAY: "2026-12-03", BETTER_AUTH_URL: "https://app.example" })).toBe(
      "2026-10-30",
    );
    expect(appToday(now, { APP_TODAY: "amanhã", BETTER_AUTH_URL: "http://localhost:3000" })).toBe(
      "2026-10-30",
    );
    expect(appToday(now, {})).toBe("2026-10-30");
  });
});

describe("appNow", () => {
  it("the fixed day at the current time", () => {
    const env = { APP_TODAY: "2026-12-03", BETTER_AUTH_URL: "http://localhost:3000" };
    expect(appNow(now, env).toISOString()).toBe("2026-12-03T10:00:00.000Z");
    expect(appNow(now, {}).toISOString()).toBe("2026-10-30T10:00:00.000Z");
  });
});
