import { describe, expect, it } from "vitest";
import { formatHours, formatWholeHours } from "./hours";
import { formatPercent } from "./percent";
import { formatCompactEuros, formatEuros, formatMoney, moneyInput } from "./money";
import {
  formatDayMonth,
  formatLastSeen,
  formatLongDate,
  formatMonthRange,
  formatDayRange,
  formatShortDate,
  formatWeekRange,
  formatWeekRangeShort,
  formatWeekdayShort,
  formatWhen,
} from "./dates";

// Intl uses non-breaking spaces; they are normalised to compare with the prototypes.
const plain = (s: string) => s.replace(/[  ]/g, " ");

describe("formatMoney", () => {
  it("formats euros in pt-PT as in the prototypes", () => {
    expect(plain(formatMoney(1_245_000, "pt"))).toBe("12 450 €");
    expect(plain(formatMoney(590_400, "pt"))).toBe("5 904 €");
    expect(plain(formatMoney(16_840_000, "pt"))).toBe("168 400 €");
  });

  it("shows cents only when there are any", () => {
    expect(plain(formatMoney(3_755, "pt"))).toBe("37,55 €");
    expect(plain(formatMoney(3_800, "pt"))).toBe("38 €");
  });

  it("formats euros in en-US", () => {
    expect(formatMoney(1_245_000, "en")).toBe("€12,450");
  });
});

describe("formatHours", () => {
  it("uses a decimal comma in pt and a point in en", () => {
    expect(formatHours(75, "pt")).toBe("7,5");
    expect(formatHours(75, "en")).toBe("7.5");
    expect(formatHours(400, "pt")).toBe("40");
  });
});

describe("formatPercent", () => {
  it("one decimal, without hiding spending (bug 16)", () => {
    expect(formatPercent(1.0042, "pt")).toBe("100,4");
    expect(formatPercent(0.5944, "pt")).toBe("59,4");
    expect(formatPercent(0.59, "pt")).toBe("59,0");
    expect(formatPercent(1.0042, "en")).toBe("100.4");
    expect(plain(formatPercent(12.345, "pt"))).toBe("1 234,5");
  });
});

describe("formatDayRange", () => {
  const pt = { and: "e", to: "a" };
  const en = { and: "and", to: "to" };

  it("writes periods as in the prototypes", () => {
    expect(formatDayRange("2026-12-04", "2026-12-04", "pt", pt)).toBe("4 dez");
    expect(formatDayRange("2026-11-18", "2026-11-19", "pt", pt)).toBe("18 e 19 nov");
    expect(formatDayRange("2026-12-28", "2026-12-31", "pt", pt)).toBe("28 a 31 dez");
    expect(formatDayRange("2026-11-30", "2026-12-02", "pt", pt)).toBe("30 nov a 2 dez");
  });

  it("puts the month first in en-US", () => {
    expect(formatDayRange("2026-12-04", "2026-12-04", "en", en)).toBe("Dec 4");
    expect(formatDayRange("2026-11-18", "2026-11-19", "en", en)).toBe("Nov 18 and 19");
    expect(formatDayRange("2026-11-30", "2026-12-02", "en", en)).toBe("Nov 30 to Dec 2");
  });
});

describe("formatWhen", () => {
  const now = new Date("2026-12-03T14:00:00Z");

  it("says how long ago, as in the bell", () => {
    expect(formatWhen(new Date("2026-12-03T13:59:30Z"), "pt", now)).toBe("Agora");
    expect(formatWhen(new Date("2026-12-03T13:55:00Z"), "pt", now)).toBe("Há 5 minutos");
    expect(formatWhen(new Date("2026-12-03T12:00:00Z"), "pt", now)).toBe("Há 2 horas");
    expect(formatWhen(new Date("2026-12-02T18:00:00Z"), "pt", now)).toBe("Ontem");
    expect(formatWhen(new Date("2026-12-02T18:00:00Z"), "en", now)).toBe("Yesterday");
  });

  it("shows the date from two days ago and in the future", () => {
    expect(formatWhen(new Date("2026-11-26T10:00:00Z"), "pt", now)).toBe("26 nov");
    expect(formatWhen(new Date("2026-11-26T10:00:00Z"), "en", now)).toBe("Nov 26");
    expect(formatWhen(new Date("2026-12-05T10:00:00Z"), "pt", now)).toBe("5 dez");
    expect(formatWhen(new Date("2025-11-26T10:00:00Z"), "pt", now)).toBe("26 nov 2025");
  });

  it("counts the day in Lisbon", () => {
    // In summer Lisbon is one hour ahead: 23:30 UTC is already the next day.
    expect(formatShortDate(new Date("2026-07-31T23:30:00Z"), "pt", now)).toBe("1 ago");
  });
});

