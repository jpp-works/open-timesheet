import * as z from "zod";
import { parseHours } from "@/lib/calc";
import { isIsoDate, isoWeekday } from "@/lib/dates";

// User panel schema (Management › Users), in the browser (React Hook Form) and on the server.
// Number fields come as text from the form ("37,5"); the messages are translation keys
// (Management.member.errors.*).

/** Euros with a comma or a dot, down to the cent → cents; null if not valid. */
export function parseEuros(text: string): number | null {
  const clean = text.trim().replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  return Math.round(Number(clean) * 100);
}

/** A person's weekly hours: from 1 to 60 h, in multiples of 0.5. */
export const MAX_WEEKLY_HOURS = 60;

const wholeDays = (max: number) =>
  z
    .string()
    .trim()
    .regex(/^\d+$/, { error: "daysInvalid" })
    .refine((v) => Number(v) <= max, { error: "daysInvalid" });

export const memberSchema = z.object({
  name: z.string().trim().min(1, { error: "nameRequired" }).max(120),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.email({ error: "emailInvalid" })),
  jobTitle: z.string().trim().min(1, { error: "jobTitleRequired" }).max(120),
  access: z.enum(["USER", "PM", "ADMIN"]),
  vacationBaseDays: wholeDays(40),
  carriedOverDays: wholeDays(60),
  /**
   * Empty = company working time. In multiples of 2.5 h, so that the day (week ÷ 5) gives exact
   * half hours (decided on 13 Nov 2026; with 24 h the day gave 4.8 h and the week could never be
   * submitted).
   */
  weeklyHours: z.string().refine(
    (v) => {
      if (v.trim() === "") return true;
      const parsed = parseHours(v, MAX_WEEKLY_HOURS);
      return parsed.ok && parsed.tenths >= 25 && parsed.tenths % 25 === 0;
    },
    { error: "weeklyHoursInvalid" },
  ),
  /** Monday from which the new working time counts. */
  weeklyFrom: z
    .string()
    .refine((v) => isIsoDate(v) && isoWeekday(v) === 1, { error: "weeklyFromInvalid" }),
  baseRate: z.string().refine((v) => parseEuros(v) !== null, { error: "baseRateInvalid" }),
  active: z.boolean(),
});

export type MemberInput = z.infer<typeof memberSchema>;
