import { describe, expect, it } from "vitest";
import {
  addDays,
  calendarDays,
  diffDays,
  easterSunday,
  eachDay,
  isIsoDate,
  isoWeek,
  isoWeekStart,
  isoWeekday,
  isWorkday,
  mondayOf,
  nationalHolidays,
  previousCompleteWeeks,
  todayInLisbon,
  weekDays,
  workdaysBetween,
  type CompanyCalendar,
  parseWeekParam,
  weekParam,
} from ".";

// The sample company's calendar.
const exampleCalendar: CompanyCalendar = {
  municipal: [{ month: 6, day: 24, name: "São João" }],
  companyDays: [
    { date: "2026-01-02", name: "Ponte de Ano Novo" },
    { date: "2026-02-17", name: "Carnaval" },
  ],
};

describe("days", () => {
  it("validates real YYYY-MM-DD dates", () => {
    expect(isIsoDate("2026-12-03")).toBe(true);
    expect(isIsoDate("2026-02-29")).toBe(false);
    expect(isIsoDate("2028-02-29")).toBe(true);
    expect(isIsoDate("3/12/2026")).toBe(false);
  });

  it("adds days across months, years and the clock change", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-28", 2)).toBe("2026-03-30");
    expect(addDays("2026-10-24", 2)).toBe("2026-10-26");
    expect(diffDays("2026-11-30", "2026-12-06")).toBe(6);
  });

  it("ISO weekday (1 = Monday, 7 = Sunday)", () => {
    expect(isoWeekday("2026-12-03")).toBe(4);
    expect(isoWeekday("2026-12-06")).toBe(7);
  });

  it("today is the day in Lisbon, not the server's", () => {
    // 23:30 UTC on 31 Oct = 23:30 in Lisbon (winter); 23:30 UTC on 31 Jul = 00:30 on 1 Aug.
    expect(todayInLisbon(new Date("2026-10-31T23:30:00Z"))).toBe("2026-10-31");
    expect(todayInLisbon(new Date("2026-07-31T23:30:00Z"))).toBe("2026-08-01");
  });
});

describe("Easter", () => {
  it.each([
    [2000, "2000-04-23"],
    [2024, "2024-03-31"],
    [2025, "2025-04-20"],
    [2026, "2026-04-05"],
    [2027, "2027-03-28"],
    [2038, "2038-04-25"],
  ])("%i: %s", (year, expected) => {
    expect(easterSunday(year)).toBe(expected);
  });
});

describe("public holidays", () => {
  it("2026: the 13 national public holidays, with the movable ones based on Easter", () => {
    expect(nationalHolidays(2026).map((h) => [h.date, h.key])).toEqual([
      ["2026-01-01", "newYear"],
      ["2026-04-03", "goodFriday"],
      ["2026-04-05", "easter"],
      ["2026-04-25", "freedom"],
      ["2026-05-01", "labour"],
      ["2026-06-04", "corpusChristi"],
      ["2026-06-10", "portugal"],
      ["2026-08-15", "assumption"],
      ["2026-10-05", "republic"],
      ["2026-11-01", "allSaints"],
      ["2026-12-01", "independence"],
      ["2026-12-08", "immaculateConception"],
      ["2026-12-25", "christmas"],
    ]);
  });

  it("2013 to 2015: the four suspended public holidays do not appear", () => {
    const keys = nationalHolidays(2014).map((h) => h.key);
    expect(keys).toHaveLength(9);
    expect(keys).not.toContain("corpusChristi");
    expect(keys).not.toContain("independence");
    expect(nationalHolidays(2016)).toHaveLength(13);
  });

  it("2026 for the sample company: the same as the calendar in Main.dc.html", () => {
    const days = calendarDays(2026, exampleCalendar);
    expect(days.map((d) => d.date)).toEqual([
      "2026-01-01",
      "2026-01-02",
      "2026-02-17",
      "2026-04-03",
      "2026-04-05",
      "2026-04-25",
      "2026-05-01",
      "2026-06-04",
      "2026-06-10",
      "2026-06-24",
      "2026-08-15",
      "2026-10-05",
      "2026-11-01",
      "2026-12-01",
      "2026-12-08",
      "2026-12-25",
    ]);
    expect(days.find((d) => d.date === "2026-06-24")).toMatchObject({
      type: "municipal",
      name: "São João",
    });
  });

  it("municipal ones repeat; company days apply only in their year", () => {
    const days2027 = calendarDays(2027, exampleCalendar);
    expect(days2027.some((d) => d.date === "2027-06-24" && d.type === "municipal")).toBe(true);
    expect(days2027.some((d) => d.type === "company")).toBe(false);
  });
});

