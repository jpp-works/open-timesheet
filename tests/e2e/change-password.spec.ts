import { expect, test } from "@playwright/test";
import { SHELL_DOMAINS } from "./constants";
import { PASSWORD, formError, signIn, signOut } from "./helpers";

// Changing the password from the avatar menu (side panel).
const email = `rui.costa@${SHELL_DOMAINS.password}`;
const NEW_PASSWORD = "RuiNova2026!";

test("change password: wrong current one, then the right one, and sign in with the new one", async ({
  page,
  browser,
}) => {
  // Another session of the same person, on another "computer": it ends when the password changes.
  const other = await browser.newPage();
  await signIn(other, email);
  await signIn(page, email);
  const avatar = page.getByRole("button", { name: /^Menu do perfil de / });
  await avatar.click();
  await page.getByRole("button", { name: "Alterar password" }).click();

  const sheet = page.getByRole("dialog", { name: "Alterar password" });
  await expect(sheet).toBeVisible();
  await expect(page.getByRole("dialog", { name: /^Menu do perfil de / })).toHaveCount(0);
  // Focus goes to the first field; Esc closes and returns it to the avatar.
  await expect(sheet.getByLabel("Password atual")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(avatar).toBeFocused();

  await avatar.click();
  await page.getByRole("button", { name: "Alterar password" }).click();
  await expect(sheet.getByRole("listitem").filter({ hasText: "8 caracteres" })).toHaveClass(
    /text-muted-foreground/,
  );
  await sheet.getByLabel("Password atual").fill("NaoEEsta123");
  await sheet.getByLabel("Nova password").fill(NEW_PASSWORD);
  await sheet.getByLabel("Confirmar password").fill(NEW_PASSWORD);
  await expect(sheet.getByRole("listitem").filter({ hasText: "8 caracteres" })).toHaveClass(
    /text-success/,
  );
  await sheet.getByRole("button", { name: "Guardar password" }).click();
  await expect(formError(page)).toHaveText("A password atual não está correta.");
  await expect(sheet.getByLabel("Password atual")).toBeFocused();

  await sheet.getByLabel("Password atual").fill(PASSWORD);
  await sheet.getByRole("button", { name: "Guardar password" }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByRole("region", { name: "Avisos" })).toContainText("Password alterada");
  await expect(avatar).toBeFocused();

  // This session goes on; the other one ended.
  await page.reload();
  await expect(page).toHaveURL(/\/pt\/horas$/);
  await other.reload();
  await expect(other).toHaveURL(/\/pt\/entrar$/);
  await other.close();

  await signOut(page);
  await signIn(page, email, { password: NEW_PASSWORD });
  await expect(page).toHaveURL(/\/pt\/horas$/);
});

test("the panel validates before sending and fits at 360 px", async ({ page }) => {
  await signIn(page, `joao.teixeira@${SHELL_DOMAINS.password}`);
  await page.setViewportSize({ width: 360, height: 800 });
  await page.getByRole("button", { name: /^Menu do perfil de / }).click();
  await page.getByRole("button", { name: "Alterar password" }).click();
  const sheet = page.getByRole("dialog", { name: "Alterar password" });
  await sheet.getByRole("button", { name: "Guardar password" }).click();
  await expect(sheet).toContainText("Indique a password atual.");
  await expect(sheet).toContainText("A password tem de ter pelo menos 8 caracteres.");

  await expect(sheet).toHaveCSS("opacity", "1");
  const box = (await sheet.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(360);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.screenshot({ path: "test-results/change-password.png" });

  await sheet.getByRole("button", { name: "Cancelar" }).click();
  await expect(sheet).toBeHidden();
});
