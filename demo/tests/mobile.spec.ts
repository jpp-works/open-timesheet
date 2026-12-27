import { expect, test, type Page } from "@playwright/test";
import { goToWeek, kpi, openDemo, openTab, toasts, viewAs } from "./helpers";

// The demo on phones (decided on 23 Dec 2026): the same screens, with the geometry adapted below
// 768 px.
test.use({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });

/** What sticks out of the window sideways (not counting what scrolls inside its own box). */
const sideways = (page: Page) =>
  page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const scrolls = (el: Element | null): boolean =>
      el !== null &&
      (/auto|scroll|hidden|clip/.test(getComputedStyle(el).overflowX) || scrolls(el.parentElement));
    const out = [...document.querySelectorAll("body *")]
      .filter((el) => {
        const box = el.getBoundingClientRect();
        return box.width > 0 && box.right > width + 1 && !scrolls(el.parentElement);
      })
      .map((el) => `${el.tagName} ${el.textContent?.slice(0, 30)}`);
    return document.documentElement.scrollWidth > width ? ["a página desliza", ...out] : out;
  });

/** Tables that still force sideways scrolling (the chart's is for screen readers only). */
const wideTables = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("table")]
      .filter((table) => !table.closest(".sr-only"))
      .filter((table) => table.scrollWidth > table.parentElement!.clientWidth + 1)
      .map((table) => table.textContent?.slice(0, 40)),
  );

const managementTabs = ["Projetos e fases", "Calendário e ausências", "Definições"];

