import * as z from "zod";
import { parseHours } from "@/lib/calc";
import { isIsoDate, isoWeekday } from "@/lib/dates";

// Management › Settings, in the browser and on the server. The messages are translation keys
// (Management.settings.errors.*).

const tenths = (value: string) => {
  const parsed = parseHours(value);
  return parsed.ok ? parsed.tenths : null;
};

const percent = (value: string) => (/^\d{1,3}$/.test(value.trim()) ? Number(value) : null);

export const settingsSchema = z
  .object({
    companyName: z
      .string()
      .trim()
      .min(1, { error: "companyNameRequired" })
      .max(80, { error: "companyNameRequired" }),
    dailyHours: z.string().refine(
      (v) => {
        const t = tenths(v);
        return t !== null && t >= 10 && t <= 120;
      },
      { error: "dailyHoursInvalid" },
    ),
    /** Monday from which the new hours per working day count. */
    dailyFrom: z
      .string()
      .refine((v) => isIsoDate(v) && isoWeekday(v) === 1, { error: "dailyFromInvalid" }),
    overtimeAllowed: z.boolean(),
    maxDailyHours: z.string(),
    weekendEntryAllowed: z.boolean(),
    weekendCountsAsOvertime: z.boolean(),
    amberPct: z.string(),
    redPct: z.string(),
  })
  .superRefine((values, ctx) => {
    const daily = tenths(values.dailyHours);
    const max = tenths(values.maxDailyHours);
    if (values.overtimeAllowed && (max === null || max > 240 || (daily !== null && max < daily))) {
      ctx.addIssue({ code: "custom", path: ["maxDailyHours"], message: "maxBelowDaily" });
    }
    const amber = percent(values.amberPct);
    const red = percent(values.redPct);
    if (amber === null || red === null || amber < 1 || red > 200 || amber >= red) {
      ctx.addIssue({ code: "custom", path: ["redPct"], message: "thresholdsInvalid" });
    }
  });

export type SettingsInput = z.infer<typeof settingsSchema>;

/** Hours (form text) in tenths; null if not valid. */
export const settingsTenths = tenths;
