import { describe, expect, it } from "vitest";
import { isPublicAuthEndpoint } from "./public-endpoints";

const url = (path: string) => `https://elevensteps.works/api/auth${path}`;
const open = (method: string, path: string) => isPublicAuthEndpoint(method, url(path));

describe("Better Auth addresses open under /api/auth", () => {
  it("only the session request and the password recovery link stay open", () => {
    expect(open("GET", "/get-session")).toBe(true);
    expect(open("GET", "/reset-password/Ab3dEf6hIj9kLm2nOp5qRs8t?callbackURL=%2Fpt")).toBe(true);
  });

  it("turning the verification code off or on stays closed", () => {
    expect(open("POST", "/two-factor/disable")).toBe(false);
    expect(open("POST", "/two-factor/enable")).toBe(false);
  });

  it("the other Better Auth addresses stay closed", () => {
    for (const path of ["/update-user", "/change-password", "/revoke-sessions", "/sign-in/email"]) {
      expect(open("POST", path)).toBe(false);
    }
    for (const path of ["/sign-out", "/two-factor/send-otp", "/request-password-reset"]) {
      expect(open("POST", path)).toBe(false);
    }
    for (const path of ["/list-sessions", "/account-info", "/ok", "/error"]) {
      expect(open("GET", path)).toBe(false);
    }
  });

  it("the wrong method stays closed", () => {
    expect(open("POST", "/get-session")).toBe(false);
    expect(open("POST", "/reset-password/abc")).toBe(false);
    expect(open("HEAD", "/get-session")).toBe(false);
  });

  it("similar paths stay closed", () => {
    for (const path of [
      "/get-session/",
      "/GET-SESSION",
      "/reset-password/",
      "/reset-password/a/b",
      "/reset-password/a.b",
      "/reset-password/%2E%2E/list-sessions",
      "/reset-password/../list-sessions",
    ]) {
      expect(open("GET", path)).toBe(false);
    }
    expect(isPublicAuthEndpoint("GET", "https://elevensteps.works/api/authx/get-session")).toBe(
      false,
    );
    expect(isPublicAuthEndpoint("GET", "https://elevensteps.works/get-session")).toBe(false);
  });
});
