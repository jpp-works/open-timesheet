import type { AppLocale } from "@/i18n/routing";
import { demoUserFor, type DemoRole } from "@/server/demo/copies";
import { router } from "../router";
import { openDatabase, prisma } from "./db";
import { writesDone } from "./pending";
import { signInAs } from "./session";

// The demo actions, without a server: a single sample company, in this page.

let companyId = "";

/** Opens the in-memory database, with the sample company; starts as admin. */
export async function openDemo() {
  await openDatabase();
  const company = await prisma.company.findFirstOrThrow({ where: { isDemo: true } });
  companyId = company.id;
  signInAs((await demoUserFor(prisma, companyId, "ADMIN"))!);
}

export type DemoResult = { ok: false; error: "generic" };

/** "Ver como": switches to the person with that role and opens their home screen. */
export async function switchDemoRoleAction(
  _locale: AppLocale,
  role: DemoRole,
): Promise<{ ok: boolean }> {
  try {
    // What the previous person was saving stays in their name.
    await writesDone();
    const userId = await demoUserFor(prisma, companyId, role);
    if (!userId) return { ok: false };
    signInAs(userId);
  } catch (error) {
    console.error(error);
    return { ok: false };
  }
  router.push("/horas");
  return { ok: true };
}

/** "Entrar" in the app banner; in the demo the button is "Recomeçar" (demo-banner.tsx). */
export async function leaveDemoAction(): Promise<void> {}
