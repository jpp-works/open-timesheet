import { afterEach, describe, expect, it, vi } from "vitest";

const sentry = vi.hoisted(() => ({ captureException: vi.fn() }));
vi.mock("@sentry/nextjs", () => sentry);

const { inBackground, pendingTasks, settleBackground } = await import("./background");

describe("background tasks", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    sentry.captureException.mockClear();
  });

  it("an error in a background task goes to Sentry and does not crash", async () => {
    const console_ = vi.spyOn(console, "error").mockImplementation(() => {});
    const log = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    inBackground("test email", async () => {
      throw new Error("Resend: 422 para ana.ribeiro@empresa.example");
    });
    await settleBackground();

    expect(sentry.captureException).toHaveBeenCalledTimes(1);
    // Only a generic message goes to Sentry: the error text may carry the address.
    const sent = sentry.captureException.mock.calls[0]![0] as Error;
    expect(sent.message).toContain("test email");
    expect(sent.message).not.toContain("@");
    // The full error stays in the server log, but outside the console: Sentry keeps each
    // console.error as a "breadcrumb" and attaches it to the next event.
    expect(String(log.mock.calls[0]![0])).toContain("ana.ribeiro@empresa.example");
    expect(console_).not.toHaveBeenCalled();
  });

  it("a task that crashes right at the start does not crash its caller either", async () => {
    vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    expect(() =>
      inBackground("synchronous", () => {
        throw new Error("right at the start");
      }),
    ).not.toThrow();
    await settleBackground();
    expect(sentry.captureException).toHaveBeenCalledTimes(1);
    expect(pendingTasks()).toBe(0);
  });

  it("the response does not wait for the task, and finished tasks leave the list", async () => {
    let finish!: () => void;
    let done = false;
    inBackground("slow", async () => {
      await new Promise<void>((resolve) => (finish = resolve));
      done = true;
    });
    expect(done).toBe(false);
    expect(pendingTasks()).toBe(1);

    await vi.waitFor(() => expect(finish).toBeTypeOf("function"));
    finish();
    await settleBackground();
    expect(done).toBe(true);
    expect(pendingTasks()).toBe(0);
  });
});
