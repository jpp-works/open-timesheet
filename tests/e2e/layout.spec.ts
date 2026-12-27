import { expect, test } from "@playwright/test";
import { measure } from "./helpers";

// The MVP is for desktop (1280 px and up), but no window width may break a page: nothing leaves its
// card and no sideways scroll appears.
const PAGES = [
  "/pt/entrar",
  "/pt/codigo",
  "/pt/recuperar",
  "/pt/repor-password?token=qualquer",
  "/pt/repor-password?error=INVALID_TOKEN",
];
const WIDTHS = [360, 540, 1280, 1920];

for (const path of PAGES) {
  for (const width of WIDTHS) {
    test(`${path} does not overflow at ${width} px`, async ({ page, context }) => {
      // The code screen only opens in the middle of a sign-in.
      await context.addCookies([
        {
          name: "ts-code-hint",
          value: encodeURIComponent("a•••@empresa.example"),
          url: "http://localhost:3200",
        },
      ]);
      await page.setViewportSize({ width, height: 900 });
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      const result = await measure(page);
      expect(result.overflowing).toEqual([]);
      expect(result.sideScroll).toBe(false);
    });
  }
}