describe("ISO weeks", () => {
  it("3 Dec 2026 is in week 49, from 30 Nov to 6 Dec", () => {
    expect(isoWeek("2026-12-03")).toEqual({ year: 2026, week: 49 });
    expect(mondayOf("2026-12-03")).toBe("2026-11-30");
    expect(isoWeekStart(2026, 49)).toBe("2026-11-30");
    expect(weekDays("2026-11-30").at(-1)).toBe("2026-12-06");
  });

  it("weeks around the turn of the year", () => {
    expect(isoWeek("2026-01-01")).toEqual({ year: 2026, week: 1 });
    expect(isoWeek("2027-01-01")).toEqual({ year: 2026, week: 53 });
    expect(isoWeek("2021-01-03")).toEqual({ year: 2020, week: 53 });
    expect(isoWeek("2024-12-30")).toEqual({ year: 2025, week: 1 });
  });

  it("weeks 36 and 48 of the prototypes", () => {
    expect(isoWeekStart(2026, 36)).toBe("2026-08-31");
    expect(isoWeekStart(2026, 48)).toBe("2026-11-23");
  });

  it("the 4 full weeks before 3 Dec 2026 are W45 to W48", () => {
    expect(previousCompleteWeeks("2026-12-03", 4)).toEqual({
      from: "2026-11-02",
      to: "2026-11-29",
    });
  });
});

describe("working days", () => {
  const blocked = new Set(calendarDays(2026, exampleCalendar).map((d) => d.date));

  it("weekends, public holidays and company days are not working days", () => {
    expect(isWorkday("2026-12-03", blocked)).toBe(true);
    expect(isWorkday("2026-12-05", blocked)).toBe(false);
    expect(isWorkday("2026-12-01", blocked)).toBe(false);
    expect(isWorkday("2026-02-17", blocked)).toBe(false);
  });

  it("W45 to W48 have 20 working days (pace r on 3 Dec)", () => {
    expect(workdaysBetween("2026-11-02", "2026-11-29", blocked)).toHaveLength(20);
  });

  it("week 49 has 4 working days because of 1 Dec", () => {
    expect(workdaysBetween("2026-11-30", "2026-12-06", blocked)).toEqual([
      "2026-11-30",
      "2026-12-02",
      "2026-12-03",
      "2026-12-04",
    ]);
  });

  it("goes through inclusive ranges", () => {
    expect(eachDay("2026-12-30", "2027-01-02")).toHaveLength(4);
  });
});

describe("week parameter", () => {
  it("2026-W49 ↔ Monday 30 Nov", () => {
    expect(weekParam("2026-11-30")).toBe("2026-W49");
    expect(parseWeekParam("2026-W49")).toBe("2026-11-30");
    expect(weekParam("2026-12-28")).toBe("2026-W53");
    expect(parseWeekParam("2026-W53")).toBe("2026-12-28");
  });

  it("refuses what is not a week", () => {
    expect(parseWeekParam("2025-W53")).toBeNull(); // 2025 only has 52
    expect(parseWeekParam("2026-W00")).toBeNull();
    expect(parseWeekParam("2026-49")).toBeNull();
    expect(parseWeekParam(undefined)).toBeNull();
  });
});
