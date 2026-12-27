import { describe, expect, it } from "vitest";
import { calendarDays, type IsoDate } from "@/lib/dates";
import {
  checkWeek,
  dailyHoursTenths,
  gridDays,
  overtimeTenths,
  nextWeeklyChange,
  parseHours,
  weeklyHoursOn,
  type TimesheetSettings,
} from "./timesheet";
import {
  checkVacationRequest,
  suggestedCarryOver,
  vacationBalance,
  vacationWorkdays,
} from "./vacation";

// The numbers of Main.dc.html: Ana in week 49 of 2026 (30 Nov to 6 Dec), with the 1 Dec public
// holiday and approved vacation on 4 Dec.

const DEFAULTS: TimesheetSettings = {
  weekendEntryAllowed: false,
  weekendCountsAsOvertime: false,
  overtimeAllowed: true,
  maxDailyHoursTenths: 100,
};
const CALENDAR = calendarDays(2026, {
  municipal: [{ month: 6, day: 24, name: "São João" }],
  companyDays: [{ date: "2026-01-02", name: "Ponte de Ano Novo" }],
});
const W49 = "2026-11-30";
const h = (hours: number) => Math.round(hours * 10);
const byDay = (entries: Record<IsoDate, number>) =>
  new Map(Object.entries(entries).map(([date, hours]) => [date, h(hours)]));

const anaW49 = (settings = DEFAULTS, weeklyTenths = 400) =>
  gridDays({
    monday: W49,
    weeklyTenths,
    settings,
    calendar: CALENDAR,
    vacations: [
      { date: "2026-12-04", status: "APPROVED" },
      { date: "2026-12-28", status: "SUBMITTED" },
    ],
  });

describe("working time", () => {
  const company = [{ weeklyHoursTenths: 400, effectiveFrom: "2026-03-02" }];

  it("each week uses the working time in force on that date", () => {
    const changes = [...company, { weeklyHoursTenths: 375, effectiveFrom: "2026-09-01" }];
    expect(weeklyHoursOn("2026-08-31", changes)).toBe(400);
    expect(weeklyHoursOn("2026-09-07", changes)).toBe(375);
  });

  it("the person's own working time (part-time) overrides the company's from its date", () => {
    const ines = [{ weeklyHoursTenths: 200, effectiveFrom: "2026-11-25" }];
    expect(weeklyHoursOn("2026-11-23", company, ines)).toBe(400);
    expect(weeklyHoursOn("2026-11-30", company, ines)).toBe(200);
    expect(dailyHoursTenths(200)).toBe(40);
  });

  it("having no working time in force is a data error", () => {
    expect(() => weeklyHoursOn("2026-01-05", company)).toThrow();
  });
});

describe("grid days (Ana's week 49)", () => {
  it("blocks the weekend, public holiday and vacation; the public holiday and approved vacation fill in 8 h", () => {
    const days = anaW49();
    expect(days.map((d) => [d.date, d.block, d.autoTenths, d.maxTenths])).toEqual([
      ["2026-11-30", null, 0, 100],
      ["2026-12-01", "holiday", 80, 0],
      ["2026-12-02", null, 0, 100],
      ["2026-12-03", null, 0, 100],
      ["2026-12-04", "vacation", 80, 0],
      ["2026-12-05", "weekend", 0, 0],
      ["2026-12-06", "weekend", 0, 0],
    ]);
    expect(days[1].holiday?.key).toBe("independence");
  });

  it("pending vacation blocks the day but does not count", () => {
    const days = gridDays({
      monday: "2026-12-28",
      weeklyTenths: 400,
      settings: DEFAULTS,
      calendar: CALENDAR,
      vacations: [{ date: "2026-12-28", status: "SUBMITTED" }],
    });
    expect(days[0]).toMatchObject({ block: "vacationPending", autoTenths: 0, maxTenths: 0 });
  });

  it("20 h part-time: public holiday and vacation fill in 4 h", () => {
    const days = anaW49(DEFAULTS, 200);
    expect(days[1].autoTenths).toBe(40);
    expect(days[0].expectedTenths).toBe(40);
  });

  it("without overtime, each day is limited to the expected hours", () => {
    const days = anaW49({ ...DEFAULTS, overtimeAllowed: false });
    expect(days[0].maxTenths).toBe(80);
  });

  it("weekend opened by the admin", () => {
    const open = anaW49({ ...DEFAULTS, weekendEntryAllowed: true });
    expect(open[5]).toMatchObject({ block: null, expectedTenths: 0, maxTenths: 100 });
    // Counted as overtime, but with overtime not allowed: it still does not accept hours.
    const strict = anaW49({
      ...DEFAULTS,
      weekendEntryAllowed: true,
      weekendCountsAsOvertime: true,
      overtimeAllowed: false,
    });
    expect(strict[5].maxTenths).toBe(0);
  });
});

