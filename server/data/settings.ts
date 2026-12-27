import "server-only";
import { dailyHoursTenths, weeklyHoursOn } from "@/lib/calc";
import { DEFAULT_THRESHOLDS } from "@/lib/calc/traffic-light";
import { addDays, mondayOf, type IsoDate } from "@/lib/dates";
import { logoUrl } from "@/lib/logo";
import { loadCompanySummary } from "./figures";
import type { ScopedDb } from "./scoped";

// Management › Settings (Gestao.dc.html): company, working time and budget traffic light.

const toIso = (date: Date): IsoDate => date.toISOString().slice(0, 10);

export type CompanySettingsView = {
  companyName: string;
  /** Logo address (changes with each new image), or null. */
  logoUrl: string | null;
  /** Default Monday for "A partir de" (from): next week's. */
  nextMonday: IsoDate;
  /** Hours per working day in force on that Monday. */
  dailyTenths: number;
  overtimeAllowed: boolean;
  maxDailyTenths: number;
  weekendEntryAllowed: boolean;
  weekendCountsAsOvertime: boolean;
  amberPct: number;
  redPct: number;
  /** Two active projects with cost, for the traffic-light example: the lowest and highest usage. */
  examples: { name: string; consumptionPct: number }[];
};

/** The company's weekly hours on a date (without individual working times). */
export async function companyWeeklyOn(db: ScopedDb, date: IsoDate) {
  const schedules = await db.scheduleChange.findMany({ where: { memberId: null } });
  return weeklyHoursOn(
    date,
    schedules.map((s) => ({
      weeklyHoursTenths: s.weeklyHoursTenths,
      effectiveFrom: toIso(s.effectiveFrom),
    })),
  );
}

export async function loadSettings(db: ScopedDb, today: IsoDate): Promise<CompanySettingsView> {
  const nextMonday = addDays(mondayOf(today), 7);
  const [company, settings, weekly, summary] = await Promise.all([
    db.company.findFirstOrThrow({ select: { name: true, logoKey: true } }),
    db.companySettings.findFirst(),
    companyWeeklyOn(db, nextMonday),
    loadCompanySummary(db, today),
  ]);
  const measured = summary.projects
    // Projects with no approved cost yet are no use as an example.
    .filter((p) => (p.figures.consumption ?? 0) > 0)
    .map((p) => ({
      name: p.name,
      consumptionPct: Math.round(p.figures.consumption! * 1000) / 10,
    }))
    .sort((a, b) => a.consumptionPct - b.consumptionPct);
  const examples = measured.length > 1 ? [measured[0], measured.at(-1)!] : measured.slice(0, 1);

  return {
    companyName: company.name,
    logoUrl: logoUrl(company.logoKey),
    nextMonday,
    dailyTenths: dailyHoursTenths(weekly),
    overtimeAllowed: settings?.overtimeAllowed ?? true,
    maxDailyTenths: settings?.maxDailyHoursTenths ?? 100,
    weekendEntryAllowed: settings?.weekendEntryAllowed ?? false,
    weekendCountsAsOvertime: settings?.weekendCountsAsOvertime ?? false,
    amberPct: settings?.amberThresholdPct ?? DEFAULT_THRESHOLDS.amberPct,
    redPct: settings?.redThresholdPct ?? DEFAULT_THRESHOLDS.redPct,
    examples,
  };
}
