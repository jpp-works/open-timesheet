import { expect, test } from "@playwright/test";
import { SHELL_DOMAINS } from "./constants";
import { signIn } from "./helpers";

// Bell and notification centre (Main.dc.html), with the seed data, in a copy of the sample company
// just for these tests.
test.describe.configure({ mode: "serial" });
const email = (name: string) => `${name}@${SHELL_DOMAINS.notifications}`;

test("Ana: 1 unread, highlighted; mark all as read is saved", async ({ page }) => {
  await signIn(page, email("ana.ribeiro"));
  const bell = page.getByRole("button", { name: "Notificações, 1 por ler" });
  await expect(bell).toBeVisible();
  await expect(page.getByTestId("unread-dot")).toBeVisible();

  await bell.click();
  const panel = page.getByRole("dialog", { name: "Notificações" });
  await expect(panel.getByRole("listitem")).toHaveCount(4);
  const unread = panel.locator("button[data-unread]");
  await expect(unread).toHaveCount(1);
  await expect(unread).toContainText("Pedro Matos rejeitou 1 linha da semana 47");
  await expect(unread).toContainText("“As horas de dia 18");
  await expect(panel).toContainText("Férias de 4 dez aprovadas por Carlos Mendes");

  // Focus stays on the panel; Tab reaches "Marcar todas como lidas".
  await expect(panel).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(panel.getByRole("button", { name: "Marcar todas como lidas" })).toBeFocused();

  // Esc closes and returns focus to the bell.
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(bell).toBeFocused();

  await bell.click();
  await panel.getByRole("button", { name: "Marcar todas como lidas" }).click();
  await expect(panel.locator("button[data-unread]")).toHaveCount(0);
  await expect(panel.getByRole("button", { name: "Marcar todas como lidas" })).toBeDisabled();
  await expect(page.getByTestId("unread-dot")).toBeHidden();

  await page.reload();
  await expect(page.getByRole("button", { name: "Notificações", exact: true })).toBeVisible();
  await expect(page.getByTestId("unread-dot")).toBeHidden();

  // A decision opens the grid on the week of the record.
  await page.getByRole("button", { name: "Notificações", exact: true }).click();
  await panel.getByRole("button", { name: /rejeitou 1 linha da semana 47/ }).click();
  await expect(page).toHaveURL(/\/pt\/horas\?semana=2026-W47$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Semana 47");
});

test("Pedro: clicking a request marks it as read and opens Approvals", async ({ page }) => {
  await signIn(page, email("pedro.matos"));
  await page.getByRole("button", { name: "Notificações, 3 por ler" }).click();
  const panel = page.getByRole("dialog", { name: "Notificações" });
  await panel.getByRole("button", { name: /Ana Ribeiro submeteu a semana 49/ }).click();

  await expect(page).toHaveURL(/\/pt\/aprovacoes$/);
  await expect(panel).toBeHidden();
  const bell = page.getByRole("button", { name: "Notificações, 2 por ler" });
  await expect(bell).toBeVisible();

  await page.reload();
  await expect(bell).toBeVisible();
});

test("the panel fits in the window from 360 to 1920 px", async ({ page }) => {
  await signIn(page, email("sofia.almeida"));
  const panel = page.getByRole("dialog", { name: "Notificações" });
  for (const width of [360, 540, 1280, 1920]) {
    await page.setViewportSize({ width, height: 800 });
    await page.getByRole("button", { name: /^Notificações/ }).click();
    // Waits for the end of the entry animation.
    await expect(panel).toHaveCSS("opacity", "1");
    const box = (await panel.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    const sideScroll = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(sideScroll).toBe(false);
    await page.screenshot({ path: `test-results/notifications-${width}.png` });
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
  }
});
