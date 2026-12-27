import { describe, expect, it } from "vitest";
import { settingsSchema } from "./settings";

const valid = {
  companyName: "Engenharia Exemplo, Lda.",
  dailyHours: "8",
  dailyFrom: "2026-12-07",
  overtimeAllowed: true,
  maxDailyHours: "10",
  weekendEntryAllowed: false,
  weekendCountsAsOvertime: false,
  amberPct: "75",
  redPct: "100",
};
const errorsOf = (input: object) => {
  const result = settingsSchema.safeParse({ ...valid, ...input });
  return result.success ? [] : result.error.issues.map((i) => i.message).sort();
};

describe("settingsSchema", () => {
  it("accepts the prototype's settings", () => {
    expect(errorsOf({})).toEqual([]);
    expect(errorsOf({ dailyHours: "7,5", maxDailyHours: "7,5" })).toEqual([]);
  });

  it("hours in multiples of 0.5 between 1 and 12, starting on a Monday", () => {
    expect(errorsOf({ dailyHours: "7,3" })).toEqual(["dailyHoursInvalid"]);
    expect(errorsOf({ dailyHours: "13", maxDailyHours: "14" })).toEqual(["dailyHoursInvalid"]);
    expect(errorsOf({ dailyFrom: "2026-12-08" })).toEqual(["dailyFromInvalid"]);
  });

  it("day maximum ≥ hours per day, only with overtime", () => {
    expect(errorsOf({ maxDailyHours: "7" })).toEqual(["maxBelowDaily"]);
    expect(errorsOf({ maxDailyHours: "25" })).toEqual(["maxBelowDaily"]);
    expect(errorsOf({ overtimeAllowed: false, maxDailyHours: "" })).toEqual([]);
  });

  it("warning below exceeded, up to 200 %", () => {
    expect(errorsOf({ amberPct: "100", redPct: "100" })).toEqual(["thresholdsInvalid"]);
    expect(errorsOf({ redPct: "250" })).toEqual(["thresholdsInvalid"]);
    expect(errorsOf({ amberPct: "" })).toEqual(["thresholdsInvalid"]);
  });
});
