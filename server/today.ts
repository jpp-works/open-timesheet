import "server-only";
import { isIsoDate, todayInLisbon, type IsoDate } from "@/lib/dates";

/**
 * The app's today, in Lisbon. In development and in the tests it can be fixed with APP_TODAY (the
 * day of the prototypes and the seed), but only on localhost: production always uses the real date,
 * even if the variable is set by mistake.
 */
export function appToday(
  now: Date = new Date(),
  env: Record<string, string | undefined> = process.env,
): IsoDate {
  const fixed = env.APP_TODAY;
  const local = (env.BETTER_AUTH_URL ?? "").startsWith("http://localhost");
  if (fixed && local && isIsoDate(fixed)) return fixed;
  return todayInLisbon(now);
}

/**
 * The app's current moment: with APP_TODAY (development and tests), that day at the current time,
 * so that "há 3 horas" and "ontem" match the seed data; otherwise, the real clock.
 */
export function appNow(
  now: Date = new Date(),
  env: Record<string, string | undefined> = process.env,
): Date {
  const today = appToday(now, env);
  return new Date(`${today}T${now.toISOString().slice(11)}`);
}
