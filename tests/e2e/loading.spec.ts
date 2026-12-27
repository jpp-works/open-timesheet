import { expect, test } from "@playwright/test";
import { SHELL_DOMAINS } from "./constants";
import { signIn } from "./helpers";

// Loading (DESIGN.md 9.3): nothing for the first 300 ms; then, skeletons and the 2 px bar.
const email = (name: string) => `${name}@${SHELL_DOMAINS.loading}`;

test("the navigation bar only appears if the page takes more than 300 ms", async ({ page }) => {
  // The Approvals page (including its preload) takes 4 s to arrive from the server.
  await page.route(/\/pt\/aprovacoes/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 4_000));
    await route.continue().catch(() => {});
  });
  await signIn(page, email("carlos.mendes"));
  await expect(page).toHaveURL(/\/pt\/horas$/);
  const bar = page.locator('[data-slot="navigation-progress"]');
  // The real bar (the skeleton is also a <header>): waits for the avatar.
  await expect(page.getByRole("button", { name: /^Menu do perfil de / })).toBeVisible();
  const topBar = page.locator("header:visible");
  const before = await topBar.boundingBox();

  await page.getByRole("link", { name: "Aprovações" }).click();
  await expect(bar).toHaveCount(1);
  // Still invisible for the first 300 ms...
  expect(Number(await bar.evaluate((el) => getComputedStyle(el).opacity))).toBe(0);
  // ...and then visible, 2 px high.
  await expect(bar).toHaveCSS("opacity", "1");
  await expect(bar).toHaveCSS("height", "2px");
  // The top bar does not move while waiting.
  expect(await topBar.boundingBox()).toEqual(before);

  await expect(page).toHaveURL(/\/pt\/aprovacoes$/, { timeout: 10_000 });
  await expect(page.getByRole("heading", { name: "Aprovações" })).toBeVisible();
  await expect(bar).toHaveCount(0);
});

test("a quick navigation does not show the bar", async ({ page }) => {
  await signIn(page, email("pedro.matos"));
  await page.evaluate(() => {
    const w = window as unknown as { seen: boolean };
    w.seen = false;
    new MutationObserver(() => {
      const bar = document.querySelector('[data-slot="navigation-progress"]');
      if (bar && getComputedStyle(bar).opacity !== "0") w.seen = true;
    }).observe(document.body, { childList: true, subtree: true, attributes: true });
  });
  await page.getByRole("link", { name: "Dashboard" }).click();
  await expect(page).toHaveURL(/\/pt\/dashboard$/);
  await expect(page.getByRole("heading", { name: "Os meus projetos" })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { seen: boolean }).seen)).toBe(false);
});

test("the skeletons only appear at 300 ms", async ({ page }) => {
  await page.goto("/pt/entrar");
  const opacityAt = (ms: number) =>
    page.evaluate(async (wait) => {
      const el = document.createElement("div");
      el.dataset.slot = "skeleton";
      el.className = "animate-skeleton h-4 w-10";
      document.body.append(el);
      await new Promise((resolve) => setTimeout(resolve, wait));
      const opacity = Number(getComputedStyle(el).opacity);
      el.remove();
      return opacity;
    }, ms);
  expect(await opacityAt(100)).toBe(0);
  expect(await opacityAt(600)).toBe(1);
});
