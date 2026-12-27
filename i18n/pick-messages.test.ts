import { describe, expect, it } from "vitest";
import pt from "@/messages/pt.json";
import { pickMessages } from "./pick-messages";

describe("pickMessages", () => {
  it("picks whole namespaces and paths", () => {
    const picked = pickMessages(pt, ["Toasts", "Auth.errors", "Auth.newPassword"]);
    expect(Object.keys(picked).sort()).toEqual(["Auth", "Toasts"]);
    expect(Object.keys(picked.Auth as object).sort()).toEqual(["errors", "newPassword"]);
    expect(picked.Toasts).toBe(pt.Toasts);
  });

  it("fails early if the path does not exist", () => {
    expect(() => pickMessages(pt, ["Auth.naoExiste"])).toThrow(/Auth.naoExiste/);
  });
});
