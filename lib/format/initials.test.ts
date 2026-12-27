import { describe, expect, it } from "vitest";
import { initials } from "./initials";

describe("initials", () => {
  it("first letter of the first and last names, as in the prototypes", () => {
    expect(initials("Ana Ribeiro")).toBe("AR");
    expect(initials("Carlos Mendes")).toBe("CM");
    expect(initials("João Pinto")).toBe("JP");
    expect(initials("Maria da Conceição Silva")).toBe("MS");
  });

  it("a single name, extra spaces and empty names", () => {
    expect(initials("Developer")).toBe("D");
    expect(initials("  inês   lopes ")).toBe("IL");
    expect(initials("")).toBe("?");
  });
});
