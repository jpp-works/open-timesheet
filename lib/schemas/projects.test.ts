import { describe, expect, it } from "vitest";
import { newProjectSchema, nextProjectCode } from "./projects";

describe("nextProjectCode", () => {
  it("the next one of the year, ignoring other years and free-form codes", () => {
    expect(nextProjectCode(["2026-021", "2026-014", "2025-040", "OBRA-7"], 2026)).toBe("2026-022");
    expect(nextProjectCode(["2025-040"], 2026)).toBe("2026-001");
    expect(nextProjectCode([], 2027)).toBe("2027-001");
  });
});

describe("newProjectSchema", () => {
  const valid = {
    code: " 2026-024 ",
    name: "Escola",
    client: "Câmara",
    targetMarginPct: "25",
    pmId: "m1",
    phase: { name: "Estudo prévio", budget: "18000", team: [{ memberId: "m2", rate: "38,5" }] },
  };

  it("accepts the form and trims the code", () => {
    expect(newProjectSchema.parse(valid).code).toBe("2026-024");
  });

  it("returns each field's error keys", () => {
    const result = newProjectSchema.safeParse({
      ...valid,
      code: "",
      pmId: "",
      targetMarginPct: "95",
      phase: { ...valid.phase, budget: "abc" },
    });
    expect(result.success).toBe(false);
    expect(result.error!.issues.map((i) => i.message).sort()).toEqual([
      "budgetInvalid",
      "codeRequired",
      "marginInvalid",
      "pmRequired",
    ]);
  });
});
