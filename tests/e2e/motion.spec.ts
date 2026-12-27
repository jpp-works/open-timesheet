import { expect, test } from "@playwright/test";
import { SHELL_DOMAINS } from "./constants";
import { signIn } from "./helpers";

// Motion (DESIGN.md 9; Phase 9 decisions), in a separate copy of the sample company.
test.describe.configure({ mode: "serial" });
const email = (name: string) => `${name}@${SHELL_DOMAINS.motion}`;
const quick = (value: string) => Number.parseFloat(value) < 0.001;

test("buttons: scale on press, focus ring without animation and fixed width while waiting", async ({
  page,
}) => {
  await signIn(page, email("carlos.mendes"));
  await page.goto("/pt/gestao?separador=definicoes");
  const save = page.getByRole("button", { name: "Guardar definições" });
  const style = await save.evaluate((el) => {
    const c = getComputedStyle(el);
    return { property: c.transitionProperty, duration: c.transitionDuration };
  });
  expect(style.property).not.toContain("all");
  expect(style.property).not.toContain("box-shadow");
  expect(style.duration).toContain("0.12s");
  expect(await save.getAttribute("class")).toContain("active:not-aria-[haspopup]:scale-[0.98]");

  // While waiting, the label changes but the width does not.
  await page.getByLabel("Nome da empresa").fill("Engenharia Exemplo, S.A.");
  const before = (await save.boundingBox())!.width;
  await page.route("**/gestao**", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 600));
    await route.continue();
  });
  await save.click();
  const waiting = page.getByRole("button", { name: "A guardar…" });
  await expect(waiting).toBeVisible();
  expect(Math.abs((await waiting.boundingBox())!.width - before)).toBeLessThan(1);
  await expect(page.getByRole("region", { name: "Avisos" })).toContainText("Definições guardadas");
});

test("tabs with cross-fade; with reduced motion, everything is instant", async ({
  page,
  browser,
}) => {
  await signIn(page, email("carlos.mendes"));
  await page.goto("/pt/aprovacoes");
  await page.getByRole("tab", { name: /^Desbloqueios/ }).click();
  const panel = page.getByRole("tabpanel");
  expect(await panel.evaluate((el) => getComputedStyle(el).animationName)).toBe("enter");
  expect(await panel.evaluate((el) => getComputedStyle(el).animationDuration)).toBe("0.18s");

  const calm = await browser.newContext({ reducedMotion: "reduce" });
  const still = await calm.newPage();
  await signIn(still, email("pedro.matos"));
  await still.goto("/pt/aprovacoes");
  await still.getByRole("tab", { name: /^Desbloqueios/ }).click();
  expect(
    quick(
      await still.getByRole("tabpanel").evaluate((el) => getComputedStyle(el).animationDuration),
    ),
  ).toBe(true);
  const avatar = still.getByRole("button", { name: /^Menu do perfil de / });
  expect(quick(await avatar.evaluate((el) => getComputedStyle(el).transitionDuration))).toBe(true);
  // The side panel opens without sliding.
  await avatar.click();
  await still.getByRole("button", { name: "Alterar password" }).click();
  const sheet = still.getByRole("dialog", { name: "Alterar password" });
  await expect(sheet).toBeVisible();
  expect(quick(await sheet.evaluate((el) => getComputedStyle(el).animationDuration))).toBe(true);
  await calm.close();
});
