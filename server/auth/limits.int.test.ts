import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { seedExampleCompany } from "@/prisma/seed/write";
import { resetTestDb, testDb } from "@/tests/integration/db";

// Sign-in limits, with the real Better Auth over the test database, called the way the Server
// Actions call it.

vi.mock("@/server/data/db", async () => {
  const { testDb } = await import("@/tests/integration/db");
  return { prisma: testDb };
});

type Sent = { kind: string; to: string; subject: string; text: string };
const outbox: Sent[] = [];
// Closed, the send waits until the test opens it (to see that the response does not wait).
const mailGate = vi.hoisted(() => ({ closed: null as Promise<void> | null }));
vi.mock("@/server/email/send", () => ({
  sendEmail: async (email: Sent) => {
    if (mailGate.closed) await mailGate.closed;
    outbox.push(email);
  },
}));

// The limits are only turned off in the end-to-end tests; here they stay on.
vi.stubEnv("AUTH_IP_RATE_LIMIT", "");
const { auth } = await import("./better-auth");
const { mergeCookies } = await import("./cookies");
const { authErrorKey } = await import("./errors");
const { settleBackground } = await import("@/server/background");

// The recovery email is sent in the background: no pending send may carry over to the next test,
// and the counts wait for the sends to finish.
beforeEach(settleBackground);
afterEach(settleBackground);

const PASSWORD = "Timesheet2026!";
const ANA = "ana.ribeiro@empresa.example";
const MIN = 60_000;

/** The error code of a call to Better Auth, or "ok". */
async function outcome(call: Promise<unknown>): Promise<string> {
  try {
    await call;
    return "ok";
  } catch (error) {
    const e = error as { body?: { code?: string }; statusCode?: number };
    return e.body?.code ?? `HTTP ${e.statusCode}`;
  }
}

/** Password sign-in: returns the cookie of the sign-in in progress (waiting for the code). */
async function signIn(email = ANA, password = PASSWORD) {
  const { headers } = await auth.api.signInEmail({
    body: { email, password },
    headers: new Headers(),
    returnHeaders: true,
  });
  return mergeCookies(null, headers.getSetCookie());
}

const sendCode = (cookie: string) =>
  auth.api.sendTwoFactorOTP({ body: {}, headers: new Headers({ cookie }) });

const sent = (kind: string, to = ANA) => outbox.filter((e) => e.kind === kind && e.to === to);
const codesStored = () =>
  testDb.verification.count({ where: { identifier: { startsWith: "2fa-otp-" } } });

