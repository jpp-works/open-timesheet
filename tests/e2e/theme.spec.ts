import { expect, test } from "@playwright/test";

// Light mode only (decided on 16 Nov 2026: one thing less to maintain). DESIGN.md `background`:
// #F6F6F4, even with the system in dark mode.
const LIGHT_BG = "rgb(246, 246, 244)";

test("the app always stays light, even with the system in dark mode", async ({ browser }) => {
  for (const colorScheme of ["light", "dark"] as const) {
    const context = await browser.newContext({ colorScheme });
    const page = await context.newPage();
    await page.goto("/pt/entrar");
    await expect(page.locator("body"), colorScheme).toHaveCSS("background-color", LIGHT_BG);
    await expect(page.locator("html"), colorScheme).not.toHaveClass(/(^|\s)dark(\s|$)/);
    await context.close();
  }
});

test("switching language leaves no errors in the console", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto("/pt/entrar");
  await page.getByRole("group", { name: "Idioma" }).getByRole("button", { name: "EN" }).click();
  await expect(page).toHaveURL(/\/en\/sign-in$/);
  await page.getByRole("group", { name: "Language" }).getByRole("button", { name: "PT" }).click();
  await expect(page).toHaveURL(/\/pt\/entrar$/);
  expect(errors).toEqual([]);
});
