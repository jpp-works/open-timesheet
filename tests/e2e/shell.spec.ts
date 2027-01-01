import { expect, test, type Page } from "@playwright/test";
import { SHELL_DEVELOPER, SHELL_DOMAINS } from "./constants";
import { measure, signIn } from "./helpers";

// Phase 3 acceptance: the shared structure as in Main.dc.html (and Aprovacoes.dc.html for the tabs,
// Developer.dc.html for the developer bar), with the durations of section 9 of DESIGN.md.
const email = (name: string) => `${name}@${SHELL_DOMAINS.shell}`;
const nav = (page: Page) => page.getByRole("navigation", { name: "Principal" });

/** Duration (in ms) of the entry or exit animation of the first element that has one. */
const animationMs = (page: Page, selector: string) =>
  page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    return Math.round(parseFloat(getComputedStyle(el).animationDuration) * 1000);
  }, selector);

test.describe("tabs per role", () => {
  test("user: a single screen, without tabs", async ({ page }) => {
    await signIn(page, email("ana.ribeiro"));
    await expect(page).toHaveURL(/\/pt\/horas$/);
    await expect(nav(page)).toHaveCount(0);
    await expect(page.locator("header")).toContainText("Engenharia Exemplo, Lda.");
  });

  test("PM and admin: Hours and vacation, Approvals, Dashboard and Management", async ({
    browser,
  }) => {
    for (const person of ["pedro.matos", "carlos.mendes"]) {
      const page = await browser.newPage();
      await signIn(page, email(person));
      await expect(nav(page).getByRole("link")).toHaveText([
        "Horas e férias",
        /^Aprovações/, // with the counter of requests to handle
        "Dashboard",
        "Gestão",
      ]);
      await expect(nav(page).getByRole("link", { name: "Horas e férias" })).toHaveAttribute(
        "aria-current",
        "page",
      );
      await nav(page).getByRole("link", { name: "Gestão" }).click();
      await expect(page).toHaveURL(/\/pt\/gestao$/);
      await expect(nav(page).getByRole("link", { name: "Gestão" })).toHaveAttribute(
        "aria-current",
        "page",
      );
      await page.close();
    }
  });

  test("developer: simplified bar, without bell or tabs", async ({ page }) => {
    await signIn(page, SHELL_DEVELOPER);
    await expect(page).toHaveURL(/\/pt\/developer$/);
    const header = page.locator("header");
    await expect(header).toContainText("Timesheet");
    await expect(header).toContainText("Developer");
    await expect(page.getByRole("button", { name: /^Notificações/ })).toHaveCount(0);
    await expect(nav(page)).toHaveCount(0);
    await page.getByRole("button", { name: /^Menu do perfil de / }).click();
    await expect(page.getByRole("switch", { name: "Emails de notificação" })).toHaveCount(0);
  });
});

test("sizes and keyboard as in the prototype", async ({ page }) => {
  await signIn(page, email("sofia.almeida"));
  const header = page.locator("header:visible");
  const bell = page.getByRole("button", { name: /^Notificações/ });
  const avatar = page.getByRole("button", { name: /^Menu do perfil de / });
  await expect(avatar).toBeVisible();

  // Bar as in the prototype: 40 px bell + 12 px margin above and below + 1 px outline (min-height
  // 64 px). Bell and avatar on 40 px targets; 32 px avatar.
  expect((await header.boundingBox())!.height).toBe(65);
  expect(await bell.boundingBox()).toMatchObject({ width: 40, height: 40 });
  expect(await avatar.boundingBox()).toMatchObject({ width: 40, height: 40 });
  expect(await avatar.locator("span").first().boundingBox()).toMatchObject({
    width: 32,
    height: 32,
  });

  // Everything can be reached with Tab, in this order: tabs, bell, avatar.
  const order = [
    nav(page).getByRole("link", { name: "Horas e férias" }),
    nav(page).getByRole("link", { name: "Aprovações" }),
    nav(page).getByRole("link", { name: "Dashboard" }),
    nav(page).getByRole("link", { name: "Gestão" }),
    bell,
    avatar,
  ];
  await page.goto("/pt/horas");
  await expect(avatar).toBeVisible();
  for (const target of order) {
    await page.keyboard.press("Tab");
    await expect(target).toBeFocused();
  }

  // The avatar menu opens with Enter and closes with Esc, returning focus.
  await page.keyboard.press("Enter");
  const menu = page.getByRole("dialog", { name: /^Menu do perfil de / });
  await expect(menu).toBeVisible();
  // After growing from 96% to 100%.
  await expect.poll(async () => (await menu.boundingBox())!.width).toBe(280);
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(avatar).toBeFocused();
});

