import "server-only";
import { clear, release, reserve } from "./rate-limit";

// Sign-in limits (decided on 29 Oct and 22 Nov 2026). They live in the AppRateLimit table
// (rate-limit.ts) so they apply across app instances.

const MINUTE = 60 * 1000;

/** Wrong passwords: 5 in 15 minutes block that email until 15 min after the last one. */
export const LOGIN_MAX_FAILURES = 5;
export const LOGIN_WINDOW_MS = 15 * MINUTE;

/**
 * Codes per person (the sign-in one and the resends): 4 in 10 minutes (counted from the last) and
 * 10 in 24 hours (counted from the first).
 */
export const CODES_MAX_SHORT = 4;
export const CODES_WINDOW_SHORT_MS = 10 * MINUTE;
export const CODES_MAX_DAY = 10;
export const CODES_WINDOW_DAY_MS = 24 * 60 * MINUTE;

/** Password recovery requests: 5 per email per hour. */
export const RESETS_MAX = 5;
export const RESETS_WINDOW_MS = 60 * MINUTE;

/**
 * Per IP (the digest from ip-key.ts), counted from the first request in the window: on a shared IP
 * (an office), other people's activity does not keep the counter alive all day. 20 failed sign-ins
 * in 15 minutes and 10 recovery requests per hour.
 */
export const IP_LOGIN_MAX_FAILURES = 20;
export const IP_LOGIN_WINDOW_MS = 15 * MINUTE;
export const IP_RESETS_MAX = 10;
export const IP_RESETS_WINDOW_MS = 60 * MINUTE;

const normalize = (email: string) => email.trim().toLowerCase();
const loginKey = (email: string) => `login-failed:${normalize(email)}`;
const codeKeys = (userId: string) => [`code-sends-10m:${userId}`, `code-sends-day:${userId}`];
const resetKey = (email: string) => `reset-requests:${normalize(email)}`;
const loginIpKey = (ip: string) => `login-ip:${ip}`;
const resetIpKey = (ip: string) => `reset-ip:${ip}`;

/**
 * Reserves the turn of a sign-in attempt, before the password is checked: parallel requests do not
 * all get through. false = email blocked.
 */
export const reserveLoginAttempt = (email: string) =>
  reserve(loginKey(email), LOGIN_MAX_FAILURES, LOGIN_WINDOW_MS);

/** The attempt was not a wrong password (e.g. inactive account): it does not count. */
export const releaseLoginAttempt = (email: string) => release(loginKey(email));

/** Correct sign-in: the previous failures stop counting. */
export const clearLoginFailures = (email: string) => clear(loginKey(email));

/** Counts a code sent to the person; false = went over one of the limits. */
export async function reserveCodeSend(userId: string): Promise<boolean> {
  const [short, day] = codeKeys(userId);
  if (!(await reserve(short!, CODES_MAX_SHORT, CODES_WINDOW_SHORT_MS))) return false;
  if (await reserve(day!, CODES_MAX_DAY, CODES_WINDOW_DAY_MS, { from: "first" })) return true;
  await release(short!);
  return false;
}

/** Password recovered by email: the person can request codes again. */
export const clearCodeSends = (userId: string) => clear(...codeKeys(userId));

/** Counts a recovery request for that email; false = over the limit. */
export const reservePasswordReset = (email: string) =>
  reserve(resetKey(email), RESETS_MAX, RESETS_WINDOW_MS);

/** Reserves the turn of a sign-in coming from this IP, before the password; false = IP blocked. */
export const reserveLoginFromIp = (ip: string) =>
  reserve(loginIpKey(ip), IP_LOGIN_MAX_FAILURES, IP_LOGIN_WINDOW_MS, { from: "first" });

/**
 * The sign-in was not a wrong password (correct, inactive account, blocked email): it does not
 * count.
 */
export const releaseLoginFromIp = (ip: string) => release(loginIpKey(ip));

/** Counts a recovery request coming from this IP; false = over the limit. */
export const reserveResetFromIp = (ip: string) =>
  reserve(resetIpKey(ip), IP_RESETS_MAX, IP_RESETS_WINDOW_MS, { from: "first" });

/** The request was refused by the email limit: it does not count for the IP. */
export const releaseResetFromIp = (ip: string) => release(resetIpKey(ip));
