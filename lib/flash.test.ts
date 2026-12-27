import { describe, expect, it } from "vitest";
import { firstName, parseFlash } from "./flash";

describe("parseFlash", () => {
  it("accepts the known notices", () => {
    expect(parseFlash('{"kind":"signedIn","name":"Ana"}')).toEqual({
      kind: "signedIn",
      name: "Ana",
    });
    expect(parseFlash('{"kind":"signedOut"}')).toEqual({ kind: "signedOut" });
    expect(parseFlash('{"kind":"localeChanged","extra":1}')).toEqual({ kind: "localeChanged" });
  });

  it("ignores broken or unknown values", () => {
    expect(parseFlash(undefined)).toBeNull();
    expect(parseFlash("{")).toBeNull();
    expect(parseFlash('{"kind":"signedIn"}')).toBeNull();
    expect(parseFlash('{"kind":"<script>"}')).toBeNull();
  });
});

describe("firstName", () => {
  it("keeps the first name", () => {
    expect(firstName("Ana Ribeiro")).toBe("Ana");
    expect(firstName("  João  Teixeira ")).toBe("João");
  });
});