for (const width of [360, 375, 430]) {
  test(`no screen overflows sideways at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 812 });
    await openDemo(page);
    const check = async (screen: string) => {
      await expect(page.locator('[data-slot="skeleton"]')).toHaveCount(0);
      expect(await sideways(page), screen).toEqual([]);
      expect(await wideTables(page), screen).toEqual([]);
    };
    await check("empresa");
    await page.getByRole("link", { name: "Ponte pedonal do Freixo" }).first().click();
    await expect(page.getByTestId("cost-chart")).toBeVisible();
    await check("projeto");
    await page.getByRole("button", { name: "Ana Ribeiro" }).click();
    await expect(page.getByRole("dialog", { name: "Ana Ribeiro" })).toBeVisible();
    await check("ficha da Ana");
    await page.keyboard.press("Escape");
    await openTab(page, "Horas");
    await check("horas");
    await openTab(page, "Aprovações");
    await check("aprovações");
    await openTab(page, "Gestão");
    await check("utilizadores");
    await page.getByRole("button", { name: "Editar Ana Ribeiro" }).click();
    await expect(page.getByRole("dialog", { name: "Editar utilizador" })).toBeVisible();
    await check("editar utilizador");
    await page.keyboard.press("Escape");
    for (const name of managementTabs) {
      const tab = page
        .getByRole("navigation", { name: "Área de gestão" })
        .getByRole("link", { name });
      await tab.click();
      await expect(tab).toHaveAttribute("aria-current", "page");
      await check(name);
    }
  });
}

test("the week shows one day at a time, and each day's hours count towards the total", async ({
  page,
}) => {
  await openDemo(page);
  await viewAs(page, "Utilizador");
  const days = page.getByRole("group", { name: "Dia da semana" });
  // Today is Thursday, 3 December.
  await expect(days.getByRole("button", { name: /^Qui\s?3/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await goToWeek(page, 50);
  await page.getByRole("button", { name: "Copiar semana anterior" }).click();
  const cell = (day: string) =>
    page.getByLabel(`Ponte pedonal do Freixo · Projeto de execução, ${day}, horas`);
  await expect(cell("Seg 7")).toBeVisible();
  await expect(cell("Qua 9")).toBeHidden();
  await cell("Seg 7").fill("8");
  for (const day of ["Qua 9", "Qui 10", "Sex 11"]) {
    await days.getByRole("button", { name: new RegExp(day.replace(" ", "\\s?")) }).click();
    await cell(day).fill("8");
  }
  await expect(cell("Seg 7")).toBeHidden();
  await expect(days.getByRole("button", { name: /^Seg/ })).toContainText("8 h");
  await expect(page.getByText("40 / 40 h")).toBeVisible();
  await page.getByRole("button", { name: "Submeter semana" }).click();
  await expect(toasts(page)).toContainText("Semana 50 submetida");
});

test("approving, opening a project and choosing another one in Management", async ({ page }) => {
  await openDemo(page);
  await openTab(page, "Aprovações");
  const marta = page.getByRole("region", { name: /^Marta Silva, Semana 48/ });
  await expect(marta.getByRole("button", { name: /^Rejeitar a linha/ }).first()).toBeInViewport();
  await marta.getByRole("button", { name: "Aprovar semana" }).click();
  await expect(toasts(page)).toContainText("Semana 48 de Marta Silva.");
  await openTab(page, "Dashboard");
  await expect(kpi(page, "kpi-value")).toContainText("168 400 €");

  await openTab(page, "Gestão");
  await page.getByRole("link", { name: "Projetos e fases" }).click();
  await page.getByRole("link", { name: /Edifício Boavista 1280/ }).click();
  await expect(
    page.getByRole("region", { name: "Dados do projeto" }).getByRole("heading", { level: 2 }),
  ).toHaveText("Edifício Boavista 1280");
  // The change is visible at once, without looking further down.
  await expect(page.getByRole("region", { name: "Dados do projeto" })).toBeInViewport();
});

test("vacation: past months stay collapsed and are shown with a button", async ({ page }) => {
  await openDemo(page);
  await viewAs(page, "Utilizador");
  await expect(page.getByRole("heading", { name: "Dezembro" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Janeiro" })).toBeHidden();
  await page.getByRole("button", { name: "Mostrar os meses anteriores" }).click();
  await expect(page.getByRole("heading", { name: "Janeiro" })).toBeVisible();
});

test("a refused value stays visible when changing day, with the reason", async ({ page }) => {
  await openDemo(page);
  await viewAs(page, "Utilizador");
  await goToWeek(page, 50);
  await page.getByRole("button", { name: "Copiar semana anterior" }).click();
  const days = page.getByRole("group", { name: "Dia da semana" });
  const monday = days.getByRole("button", { name: /^Seg/ });
  await page.getByLabel("Ponte pedonal do Freixo · Projeto de execução, Seg 7, horas").fill("20");
  const reason = page.locator("p").filter({ hasText: /máximo/ });
  await expect(reason).toBeVisible();
  await days.getByRole("button", { name: /^Qua/ }).click();
  await expect(reason).toHaveCount(0);
  await expect(monday).toContainText(/máximo/);
  await monday.click();
  await expect(reason).toBeVisible();
});

test("buttons at least 40 px on each side; fields that do not zoom the page", async ({ page }) => {
  await openDemo(page);
  const small: string[] = [];
  const measure = async (screen: string) =>
    small.push(
      ...(
        await page.evaluate(() =>
          [...document.querySelectorAll("button, nav a, input:not([type=file])")]
            .filter((el) => el.checkVisibility() && el.getClientRects().length > 0)
            .filter(
              (el) =>
                !el.matches(
                  '[data-variant="link"], [role=switch], [role=checkbox], [role=radio]',
                ) && !el.closest("[aria-hidden=true], .sr-only"),
            )
            .filter((el) => {
              const box = el.getBoundingClientRect();
              if (el.tagName === "INPUT")
                return box.height < 35.5 || parseFloat(getComputedStyle(el).fontSize) < 16;
              // The 7 days of the week share the screen width.
              return box.height < 39.5 || box.width < 37;
            })
            .map((el) => {
              const { width, height } = el.getBoundingClientRect();
              const name = el.getAttribute("aria-label") ?? el.textContent;
              return `${name} ${Math.round(width)}×${Math.round(height)}`;
            }),
        )
      ).map((text) => `${screen}: ${text}`),
    );
  for (const name of ["Horas", "Aprovações", "Dashboard", "Gestão"] as const) {
    await openTab(page, name);
    await measure(name);
  }
  for (const name of managementTabs) {
    const tab = page
      .getByRole("navigation", { name: "Área de gestão" })
      .getByRole("link", { name });
    await tab.click();
    await expect(tab).toHaveAttribute("aria-current", "page");
    await measure(name);
  }
  await page.getByRole("button", { name: /^Notificações/ }).click();
  await expect(page.getByRole("dialog", { name: "Notificações" })).toBeVisible();
  // The opening grows from 96% to 100%.
  await page.waitForTimeout(400);
  await measure("sino");
  expect(small).toEqual([]);
});

test("View tutorial fits on the phone from start to end", async ({ page }) => {
  await openDemo(page);
  await page.getByRole("button", { name: "Ver tutorial" }).click();
  const step = page.locator(".driver-popover.timesheet-tour");
  for (let i = 1; i <= 15; i++) {
    await expect(step).toContainText(`${i} de 15`);
    const next = step.getByRole("button", { name: i < 15 ? "Seguinte" : "Concluir" });
    await expect(next).toBeInViewport({ ratio: 1 });
    const box = (await step.boundingBox())!;
    expect(box.x, `passo ${i}`).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, `passo ${i}`).toBeLessThanOrEqual(375);
    await next.click();
  }
  await expect(step).toHaveCount(0);
});
