import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { A11Y_DEVELOPER, SHELL_DOMAINS } from "./constants";
import { signIn } from "./helpers";

// Automated accessibility (Phase 10 decisions): axe, with the WCAG 2.1 A and AA rules, with no
// serious or critical errors on the main screens. Light only: the app no longer has a dark mode (16
// Nov 2026).
test.describe.configure({ mode: "serial" });
const email = (name: string) => `${name}@${SHELL_DOMAINS.a11y}`;

async function seriousViolations(page: Page, screen: string) {
  // Waits for the screen to be ready (no skeletons) and for the animations to end.
  await expect(page.locator('[data-slot="skeleton"]')).toHaveCount(0);
  await page.waitForTimeout(700);
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  return result.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${screen}: ${v.id} (${v.nodes.map((n) => n.target.join(" ")).join(", ")})`);
}

async function session(browser: Browser, who: string | null) {
  const page = await (await browser.newContext()).newPage();
  if (who) await signIn(page, who);
  return page;
}

test("main screens without serious accessibility errors", async ({ browser }) => {
  // Four sign-ins and eleven axe scans.
  test.setTimeout(120_000);
  const problems: string[] = [];

  const visitor = await session(browser, null);
  await visitor.goto("/pt/entrar");
  problems.push(...(await seriousViolations(visitor, "entrar")));

  const ana = await session(browser, email("ana.ribeiro"));
  await ana.goto("/pt/horas");
  problems.push(...(await seriousViolations(ana, "horas")));

  const pedro = await session(browser, email("pedro.matos"));
  await pedro.goto("/pt/aprovacoes");
  problems.push(...(await seriousViolations(pedro, "aprovações")));

  const carlos = await session(browser, email("carlos.mendes"));
  await carlos.goto("/pt/dashboard");
  problems.push(...(await seriousViolations(carlos, "dashboard")));
  await carlos
    .getByRole("region", { name: "Projetos" })
    .getByRole("link", { name: "Ponte pedonal do Freixo" })
    .click();
  await expect(carlos.getByRole("heading", { level: 1 })).toHaveText("Ponte pedonal do Freixo");
  problems.push(...(await seriousViolations(carlos, "projeto")));
  for (const tab of ["utilizadores", "projetos", "calendario", "definicoes"]) {
    await carlos.goto(`/pt/gestao?separador=${tab}`);
    problems.push(...(await seriousViolations(carlos, `gestão ${tab}`)));
  }

  const developer = await session(browser, A11Y_DEVELOPER);
  await developer.goto("/pt/developer");
  problems.push(...(await seriousViolations(developer, "developer")));

  expect(problems).toEqual([]);
});