describe("sign-in limits", () => {
  beforeAll(async () => {
    await resetTestDb();
  });

  beforeEach(async () => {
    await resetTestDb();
    await seedExampleCompany(testDb, {
      passwords: { regular: PASSWORD, temporary: "Temporaria2026!" },
      analyze: false,
    });
    outbox.length = 0;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("10 wrong passwords at the same time: at most 5 get checked and then, with the right one, it is blocked", async () => {
    const results = await Promise.all(
      Array.from({ length: 10 }, () => outcome(signIn(ANA, "errada-123"))),
    );
    expect(results.filter((r) => r === "INVALID_EMAIL_OR_PASSWORD")).toHaveLength(5);
    expect(results.filter((r) => r === "LOGIN_LOCKED")).toHaveLength(5);
    expect(await outcome(signIn())).toBe("LOGIN_LOCKED");
  });

  it("an inactive account with the right password does not count as a failure", async () => {
    const tiago = "tiago.faria@empresa.example";
    for (let i = 0; i < 6; i++) expect(await outcome(signIn(tiago))).toBe("ACCOUNT_DISABLED");
    // Changed on 22 Nov 2026: the counters moved from RateLimit (Better Auth's) to AppRateLimit;
    // reading the old table, this test always passed.
    expect(
      await testDb.appRateLimit.findMany({ where: { key: { contains: tiago }, count: { gt: 0 } } }),
    ).toEqual([]);
  });

  it("the sign-in code and 3 resends go through; the 5th send within 10 minutes is refused with its own message and creates no new code", async () => {
    const cookie = await signIn();
    for (let i = 0; i < 4; i++) expect(await outcome(sendCode(cookie))).toBe("ok");
    const stored = await codesStored();

    const refused = await sendCode(cookie).catch((error: unknown) => error);
    expect(authErrorKey(refused)).toBe("tooManyCodes");
    expect(await codesStored()).toBe(stored);
    expect(sent("verificationCode")).toHaveLength(4);
  });

  it("more than 10 codes on the same day for the same person are refused, even in different sign-ins", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const t0 = Date.UTC(2026, 10, 23, 8, 0);
    for (let i = 0; i < 10; i++) {
      vi.setSystemTime(t0 + i * 11 * MIN);
      expect(await outcome(sendCode(await signIn()))).toBe("ok");
    }
    vi.setSystemTime(t0 + 10 * 11 * MIN);
    expect(await outcome(sendCode(await signIn()))).toBe("TOO_MANY_CODES");
    expect(sent("verificationCode")).toHaveLength(10);
  });

  it("someone who signs in twice a day, every day, never reaches the daily cap", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const monday = Date.UTC(2026, 10, 23, 9, 0);
    for (let day = 0; day < 7; day++) {
      for (const hours of [0, 5]) {
        vi.setSystemTime(monday + day * 24 * 60 * MIN + hours * 60 * MIN);
        expect(await outcome(sendCode(await signIn()))).toBe("ok");
      }
    }
  });

  it("when signed in, requesting a code is refused and no email goes out", async () => {
    const cookie = await signIn();
    await sendCode(cookie);
    const code = sent("verificationCode").at(-1)!.subject.slice(0, 6);
    const { headers } = await auth.api.verifyTwoFactorOTP({
      body: { code },
      headers: new Headers({ cookie }),
      returnHeaders: true,
    });
    const session = mergeCookies(cookie, headers.getSetCookie());
    const before = sent("verificationCode").length;

    expect(await outcome(sendCode(session))).toBe("HTTP 403");
    expect(sent("verificationCode")).toHaveLength(before);
  });

  it("recovering the password allows codes to be requested again", async () => {
    const cookie = await signIn();
    for (let i = 0; i < 4; i++) await sendCode(cookie);
    expect(await outcome(sendCode(cookie))).toBe("TOO_MANY_CODES");

    await auth.api.requestPasswordReset({
      body: { email: ANA, redirectTo: "/pt/repor-password" },
      headers: new Headers(),
    });
    await settleBackground();
    const link = sent("resetPassword")
      .at(-1)!
      .text.match(/https?:\/\/\S+/)![0];
    const token = new URL(link).pathname.split("/").at(-1)!;
    await auth.api.resetPassword({
      body: { newPassword: "AnaNova2026!", token },
      headers: new Headers(),
    });

    expect(await outcome(sendCode(await signIn(ANA, "AnaNova2026!")))).toBe("ok");
  });

  it("the recovery response does not wait for the email to be sent", async () => {
    // With an account, the response waited for Resend and took longer than without one; the timing
    // told which accounts exist.
    let open!: () => void;
    mailGate.closed = new Promise<void>((resolve) => (open = resolve));
    try {
      const request = auth.api.requestPasswordReset({
        body: { email: ANA, redirectTo: "/pt/repor-password" },
        headers: new Headers(),
      });
      const first = await Promise.race([
        request.then(() => "respondeu"),
        new Promise((resolve) => setTimeout(() => resolve("à espera do email"), 3_000)),
      ]);
      expect(first).toBe("respondeu");
      expect(sent("resetPassword")).toHaveLength(0);
    } finally {
      open();
      mailGate.closed = null;
    }
    await settleBackground();
    expect(sent("resetPassword")).toHaveLength(1);
  });

  it("5 recovery requests per email per hour; the 6th sends no email", async () => {
    const ask = (email: string) =>
      outcome(
        auth.api.requestPasswordReset({
          body: { email, redirectTo: "/pt/repor-password" },
          headers: new Headers(),
        }),
      );
    for (let i = 0; i < 5; i++) expect(await ask(ANA)).toBe("ok");
    expect(await ask(ANA.toUpperCase())).toBe("HTTP 429");
    await settleBackground();
    expect(sent("resetPassword")).toHaveLength(5);
  });

  it("at the recovery limit, the response is the same for an email that exists and for one that does not", async () => {
    const ask = (email: string) =>
      outcome(
        auth.api.requestPasswordReset({
          body: { email, redirectTo: "/pt/repor-password" },
          headers: new Headers(),
        }),
      );
    const ghost = "ninguem@empresa.example";
    const answers: string[][] = [[], []];
    for (let i = 0; i < 6; i++) {
      answers[0]!.push(await ask(ANA));
      answers[1]!.push(await ask(ghost));
    }
    expect(answers[0]).toEqual(answers[1]);
    expect(answers[0]!.at(-1)).toBe("HTTP 429");
  });
});