describe("overtime", () => {
  const [monday, , , , , saturday] = anaW49();

  it("the day's excess over the expected hours", () => {
    expect(overtimeTenths(monday, h(9.5), DEFAULTS)).toBe(h(1.5));
    expect(overtimeTenths(monday, h(8), DEFAULTS)).toBe(0);
  });

  it("on weekends only if the setting asks for it", () => {
    expect(overtimeTenths(saturday, h(4), DEFAULTS)).toBe(0);
    expect(overtimeTenths(saturday, h(4), { weekendCountsAsOvertime: true })).toBe(h(4));
  });
});

describe("cells", () => {
  it("accepts a comma or a point, in multiples of 0.5 h", () => {
    expect(parseHours("7,5")).toEqual({ ok: true, tenths: 75 });
    expect(parseHours("7.5")).toEqual({ ok: true, tenths: 75 });
    expect(parseHours(" 4 ")).toEqual({ ok: true, tenths: 40 });
    expect(parseHours("")).toEqual({ ok: true, tenths: 0 });
    expect(parseHours("0,5")).toEqual({ ok: true, tenths: 5 });
  });

  it("refuses the rest", () => {
    expect(parseHours("7,3")).toEqual({ ok: false, error: "step" });
    expect(parseHours("7,25")).toEqual({ ok: false, error: "step" });
    expect(parseHours("-1")).toEqual({ ok: false, error: "format" });
    expect(parseHours("sete")).toEqual({ ok: false, error: "format" });
    expect(parseHours("25")).toEqual({ ok: false, error: "range" });
  });

  it("accepts another maximum (hours per week)", () => {
    expect(parseHours("40", 60)).toEqual({ ok: true, tenths: 400 });
    expect(parseHours("37,5", 60)).toEqual({ ok: true, tenths: 375 });
    expect(parseHours("61", 60)).toEqual({ ok: false, error: "range" });
  });
});

describe("submitting the week", () => {
  // Main.dc.html, week 49: 8 + (public holiday) + 8 + 8 + (vacation) = 40 h.
  const entered = byDay({ "2026-11-30": 8, "2026-12-02": 8, "2026-12-03": 8 });

  it("complete with a public holiday and approved vacation", () => {
    const check = checkWeek(anaW49(), entered, 400);
    expect(check).toMatchObject({ totalTenths: 400, missingTenths: 0, canSubmit: true });
  });

  it("incomplete: says how much is missing", () => {
    const check = checkWeek(anaW49(), byDay({ "2026-11-30": 8, "2026-12-02": 8 }), 400);
    expect(check).toMatchObject({ totalTenths: 320, missingTenths: 80, canSubmit: false });
  });

  it("above the hours it can be submitted; with a day above the maximum it cannot", () => {
    expect(
      checkWeek(anaW49(), byDay({ "2026-11-30": 10, "2026-12-02": 8, "2026-12-03": 8 }), 400)
        .canSubmit,
    ).toBe(true);
    const over = checkWeek(
      anaW49(),
      byDay({ "2026-11-30": 11, "2026-12-02": 8, "2026-12-03": 8 }),
      400,
    );
    expect(over).toMatchObject({ canSubmit: false, overLimitDays: ["2026-11-30"] });
  });

  it("20 h part-time submits with 20 h", () => {
    const days = anaW49(DEFAULTS, 200);
    const check = checkWeek(
      days,
      byDay({ "2026-11-30": 4, "2026-12-02": 4, "2026-12-03": 4 }),
      200,
    );
    expect(check).toMatchObject({ totalTenths: 200, canSubmit: true });
  });
});

