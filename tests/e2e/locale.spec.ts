import { expect, test } from "@playwright/test";
import { SHELL_DOMAINS } from "./constants";
import { signIn } from "./helpers";

test("the root follows the browser's language and, without a session, opens the sign-in", async ({
  browser,
}) => {
  for (const [browserLocale, expected] of [
    ["pt-PT", "/pt/entrar"],
    ["en-US", "/en/sign-in"],
  ]) {
    const context = await browser.newContext({ locale: browserLocale });
    const page = await context.newPage();
    await page.goto("/");
    await expect(page).toHaveURL(new RegExp(`${expected}$`));
    await context.close();
  }
});

test("switches from PT to EN and back, with translated URLs", async ({ page }) => {
  await page.goto("/pt/entrar");
  await expect(page.locator("html")).toHaveAttribute("lang", "pt-PT");
  await expect(page.getByRole("heading", { name: "Entrar" })).toBeVisible();

  await page.getByRole("group", { name: "Idioma" }).getByRole("button", { name: "EN" }).click();
  await expect(page).toHaveURL(/\/en\/sign-in$/);
  await expect(page.locator("html")).toHaveAttribute("lang", "en-US");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();

  await page.getByRole("group", { name: "Language" }).getByRole("button", { name: "PT" }).click();
  await expect(page).toHaveURL(/\/pt\/entrar$/);
});

test("each area only sends its own translations to the browser", async ({ page }) => {
  // The HTML includes the browser components' translations (React payload).
  await page.goto("/pt/entrar");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  let html = await page.content();
  expect(html).toContain("Esqueceu-se da password?");
  expect(html).not.toContain("email automático, não responda"); // Emails: server only
  expect(html).not.toContain("Marcar todas como lidas"); // Shell: app only

  await signIn(page, `ana.ribeiro@${SHELL_DOMAINS.loading}`);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  html = await page.content();
  expect(html).toContain("Marcar todas como lidas");
  expect(html).not.toContain("Esqueceu-se da password?"); // sign-in screen
  expect(html).not.toContain("email automático, não responda");
});

test("changing language in the avatar menu keeps the open week", async ({ page }) => {
  // 6 Nov 2026 trial: Inês was on week 43 and ended up on the current week.
  await signIn(page, `marta.silva@${SHELL_DOMAINS.loading}`);
  await page.goto("/pt/horas?semana=2026-W44");
  await expect(page.getByRole("heading", { name: "Semana 44" })).toBeVisible();
  await page.getByRole("button", { name: /^Menu do perfil de / }).click();
  await page.getByRole("group", { name: "Idioma" }).getByRole("button", { name: "EN" }).click();
  await expect(page).toHaveURL(/\/en\/hours\?semana=2026-W44$/);
  await expect(page.getByRole("heading", { name: "Week 44" })).toBeVisible();

  await page.getByRole("button", { name: /^Profile menu for / }).click();
  await page.getByRole("group", { name: "Language" }).getByRole("button", { name: "PT" }).click();
  await expect(page).toHaveURL(/\/pt\/horas\?semana=2026-W44$/);
});
