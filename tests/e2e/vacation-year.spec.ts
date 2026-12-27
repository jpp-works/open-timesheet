import { expect, test, type Page } from "@playwright/test";
import { SHELL_DOMAINS } from "./constants";
import { signIn, signOut } from "./helpers";

// Vacation year close, in a separate copy of the sample company. Today = 3 Dec 2026, so 2025 is the
// one that closes: the database setup (prepare-db.mts) gave Ana records for 2024 and 2025, and
// Marta for 2025. In series: Carlos and Ana sign in once each.
test.describe.configure({ mode: "serial" });

const email = (name: string) => `${name}@${SHELL_DOMAINS.carryOver}`;
const tabs = (page: Page) => page.getByRole("navigation", { name: "Área de gestão" });
const toasts = (page: Page) => page.getByRole("region", { name: "Avisos" });
const panel = (page: Page) => page.getByRole("dialog", { name: "Transitar férias de 2025" });

/**
 * Opens the year close panel. Right after opening the page, the button may not be wired up yet (in
 * CI on 16 Nov 2026 the click arrived ~0.7 s too early and was lost): clicks the button again only
 * if the panel has not opened yet.
 */
async function openPanel(page: Page) {
  await expect(async () => {
    if (!(await panel(page).isVisible())) {
      await page.getByRole("button", { name: "Transitar férias de 2025" }).click();
    }
    await expect(panel(page)).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 15_000 });
}

test("the admin closes 2025, corrects a value and saves; Ana sees the days in 2026", async ({
  page,
}) => {
  await signIn(page, email("carlos.mendes"));
  await page.goto("/pt/gestao?separador=utilizadores");
  await openPanel(page);

  const sheet = panel(page);
  await expect(sheet.getByRole("rowheader")).toHaveText([
    /^Ana Ribeiro/,
    /^Marta Silva.*Primeiro ano na app/,
  ]);
  const ana = sheet.getByLabel("Dias de Ana Ribeiro a transitar para 2026");
  const marta = sheet.getByLabel("Dias de Marta Silva a transitar para 2026");
  // Ana has 25 left (no vacation recorded in 2025); Marta comes at 0, with the notice.
  await expect(ana).toHaveValue("25");
  await expect(marta).toHaveValue("0");

  const save = sheet.getByRole("button", { name: "Guardar" });
  await marta.fill("61");
  await expect(sheet.getByText("Indique um número inteiro de dias, de 0 a 60.")).toBeVisible();
  await expect(save).toBeDisabled();
  await marta.fill("2");
  await ana.fill("7");
  await save.click();
  await expect(toasts(page)).toContainText("Férias de 2025 transitadas");
  await expect(toasts(page)).toContainText("2 pessoas: os dias contam no saldo de 2026.");
  await expect(sheet).toBeHidden();

  // After reloading the page, the values are the ones saved in the database.
  await page.reload();
  await openPanel(page);
  await expect(sheet.getByText(/^Já transitado/)).toBeVisible();
  await expect(ana).toHaveValue("7");
  await expect(marta).toHaveValue("2");
  await page.keyboard.press("Escape");
  await signOut(page);

  // Ana: 25 + 7 carried over − 18 approved − 4 pending = 10 (6 before, with 3).
  await signIn(page, email("ana.ribeiro"));
  await expect(page.getByTestId("vacation-balance")).toHaveText(
    "10 dias disponíveis · 4 em aprovação",
  );
});

test("the PM does not see the year close", async ({ page }) => {
  await signIn(page, email("pedro.matos"));
  await page.goto("/pt/gestao?separador=utilizadores");
  await expect(tabs(page).getByRole("link")).toHaveText(["Projetos e fases"]);
  await expect(page.getByRole("button", { name: /^Transitar férias/ })).toHaveCount(0);
});
