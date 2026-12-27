import { describe, expect, it } from "vitest";
import { changes } from "./audit";

describe("changes", () => {
  it("stores only what changed, with the previous value and the new one", () => {
    expect(
      changes({ name: "Ana", access: "USER", vacation: 25 }, { name: "Ana", access: "PM" }),
    ).toEqual({ changed: true, before: { access: "USER" }, after: { access: "PM" } });
    expect(changes({ a: 1 }, { a: 1 })).toEqual({ changed: false, before: {}, after: {} });
  });
});