describe("vacation", () => {
  const blocked = new Set(CALENDAR.map((d) => d.date));

  it("prototype balance: 25 + 3 − 18 approved − 4 pending = 6", () => {
    // Approved: 30 Mar to 2 Apr (4, without Good Friday), 27 to 29 Jul (3), 3 to 14 Aug (10) and 4
    // Dec (1). Pending: 28 to 31 Dec (4).
    const approved = [
      ...vacationWorkdays(
        ["2026-03-30", "2026-03-31", "2026-04-01", "2026-04-02", "2026-04-03"],
        blocked,
      ),
      ...vacationWorkdays(["2026-07-27", "2026-07-28", "2026-07-29"], blocked),
      ...vacationWorkdays(
        Array.from({ length: 12 }, (_, i) => `2026-08-${String(3 + i).padStart(2, "0")}`),
        blocked,
      ),
      "2026-12-04",
    ];
    expect(approved).toHaveLength(18);
    expect(
      vacationBalance({ baseDays: 25, carriedOverDays: 3, approvedDays: 18, pendingDays: 4 }),
    ).toMatchObject({ availableDays: 6 });
  });

  it("a request counts only working days, from today on, free and within the balance", () => {
    const base = { today: "2026-12-03", blocked, taken: new Set(["2026-12-28"]), availableDays: 6 };
    // 7 and 8 Dec: the 8th is a public holiday and does not count.
    expect(checkVacationRequest({ ...base, dates: ["2026-12-07", "2026-12-08"] })).toEqual({
      ok: true,
      days: ["2026-12-07"],
    });
    expect(checkVacationRequest({ ...base, dates: ["2026-12-05"] })).toMatchObject({
      ok: false,
      error: "empty",
    });
    expect(checkVacationRequest({ ...base, dates: ["2026-12-02"] })).toMatchObject({
      error: "past",
    });
    expect(checkVacationRequest({ ...base, dates: ["2026-12-28"] })).toMatchObject({
      error: "taken",
    });
    const sevenDays = [
      "2026-12-09",
      "2026-12-10",
      "2026-12-11",
      "2026-12-14",
      "2026-12-15",
      "2026-12-16",
      "2026-12-17",
    ];
    expect(checkVacationRequest({ ...base, dates: sevenDays })).toMatchObject({
      error: "exceedsBalance",
    });
  });

  it("at year close it suggests carrying over what is left, never below 0 or above 60", () => {
    // Ana: 25 + 3 − 18 − 4 = 6.
    const left = vacationBalance({
      baseDays: 25,
      carriedOverDays: 3,
      approvedDays: 18,
      pendingDays: 4,
    }).availableDays;
    expect(suggestedCarryOver(left, false)).toBe(6);
    // The admin lowered the days after they were approved: −2 left over, 0 carried over.
    expect(suggestedCarryOver(-2, false)).toBe(0);
    expect(suggestedCarryOver(75, false)).toBe(60);
    // First year in the app: earlier vacation is not recorded; the admin types the value.
    expect(suggestedCarryOver(left, true)).toBe(0);
  });
});

describe("next working time change", () => {
  const company = [{ weeklyHoursTenths: 400, effectiveFrom: "2026-01-05" }];
  it("the one scheduled for after today, the person's own or the company's", () => {
    // 6 Nov 2026 trial: Bruno was moving to 40 h on 9 Nov and the list only said "20 h".
    const own = [
      { weeklyHoursTenths: 200, effectiveFrom: "2026-11-02" },
      { weeklyHoursTenths: 400, effectiveFrom: "2026-11-09" },
    ];
    expect(nextWeeklyChange("2026-11-06", company, own)).toEqual({
      weeklyTenths: 400,
      from: "2026-11-09",
    });
    expect(nextWeeklyChange("2026-11-09", company, own)).toBeNull();
    const companyLater = [...company, { weeklyHoursTenths: 350, effectiveFrom: "2027-01-04" }];
    expect(nextWeeklyChange("2026-11-06", companyLater)).toEqual({
      weeklyTenths: 350,
      from: "2027-01-04",
    });
  });

  it("a company change that does not affect the person's hours does not count", () => {
    const own = [{ weeklyHoursTenths: 200, effectiveFrom: "2026-11-02" }];
    const companyLater = [...company, { weeklyHoursTenths: 350, effectiveFrom: "2027-01-04" }];
    expect(nextWeeklyChange("2026-11-06", companyLater, own)).toBeNull();
  });
});
