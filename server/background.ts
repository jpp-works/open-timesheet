import "server-only";
import { inspect } from "node:util";
import * as Sentry from "@sentry/nextjs";

// Tasks the response does not wait for (the recovery email, so the response time does not reveal
// which accounts exist). The app runs on a server that stays on, so the task finishes even after
// the response. Next's after() is not used because Better Auth is also called outside a request
// (tests), nor Better Auth's backgroundTasks because it would apply to all of its tasks.

const pending = new Set<Promise<void>>();

/**
 * Runs the task without waiting for it. An error stays in the server log and goes to Sentry with
 * only the task name: the error text may carry email addresses. It is written straight to stderr
 * and not with console.error, because Sentry keeps each console.error as a "breadcrumb" and
 * attaches it to the next event.
 */
export function inBackground(label: string, task: () => Promise<void>): void {
  const run: Promise<void> = Promise.resolve()
    .then(task)
    .catch((error: unknown) => {
      process.stderr.write(`[background] ${label}: ${inspect(error)}\n`);
      Sentry.captureException(new Error(`Failed in the background: ${label}`));
    })
    .finally(() => pending.delete(run));
  pending.add(run);
}

/** How many tasks have not finished yet. */
export const pendingTasks = () => pending.size;

/** Waits for every pending task to finish (for the tests). */
export async function settleBackground(): Promise<void> {
  while (pending.size > 0) await Promise.all([...pending]);
}
