import { expect, test } from "@playwright/test";

// Demo mode (Phase 11 decisions): each visitor in a copy of their own. Each test creates one or two
// copies of the company (seconds each in CI, with the others alongside).
test.describe.configure({ timeout: 120_000 });

test("/demo opens the admin's dashboard, without signing in, in the browser's language", async ({
  browser,
}) => {
  for (const [browserLocale, expected, viewAs, signIn] of [
    ["pt-PT", "/pt/dashboard", "Ver como", "Entrar"],
    ["en-US", "/en/dashboard", "View as", "Sign in"],
  ]) {
    const context = await browser.newContext({ locale: browserLocale });
    const page = await context.newPage();
    await page.goto("/demo");
    await expect(page).toHaveURL(new RegExp(`${expected}$`), { timeout: 30_000 });
    await expect(
      page.getByRole("group", { name: viewAs }).getByRole("button", { name: "Admin" }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: signIn, exact: true })).toBeVisible();
    await context.close();
  }
});

test("each visitor has their own copy; returning visitors stay in theirs", async ({ browser }) => {
  const visitor = async () => {
    const context = await browser.newContext({ locale: "pt-PT" });
    const page = await context.newPage();
    await page.goto("/pt/demo");
    await expect(page).toHaveURL(/\/pt\/dashboard$/, { timeout: 30_000 });
    const session = (await context.cookies()).find((c) => c.name.endsWith("session_token"));
    return { context, page, session: session?.value };
  };
  const a = await visitor();
  const b = await visitor();
  expect(a.session).toBeTruthy();
  expect(a.session).not.toBe(b.session);

  // Going back to /demo with the demo open does not create another copy.
  await a.page.goto("/pt/demo");
  await expect(a.page).toHaveURL(/\/pt\/horas$/, { timeout: 30_000 });
  const again = (await a.context.cookies()).find((c) => c.name.endsWith("session_token"));
  expect(again?.value).toBe(a.session);

  await a.context.close();
  await b.context.close();
});

test("banner: View as switches person in the same copy; View tutorial; Sign in opens the sign-in", async ({
  page,
}) => {
  await page.goto("/pt/demo");
  await expect(page).toHaveURL(/\/pt\/dashboard$/, { timeout: 30_000 });
  const banner = page.getByRole("region", { name: "Demonstração" });
  await expect(banner).toContainText("Demonstração");
  const viewAs = banner.getByRole("group", { name: "Ver como" });
  await expect(viewAs.getByRole("button", { name: "Admin" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  // In place of the avatar, "Entrar"; the tutorial does not open by itself.
  await expect(page.getByRole("button", { name: /^Menu do perfil de / })).toHaveCount(0);
  await expect(page.locator(".driver-popover")).toHaveCount(0);

  await viewAs.getByRole("button", { name: "Utilizador" }).click();
  await expect(page).toHaveURL(/\/pt\/horas$/, { timeout: 30_000 });
  await expect(viewAs.getByRole("button", { name: "Utilizador" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByRole("link", { name: "Gestão" })).toHaveCount(0);

  await viewAs.getByRole("button", { name: "Project manager" }).click();
  await expect(page).toHaveURL(/\/pt\/horas$/, { timeout: 30_000 });
  await expect(viewAs.getByRole("button", { name: "Project manager" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByRole("link", { name: /^Aprovações/ })).toBeVisible();

  await banner.getByRole("button", { name: "Ver tutorial" }).click();
  await expect(page.locator(".driver-popover")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".driver-popover")).toHaveCount(0);

  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page).toHaveURL(/\/pt\/entrar$/, { timeout: 30_000 });
  await expect(page.getByRole("heading", { name: "Entrar" })).toBeVisible();
  // The visitor session ended: the app goes back to the sign-in.
  await page.goto("/pt/horas");
  await expect(page).toHaveURL(/\/pt\/entrar$/);
  // Going back no longer returns to the demo; the link on the sign-in screen opens a new visit.
  await page.getByRole("link", { name: "Ver demonstração" }).click();
  await expect(page).toHaveURL(/\/pt\/dashboard$/, { timeout: 30_000 });
  await expect(banner).toBeVisible();
});
