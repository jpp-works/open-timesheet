import { expect, test, type Page } from "@playwright/test";
import { SHELL_DOMAINS } from "./constants";
import { signIn, signOut } from "./helpers";

// Quick notices (Main.dc.html): bottom right corner, four types, at most 3.
test.describe.configure({ mode: "serial" });
const email = (name: string) => `${name}@${SHELL_DOMAINS.toasts}`;
const toasts = (page: Page) => page.getByRole("region", { name: /^Avisos|^Alerts/ }).locator("li");

test("Sessão iniciada on signing in and Sessão terminada on signing out", async ({ page }) => {
  await signIn(page, email("carlos.mendes"));
  const toast = toasts(page).filter({ hasText: "Sessão iniciada" });
  await expect(toast).toContainText("Olá, Carlos.");

  // In the bottom right corner, 24 px from the edges (after it finishes rising).
  const viewport = page.viewportSize()!;
  await expect(async () => {
    const box = (await toast.boundingBox())!;
    expect(Math.round(viewport.width - (box.x + box.width))).toBe(24);
    expect(Math.round(viewport.height - (box.y + box.height))).toBe(24);
  }).toPass({ timeout: 2_000 });

  await toast.getByRole("button", { name: "Fechar aviso" }).click();
  await expect(toast).toHaveCount(0);

  // In a narrow window the notice stays inside the screen.
  await page.setViewportSize({ width: 360, height: 800 });
  await signOut(page);
  const signedOut = toasts(page).filter({ hasText: "Sessão terminada" });
  await expect(signedOut).toBeVisible();
  const narrow = (await signedOut.boundingBox())!;
  expect(narrow.x).toBeGreaterThanOrEqual(0);
  expect(narrow.x + narrow.width).toBeLessThanOrEqual(360);
});

test("the avatar menu confirms what is changed; at most 3 notices", async ({ page }) => {
  await signIn(page, email("marta.silva"));
  await toasts(page).getByRole("button", { name: "Fechar aviso" }).click();

  await page.getByRole("button", { name: /^Menu do perfil de / }).click();
  const emails = page.getByRole("switch", { name: "Emails de notificação" });
  await emails.click();
  await expect(toasts(page).filter({ hasText: "Emails de notificação desligados" })).toContainText(
    "Continua a receber as notificações na app.",
  );
  await emails.click();
  await expect(toasts(page).filter({ hasText: "Emails de notificação ligados" })).toBeVisible();
  // Four notices in a row: only the 3 most recent stay in view.
  for (let i = 0; i < 2; i++) {
    await emails.click();
    await expect(emails).toBeEnabled();
  }
  const visible = toasts(page).and(page.locator('[data-visible="true"]'));
  await expect(visible).toHaveCount(3);

  // Switching language confirms in the new language already.
  await page.getByRole("group", { name: "Idioma" }).getByRole("button", { name: "EN" }).click();
  await expect(page).toHaveURL(/\/en\/hours$/);
  await expect(toasts(page).filter({ hasText: "Language changed to English" })).toBeVisible();
  await page.getByRole("button", { name: /^Profile menu for / }).click();
  await page.getByRole("group", { name: "Language" }).getByRole("button", { name: "PT" }).click();
  await expect(page).toHaveURL(/\/pt\/horas$/);
  await expect(toasts(page).filter({ hasText: "Idioma alterado para português" })).toBeVisible();
});

test("one panel open at a time", async ({ page }) => {
  await signIn(page, email("joao.teixeira"));
  await page.getByRole("button", { name: /^Menu do perfil de / }).click();
  await expect(page.getByRole("dialog", { name: /^Menu do perfil de / })).toBeVisible();
  await page.getByRole("button", { name: /^Notificações/ }).click();
  await expect(page.getByRole("dialog", { name: "Notificações" })).toBeVisible();
  await expect(page.getByRole("dialog", { name: /^Menu do perfil de / })).toHaveCount(0);
});