describe("Better Auth's own limiter", () => {
  beforeEach(async () => {
    await resetTestDb();
  });

  it("150 requests to get-session in the same minute are all answered, without a 429", async () => {
    // proxy.ts asks for the session from the server itself, so all those requests would count in
    // the same counter.
    const statuses = await Promise.all(
      Array.from({ length: 150 }, () =>
        auth
          .handler(new Request(new URL("/api/auth/get-session", process.env.BETTER_AUTH_URL)))
          .then((response) => response.status),
      ),
    );
    expect(statuses.filter((status) => status === 429)).toEqual([]);
  });
});

describe("limits per IP", () => {
  // Each person shows up with the IP that Railway's proxy puts in X-Real-IP (22 Nov trial).
  const A = "198.51.100.1";
  const B = "198.51.100.2";
  const C = "198.51.100.3";
  const JOAO = "joao.teixeira@empresa.example";
  const MARTA = "marta.silva@empresa.example";
  const PEDRO = "pedro.matos@empresa.example";
  const TIAGO = "tiago.faria@empresa.example";
  const WRONG = "Errada2026!";
  const nobody = (i: number) => `ninguem-${i}@example.invalid`;

  /** The error the app would show (authErrorKey), or "ok". */
  const shown = (call: Promise<unknown>) => call.then(() => "ok", authErrorKey);
  const login = (ip: string, email: string, password = PASSWORD) =>
    shown(
      auth.api.signInEmail({
        body: { email, password },
        headers: new Headers({ "x-real-ip": ip }),
      }),
    );
  const fail = (ip: string, i: number) => login(ip, nobody(i), WRONG);
  const reset = (ip: string, email: string) =>
    shown(
      auth.api.requestPasswordReset({
        body: { email, redirectTo: "/pt/repor-password" },
        headers: new Headers({ "x-real-ip": ip }),
      }),
    );
  const emailCounter = (email: string) =>
    testDb.appRateLimit.findUnique({ where: { key: `login-failed:${email}` } });

  beforeEach(async () => {
    await resetTestDb();
    await seedExampleCompany(testDb, {
      passwords: { regular: PASSWORD, temporary: "Temporaria2026!" },
      analyze: false,
    });
    outbox.length = 0;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("20 failed sign-ins from the same IP, on different emails, block the next one from that IP, even with the right password; another IP can still sign in", async () => {
    for (let i = 0; i < 20; i++) expect(await fail(A, i)).toBe("invalidCredentials");
    expect(await login(A, ANA)).toBe("tooManyRequests");
    expect(await login(B, ANA)).toBe("ok");
  });

  it("30 failed sign-ins at the same time from the same IP, with 30 different emails: exactly 20 are checked and 10 refused by the IP, and the refused ones use up nothing on their emails", async () => {
    const results = await Promise.all(Array.from({ length: 30 }, (_, i) => fail(A, i)));
    expect(results.filter((r) => r === "invalidCredentials")).toHaveLength(20);
    expect(results.filter((r) => r === "tooManyRequests")).toHaveLength(10);
    const counted = await testDb.appRateLimit.findMany({
      where: { key: { startsWith: "login-failed:" }, count: { gt: 0 } },
    });
    expect(counted).toHaveLength(20);
  });

  it("correct sign-ins and inactive accounts from the same IP do not use up the IP limit", async () => {
    for (let i = 0; i < 19; i++) await fail(A, i);
    for (const email of [ANA, JOAO, MARTA, PEDRO, ANA]) expect(await login(A, email)).toBe("ok");
    for (let i = 0; i < 3; i++) expect(await login(A, TIAGO)).toBe("accountDisabled");
    // Only the 19 failures counted: the 20th is still checked.
    expect(await fail(A, 19)).toBe("invalidCredentials");
    expect(await fail(A, 20)).toBe("tooManyRequests");
  });

  it("a correct sign-in does not erase the IP's failures", async () => {
    for (let i = 0; i < 19; i++) await fail(A, i);
    expect(await login(A, ANA)).toBe("ok");
    expect(await fail(A, 19)).toBe("invalidCredentials");
    expect(await fail(A, 20)).toBe("tooManyRequests");
  });

  it("the IP limit restarts 15 minutes after the first attempt, even with correct sign-ins in between", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const t0 = Date.UTC(2026, 10, 23, 9, 0);
    vi.setSystemTime(t0);
    await fail(A, 0);
    vi.setSystemTime(t0 + 10 * MIN);
    expect(await login(A, JOAO)).toBe("ok");
    for (let i = 1; i < 20; i++) await fail(A, i);
    expect(await login(A, ANA)).toBe("tooManyRequests");
    vi.setSystemTime(t0 + 14 * MIN);
    expect(await login(A, ANA)).toBe("tooManyRequests");
    vi.setSystemTime(t0 + 15 * MIN);
    expect(await login(A, ANA)).toBe("ok");
  });

  it("a blocked IP does not touch the email's counter: neither the count nor the end of the block", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const t0 = Date.UTC(2026, 10, 23, 9, 0);
    vi.setSystemTime(t0);
    for (let i = 0; i < 4; i++) await login(B, ANA, WRONG);
    for (let i = 0; i < 20; i++) await fail(A, i);

    vi.setSystemTime(t0 + 10 * MIN);
    for (let i = 0; i < 3; i++) expect(await login(A, ANA, WRONG)).toBe("tooManyRequests");
    const counter = await emailCounter(ANA);
    expect(counter?.count).toBe(4);
    expect(counter?.lastRequest).toBe(BigInt(t0));

    // Ana's 4 failures end 15 min after the last one, as if the blocked IP did not exist: after
    // that there are 5 attempts again.
    vi.setSystemTime(t0 + 15 * MIN);
    for (let i = 0; i < 5; i++) expect(await login(C, ANA, WRONG)).toBe("invalidCredentials");
  });

  it("a blocked email does not use up the IP limit", async () => {
    for (let i = 0; i < 5; i++) expect(await login(A, ANA, WRONG)).toBe("invalidCredentials");
    for (let i = 0; i < 10; i++) expect(await login(A, ANA, WRONG)).toBe("loginLocked");
    // Only the 5 checked failures counted for the IP: there are still 15.
    for (let i = 0; i < 15; i++) expect(await fail(A, i)).toBe("invalidCredentials");
    expect(await fail(A, 15)).toBe("tooManyRequests");
  });

  it("an email at the recovery limit does not use up the IP limit", async () => {
    for (let i = 0; i < 5; i++) expect(await reset(A, JOAO)).toBe("ok");
    for (let i = 0; i < 5; i++) expect(await reset(A, JOAO)).toBe("tooManyRequests");
    for (let i = 0; i < 5; i++) expect(await reset(A, MARTA)).toBe("ok");
    expect(await reset(A, PEDRO)).toBe("tooManyRequests");
  });

  it("10 recovery requests from the same IP per hour, with accounts that exist; the 11th, also from an account that exists, sends no email and gets the limit response", async () => {
    for (const email of [JOAO, MARTA]) {
      for (let i = 0; i < 5; i++) expect(await reset(A, email)).toBe("ok");
    }
    await settleBackground();
    expect(outbox.filter((e) => e.kind === "resetPassword")).toHaveLength(10);
    expect(await reset(A, PEDRO)).toBe("tooManyRequests");
    await settleBackground();
    expect(sent("resetPassword", PEDRO)).toHaveLength(0);
    expect(await reset(B, PEDRO)).toBe("ok");
    await settleBackground();
    expect(sent("resetPassword", PEDRO)).toHaveLength(1);
  });

  it("an IP blocked on recovery does not use up the email's limit", async () => {
    for (const email of [JOAO, MARTA]) for (let i = 0; i < 5; i++) await reset(A, email);
    for (let i = 0; i < 3; i++) expect(await reset(A, PEDRO)).toBe("tooManyRequests");
    for (let i = 0; i < 5; i++) expect(await reset(B, PEDRO)).toBe("ok");
    await settleBackground();
    expect(sent("resetPassword", PEDRO)).toHaveLength(5);
  });

  it("without an IP in the request, only the limits per email and per person apply", async () => {
    const noIp = (i: number) =>
      shown(
        auth.api.signInEmail({
          body: { email: nobody(i), password: WRONG },
          headers: new Headers(),
        }),
      );
    for (let i = 0; i < 25; i++) expect(await noIp(i)).toBe("invalidCredentials");
    const byIp = await testDb.appRateLimit.count({ where: { key: { startsWith: "login-ip:" } } });
    expect(byIp).toBe(0);
  });
});