test("durations from section 9 of DESIGN.md", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await signIn(page, email("marta.silva"));
  await page.getByRole("button", { name: "Fechar aviso" }).click();

  // Menus and popovers: enter in 180 ms (base), leave in 120 ms.
  await page.getByRole("button", { name: /^Notificações/ }).click();
  expect(await animationMs(page, '[data-slot="popover-content"][data-state="open"]')).toBe(180);
  await page.keyboard.press("Escape");
  expect(await animationMs(page, '[data-slot="popover-content"][data-state="closed"]')).toBe(120);

  // Side panel: enters in 260 ms (slow), leaves in 180 ms.
  await page.getByRole("button", { name: /^Menu do perfil de / }).click();
  await page.getByRole("button", { name: "Alterar password" }).click();
  expect(await animationMs(page, '[data-slot="sheet-content"][data-state="open"]')).toBe(260);
  await page.keyboard.press("Escape");
  expect(await animationMs(page, '[data-slot="sheet-content"][data-state="closed"]')).toBe(180);

  // Toasts: 400 ms to enter, 260 ms to leave (Sonner's transitions, adjusted in globals.css).
  await page.getByRole("button", { name: /^Menu do perfil de / }).click();
  await page.getByRole("switch", { name: "Emails de notificação" }).click();
  const toast = page.locator("[data-sonner-toast]").first();
  await expect(toast).toBeVisible();
  expect(await toast.evaluate((el) => getComputedStyle(el).transitionDuration)).toMatch(/^0\.4s/);
  await toast.getByRole("button", { name: "Fechar aviso" }).click();
  await expect(toast).toHaveAttribute("data-removed", "true");
  expect(await toast.evaluate((el) => getComputedStyle(el).transitionDuration)).toMatch(/^0\.26s/);
});

test("the app area does not overflow from 360 to 1920 px", async ({ page }) => {
  await signIn(page, email("joao.teixeira"));
  for (const width of [360, 540, 1280, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of ["/pt/horas"]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      const result = await measure(page);
      expect(result.overflowing, `${path} a ${width} px`).toEqual([]);
      expect(result.sideScroll, `${path} a ${width} px`).toBe(false);
      // The bell and the avatar always stay inside the bar.
      const header = (await page.locator("header:visible").boundingBox())!;
      const avatar = (await page
        .getByRole("button", { name: /^Menu do perfil de / })
        .boundingBox())!;
      expect(avatar.x + avatar.width).toBeLessThanOrEqual(header.x + header.width);
    }
  }
});

test("the PM and admin area does not overflow from 360 to 1920 px", async ({ page }) => {
  await signIn(page, email("rui.costa"));
  for (const width of [360, 540, 1280, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of ["/pt/horas", "/pt/aprovacoes", "/pt/dashboard", "/pt/gestao"]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      const result = await measure(page);
      expect(result.overflowing, `${path} a ${width} px`).toEqual([]);
      expect(result.sideScroll, `${path} a ${width} px`).toBe(false);
    }
  }
});

test("the company name fits in the bar, on one line, at 640, 1024 and 1279 px", async ({
  page,
}) => {
  await signIn(page, email("rui.costa"));
  await page.goto("/pt/horas");
  const header = page.locator("header:visible");
  const company = header.getByTestId("session-company");
  const bell = page.getByRole("button", { name: /^Notificações/ });
  const avatar = page.getByRole("button", { name: /^Menu do perfil de / });
  await expect(avatar).toBeVisible();
  // The longest name the app accepts.
  await company.evaluate((el) => (el.textContent = "Engenharia ".repeat(8).slice(0, 80)));
  for (const width of [640, 1024, 1279]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(company).toBeVisible();
    expect((await header.boundingBox())!.height, `${width} px`).toBeLessThanOrEqual(65);
    // From left to right, without touching: company, tabs (when they are in the bar), bell, avatar.
    const parts = [company, ...(width >= 768 ? [nav(page)] : []), bell, avatar];
    const boxes = await Promise.all(parts.map(async (part) => (await part.boundingBox())!));
    boxes.slice(1).forEach((box, i) => {
      expect(box.x, `${width} px, parte ${i + 1}`).toBeGreaterThanOrEqual(
        boxes[i]!.x + boxes[i]!.width,
      );
    });
  }
  // With four tabs in the bar, there is no room between md and lg.
  for (const width of [768, 1023]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(company).toBeHidden();
  }
});
