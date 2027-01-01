import { expect, test, type Page } from "@playwright/test";
import { openDemo, openTab, toasts, viewAs, type Role } from "./helpers";

// The widths between the phone and the big monitor: what the top bar, the access labels and the
// notices do around each breakpoint (decided on 1 Jan 2027).

const company = (page: Page) => page.getByTestId("session-company");
const resize = (page: Page, width: number) => page.setViewportSize({ width, height: 800 });

/** What is wrong with the top bar: broken into two lines, cut off or with parts on top of others. */
const barProblems = (page: Page) =>
  page.evaluate(() => {
    const header = document.querySelector("header")!;
    // The scrollbar of Windows takes 17 px, which these browsers do not show.
    if (innerWidth >= 768) header.style.marginRight = "17px";
    const tabsAtBottom = innerWidth < 768;
    const parts = [...header.querySelectorAll("a, button, img, [data-testid=session-company]")]
      .filter((el) => el.checkVisibility() && el.getClientRects().length > 0)
      .filter((el) => !(tabsAtBottom && el.closest("nav")))
      .map((el) => ({
        name: el.getAttribute("aria-label") ?? el.textContent!.slice(0, 20),
        box: el.getBoundingClientRect(),
      }));
    const problems: string[] = [];
    if (header.getBoundingClientRect().height > 65.5)
      problems.push("a barra partiu em duas linhas");
    parts.forEach(({ name, box }, i) => {
      if (box.right > document.documentElement.clientWidth) problems.push(`${name} sai da janela`);
      const next = parts[i + 1];
      if (next && next.box.left < box.right - 0.5) problems.push(`${name} toca em ${next.name}`);
    });
    return problems;
  });

for (const width of [320, 768, 1024, 1280, 1920]) {
  test(`the Project manager label stays on one line, inside its box, at ${width} px`, async ({
    page,
  }) => {
    await openDemo(page);
    await openTab(page, "Gestão");
    await resize(page, width);
    const labels = page.locator('td[data-label="Acesso"] > span', { hasText: "Project manager" });
    await expect(labels).toHaveCount(3);
    for (const label of await labels.all()) {
      const { box, text, lines } = await label.evaluate((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        const cell = el.closest("td")!.getBoundingClientRect();
        const outer = el.getBoundingClientRect();
        const inner = range.getBoundingClientRect();
        return {
          box: outer.left >= cell.left - 0.5 && outer.right <= cell.right + 0.5,
          text:
            inner.left >= outer.left &&
            inner.right <= outer.right &&
            inner.top >= outer.top &&
            inner.bottom <= outer.bottom,
          lines: range.getClientRects().length,
        };
      });
      expect({ box, text, lines }).toEqual({ box: true, text: true, lines: 1 });
    }
    // The page itself does not slide. From 1024 px the whole table fits in its box (at 768 px it
    // slides inside it).
    expect(
      await page.evaluate(() => {
        const root = document.documentElement;
        return root.scrollWidth - root.clientWidth;
      }),
    ).toBe(0);
    if (width >= 1024) {
      expect(
        await page.locator("table").evaluate((table) => {
          const box = table.parentElement!;
          return box.scrollWidth - box.clientWidth;
        }),
      ).toBe(0);
    }
  });
}

// Where the company shows: only the user has no tabs; the project manager and the admin have four.
const SHOWN: Record<"tabs" | "noTabs", Record<number, boolean>> = {
  noTabs: {
    639: false,
    640: true,
    767: true,
    768: true,
    1023: true,
    1024: true,
    1279: true,
    1280: true,
  },
  tabs: {
    639: false,
    640: true,
    767: true,
    768: false,
    1023: false,
    1024: true,
    1279: true,
    1280: true,
  },
};

for (const role of ["Utilizador", "Project manager", "Admin"] as Role[]) {
  test(`the company shows where it fits, for ${role}`, async ({ page }) => {
    await openDemo(page);
    if (role !== "Admin") await viewAs(page, role); // The demo opens as the admin.
    for (const [width, shown] of Object.entries(SHOWN[role === "Utilizador" ? "noTabs" : "tabs"])) {
      await resize(page, Number(width));
      await expect(company(page), `${width} px`).toBeVisible({ visible: shown });
    }
  });
}

for (const language of ["PT", "EN"]) {
  for (const role of ["Utilizador", "Admin"] as Role[]) {
    test(`the top bar stays on one line with a long company name, for ${role} in ${language}`, async ({
      page,
    }) => {
      await openDemo(page);
      if (role !== "Admin") await viewAs(page, role); // The demo opens as the admin.
      if (language === "EN") {
        await page.getByRole("button", { name: "EN", exact: true }).click();
        await expect(page).toHaveURL(/\/en\//);
      }
      // The longest name the app accepts.
      await company(page).evaluate((el) => (el.textContent = "Engenharia ".repeat(8).slice(0, 80)));
      const withoutTabs = role === "Utilizador" ? [768, 900, 1023] : [];
      for (const width of [640, 767, ...withoutTabs, 1024, 1100, 1279, 1280, 1440]) {
        await resize(page, width);
        await expect(company(page)).toBeVisible();
        expect(await barProblems(page), `${width} px`).toEqual([]);
        // Only the tabs take room from the name.
        const limit = role === "Admin" && width >= 1024 && width < 1280 ? 112 : 224;
        const { width: taken } = (await company(page).boundingBox())!;
        expect(Math.round(taken), `${width} px`).toBe(limit);
      }
    });
  }
}

test("the notices never cover the tabs at the bottom", async ({ page }) => {
  await openDemo(page);
  await openTab(page, "Aprovações");
  await resize(page, 700);
  await page.getByRole("button", { name: "Aprovar semana" }).first().click();
  const notice = toasts(page).locator("[data-sonner-toast]").first();
  await expect(notice).toBeVisible();
  // With the mouse on top, the notice stays; it moves with the window, and the mouse follows it.
  await notice.hover();
  const tabs = page.getByRole("navigation", { name: "Principal" });
  for (const width of [601, 700, 767]) {
    await resize(page, width);
    await notice.hover();
    await expect
      .poll(async () => {
        const box = (await notice.boundingBox())!;
        return (await tabs.boundingBox())!.y - (box.y + box.height);
      }, `${width} px`)
      .toBeGreaterThanOrEqual(8);
  }
  for (const width of [768, 1280]) {
    await resize(page, width);
    await notice.hover();
    await expect
      .poll(async () => {
        const box = (await notice.boundingBox())!;
        return Math.round(800 - (box.y + box.height));
      }, `${width} px`)
      .toBe(24);
  }
});