describe("formatWeekRange", () => {
  it("as in the grid header", () => {
    expect(formatWeekRange("2026-11-30", "2026-12-06", "pt")).toBe("30 nov – 6 dez 2026");
    expect(formatWeekRange("2026-11-30", "2026-12-06", "en")).toBe("Nov 30 – Dec 6, 2026");
    expect(formatWeekRange("2026-12-28", "2027-01-03", "pt")).toBe("28 dez 2026 – 3 jan 2027");
  });
});

describe("formatWeekRangeShort", () => {
  it("as on the Approvals cards", () => {
    expect(formatWeekRangeShort("2026-11-23", "2026-11-29", "pt")).toBe("23 – 29 nov");
    expect(formatWeekRangeShort("2026-11-30", "2026-12-06", "pt")).toBe("30 nov – 6 dez");
    expect(formatWeekRangeShort("2026-11-23", "2026-11-29", "en")).toBe("Nov 23 – 29");
  });
});

describe("formatDayMonth and formatWeekdayShort", () => {
  it("as in the Management calendar", () => {
    expect(formatDayMonth("2026-06-24", "pt")).toBe("24 jun");
    expect(formatDayMonth("2026-06-24", "en")).toBe("Jun 24");
    expect(formatWeekdayShort("2026-06-24", "pt")).toBe("qua");
    expect(formatWeekdayShort("2026-06-27", "pt")).toBe("sáb");
    expect(formatWeekdayShort("2026-06-24", "en")).toBe("Wed");
  });
});

describe("dashboard formats", () => {
  it("round euros, whole hours and long date", () => {
    expect(plain(formatEuros(1_460_049, "pt"))).toBe("14 600 €");
    expect(plain(formatEuros(-140_000, "pt"))).toBe("−1 400 €");
    expect(plain(formatWholeHours(-31.6, "pt"))).toBe("−32");
    expect(plain(formatWholeHours(471.2, "pt"))).toBe("471");
    expect(formatLongDate("2026-12-03", "pt")).toBe("3 dez 2026");
    expect(formatLongDate("2026-12-03", "en")).toBe("Dec 3, 2026");
  });
});

describe("chart formats", () => {
  it("compact axis and months of the period", () => {
    expect(plain(formatCompactEuros(4_000_000, "pt"))).toBe("40 mil €");
    expect(formatCompactEuros(4_000_000, "en")).toBe("€40K");
    expect(formatMonthRange("2026-08-24", "2026-11-30", "pt")).toBe("ago – nov 2026");
    expect(formatMonthRange("2025-11-24", "2026-02-02", "pt")).toBe("nov 2025 – fev 2026");
  });
});

describe("formatLastSeen", () => {
  const now = new Date("2026-12-03T14:00:00Z");
  it("today and yesterday with the time; before that, the date with the year", () => {
    expect(formatLastSeen(new Date("2026-12-03T10:42:00Z"), "pt", now)).toBe("Hoje, 10:42");
    expect(formatLastSeen(new Date("2026-12-02T18:05:00Z"), "pt", now)).toBe("Ontem, 18:05");
    expect(formatLastSeen(new Date("2026-11-27T17:30:00Z"), "pt", now)).toBe("27 nov 2026");
    expect(formatLastSeen(new Date("2026-12-02T18:05:00Z"), "en", now)).toBe("Yesterday, 18:05");
  });
});

describe("moneyInput", () => {
  it("without cents, a whole number; with cents, always two decimals", () => {
    expect(moneyInput(2800)).toBe("28");
    expect(moneyInput(1550)).toBe("15,50");
    expect(moneyInput(3105)).toBe("31,05");
    expect(moneyInput(600000)).toBe("6000");
  });
});
