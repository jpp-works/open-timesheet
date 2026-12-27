import { describe, expect, it } from "vitest";
import { memberSchema, type MemberInput } from "./members";

const form: MemberInput = {
  name: "Inês Rocha",
  email: "ines.rocha@exemplo.example",
  jobTitle: "Desenhadora",
  access: "USER",
  vacationBaseDays: "22",
  carriedOverDays: "0",
  weeklyHours: "",
  weeklyFrom: "2026-11-09",
  baseRate: "20",
  active: true,
};

const weekly = (value: string) => memberSchema.safeParse({ ...form, weeklyHours: value }).success;

describe("hours per week", () => {
  // 6 Nov 2026 trial: above 24 h it gave "Entre 1 e 60 h", because the cell rule was being used. In
  // multiples of 2.5 h, so that the day (week ÷ 5) gives half hours.
  it("accepts 2.5 to 60 h in multiples of 2.5, and empty (company working time)", () => {
    for (const value of ["", "2,5", "20", "22.5", "25", "30", "37,5", "40", "42,5", "60"]) {
      expect(weekly(value), value).toBe(true);
    }
  });

  it("refuses the rest", () => {
    for (const value of ["0", "0,5", "1", "24", "39.5", "41", "60,5", "62,5", "37,25", "trinta"]) {
      expect(weekly(value), value).toBe(false);
    }
  });
});
