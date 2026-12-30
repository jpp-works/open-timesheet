import { expect, test } from "@playwright/test";
import { banner, goToWeek, kpi, openDemo, openTab, viewAs } from "./helpers";

// Opening, addresses, languages, "Ver como" and "Recomeçar".

test("the dashboard opens with 168 400 €, 94 100 €, 31 710 € and 3 856 €", async ({ page }) => {
  await openDemo(page);
  await expect(page).toHaveURL(/\/pt\/dashboard$/);
  await expect(kpi(page, "kpi-active")).toContainText("8");
  await expect(kpi(page, "kpi-active")).toContainText("3 dentro");
  await expect(kpi(page, "kpi-active")).toContainText("3 atenção");
  await expect(kpi(page, "kpi-active")).toContainText("2 excedidos");
  await expect(kpi(page, "kpi-value")).toContainText("168 400 €");
  await expect(kpi(page, "kpi-cost")).toContainText("94 100 €");
  await expect(kpi(page, "kpi-cost")).toContainText("+3 856 € por aprovar");
  await expect(kpi(page, "kpi-available")).toContainText("31 710 €");
});

test("the home page, /demo, /pt/demo and /en/demo open the admin's dashboard", async ({
  browser,
}) => {
  for (const [locale, path, url, title] of [
    ["pt-PT", "./", "/pt/dashboard", "Empresa"],
    ["en-US", "demo", "/en/dashboard", "Company"],
    ["en-US", "pt/demo", "/pt/dashboard", "Empresa"],
    ["pt-PT", "en/demo", "/en/dashboard", "Company"],
  ] as const) {
    const page = await browser.newPage({ locale });
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible({
      timeout: 40_000,
    });
    await expect(page).toHaveURL(new RegExp(`/open-timesheet${url}$`));
    await expect(page.getByRole("button", { name: "Admin" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await page.close();
  }
});

test("opening /pt/horas directly works", async ({ page }) => {
  await page.goto("pt/horas?semana=2026-W48");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Semana 48", {
    timeout: 40_000,
  });
});

test("/entrar and the other old addresses lead to the demo", async ({ page }) => {
  for (const path of ["pt/entrar", "pt/recuperar", "pt/developer", "entrar"]) {
    await openDemo(page, path);
    await expect(page).toHaveURL(/\/pt\/dashboard$/);
  }
});

test("an unknown address shows the error page", async ({ page }) => {
  for (const path of ["pt/nao-existe", "pt/dashboard/projetos/nao-existe"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "Esta página não existe." })).toBeVisible({
      timeout: 40_000,
    });
  }
  // The top bar is still there, and you go back to the start without reloading the page.
  await expect(banner(page)).toBeVisible();
  await page.getByRole("link", { name: "Voltar ao início" }).click();
  await expect(kpi(page, "kpi-value")).toContainText("168 400 €");
  // A malformed address too (the local server refuses it, so it comes in through the history).
  await page.evaluate(() => {
    window.history.pushState(null, "", "/open-timesheet/pt/dashboard/projetos/%E0");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  await expect(page.getByRole("heading", { name: "Esta página não existe." })).toBeVisible();
});

test("reloading a project, or opening it in another tab, shows the same project", async ({
  page,
  context,
}) => {
  await openDemo(page);
  await page.getByRole("link", { name: "Ponte pedonal do Freixo" }).first().click();
  const title = page.getByRole("heading", { level: 1, name: "Ponte pedonal do Freixo" });
  await expect(title).toBeVisible();
  await page.reload();
  await expect(title).toBeVisible({ timeout: 40_000 });
  const other = await context.newPage();
  await other.goto(page.url());
  await expect(
    other.getByRole("heading", { level: 1, name: "Ponte pedonal do Freixo" }),
  ).toBeVisible({ timeout: 40_000 });
});

test("going back to a project that person cannot see does not lose what was changed", async ({
  page,
}) => {
  await openDemo(page);
  await page
    .getByRole("link", { name: /^Estudo geotécnico/ })
    .first()
    .click();
  await expect(page.getByRole("heading", { level: 1, name: /^Estudo geotécnico/ })).toBeVisible();
  await viewAs(page, "Project manager");
  await goToWeek(page, 50);
  await page.getByRole("button", { name: "Adicionar projeto" }).click();
  await page.getByRole("button", { name: "Formação Atividade interna" }).click();
  await page.getByLabel("Formação, Seg 7, horas").fill("3");
  await expect(page.getByTestId("save-status")).toHaveText("Guardado");
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Semana 49");
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Esta página não existe." })).toBeVisible();
  await openTab(page, "Horas");
  await goToWeek(page, 50);
  await expect(page.getByLabel("Formação, Seg 7, horas")).toHaveValue("3");
});

test("an address in the other language opens the right screen", async ({ page }) => {
  await page.goto("pt/hours?semana=2026-W48");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Semana 48", {
    timeout: 40_000,
  });
  await expect(page).toHaveURL(/\/pt\/horas\?semana=2026-W48$/);
});

test("View as switches between User, PM and Admin and shows only each one's tabs", async ({
  page,
}) => {
  await openDemo(page);
  const tabs = page.getByRole("navigation", { name: "Principal" }).getByRole("link");
  await expect(tabs).toHaveText([/^Horas/, /^Aprovações/, /^Dashboard/, /^Gestão/]);
  await viewAs(page, "Utilizador");
  await expect(page.getByRole("link", { name: "Gestão" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /^Aprovações/ })).toHaveCount(0);
  await viewAs(page, "Project manager");
  await expect(page.getByRole("link", { name: /^Aprovações/ })).toContainText("4");
  await viewAs(page, "Admin");
  await expect(tabs).toHaveText([/^Horas/, /^Aprovações/, /^Dashboard/, /^Gestão/]);
});

test("back and forward work", async ({ page }) => {
  await openDemo(page);
  await openTab(page, "Horas");
  await goToWeek(page, 48);
  await openTab(page, "Gestão");
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Semana 48");
  await expect(page).toHaveURL(/semana=2026-W48$/);
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Semana 49");
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Empresa");
  await page.goForward();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Semana 49");
});

test("reloading and Start over return to the sample data", async ({ page }) => {
  for (const restart of [
    () => page.reload(),
    () => page.getByRole("button", { name: "Recomeçar" }).click(),
  ]) {
    await openDemo(page);
    await openTab(page, "Horas");
    await goToWeek(page, 50);
    await page.getByRole("button", { name: "Adicionar projeto" }).click();
    await page.getByRole("button", { name: "Formação Atividade interna" }).click();
    await page.getByLabel("Formação, Seg 7, horas").fill("8");
    await expect(page.getByTestId("save-status")).toHaveText("Guardado");
    await restart();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Empresa|Semana 50/, {
      timeout: 40_000,
    });
    if (page.url().includes("dashboard")) await openTab(page, "Horas");
    await goToWeek(page, 50);
    await expect(page.getByText("Ainda não há linhas nesta semana.")).toBeVisible();
  }
});

test("changing language keeps what was changed", async ({ page }) => {
  await openDemo(page);
  await openTab(page, "Horas");
  await goToWeek(page, 50);
  await page.getByRole("button", { name: "Adicionar projeto" }).click();
  await page.getByRole("button", { name: "Formação Atividade interna" }).click();
  await page.getByLabel("Formação, Seg 7, horas").fill("6,5");
  await expect(page.getByTestId("save-status")).toHaveText("Guardado");

  await page.getByRole("group", { name: "Idioma" }).getByRole("button", { name: "EN" }).click();
  await expect(page).toHaveURL(/\/en\/hours\?semana=2026-W50$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Week 50");
  await expect(page.locator("html")).toHaveAttribute("lang", /^en/);
  await expect(page.getByRole("table").locator("input").first()).toHaveValue("6.5");
  await expect(page.getByRole("button", { name: "Start over" })).toBeVisible();
});

test("typing hours and changing language at once does not lose the value", async ({ page }) => {
  await openDemo(page);
  await openTab(page, "Horas");
  await goToWeek(page, 50);
  await page.getByRole("button", { name: "Adicionar projeto" }).click();
  await page.getByRole("button", { name: "Formação Atividade interna" }).click();
  const cell = page.getByRole("table").locator("tbody input").first();
  const language = page.getByRole("group", { name: /^(Idioma|Language)$/ });
  await cell.fill("3");
  await language.getByRole("button", { name: "EN" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Week 50");
  await expect(cell).toHaveValue("3");
  await cell.fill("4.5");
  await language.getByRole("button", { name: "PT" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Semana 50");
  await expect(cell).toHaveValue("4,5");
});

test("if the browser cannot start, a message appears with Try again", async ({ page }) => {
  await page.route(/\.(wasm|data)(\?|$)/, (route) => route.abort());
  await page.goto("pt/demo");
  await expect(
    page.getByRole("heading", { name: "Não foi possível abrir a demonstração." }),
  ).toBeVisible({ timeout: 40_000 });
  await page.unroute(/\.(wasm|data)(\?|$)/);
  await page.getByRole("button", { name: "Tentar outra vez" }).click();
  await expect(kpi(page, "kpi-value")).toContainText("168 400 €", { timeout: 40_000 });
});

test("opened in June 2027, it shows the same numbers and the week filled in", async ({ page }) => {
  // The computer clock at 15 June 2027 (page.clock replaces dates with objects of another type,
  // which the database does not recognise).
  await page.addInitScript(() => {
    const Real = Date;
    const shift = Real.parse("2027-06-15T10:00:00Z") - Real.now();
    window.Date = class extends Real {
      constructor(...args: unknown[]) {
        super(...((args.length ? args : [Real.now() + shift]) as [number]));
      }
      static now = () => Real.now() + shift;
    } as DateConstructor;
  });
  await openDemo(page);
  await expect(kpi(page, "kpi-cost")).toContainText("94 100 €");
  await expect(kpi(page, "kpi-cost")).toContainText("+3 856 € por aprovar");
  await expect(page.getByText("Valores aprovados até 3 dez 2026 · sem IVA")).toBeVisible();
  await viewAs(page, "Utilizador");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Semana 49");
  await expect(page.getByText("40 / 40 h")).toBeVisible();
});

test("quick repeated clicks do not block it", async ({ page }) => {
  await openDemo(page);
  const tabs = page.getByRole("navigation", { name: "Principal" });
  for (const name of [/^Horas/, /^Gestão/, /^Aprovações/, /^Dashboard/, /^Horas/])
    await tabs.getByRole("link", { name }).click({ noWaitAfter: true });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Semana 49");
  await expect(page).toHaveURL(/\/pt\/horas$/);
  for (let i = 0; i < 5; i++) await page.getByRole("link", { name: "Semana anterior" }).click();
  await openTab(page, "Dashboard");
  await expect(kpi(page, "kpi-value")).toContainText("168 400 €");
});

test("View tutorial goes through the screens", async ({ page }) => {
  await openDemo(page);
  await banner(page).getByRole("button", { name: "Ver tutorial" }).click();
  const step = page.locator(".driver-popover.timesheet-tour");
  for (let i = 1; i <= 15; i++) {
    await expect(step).toContainText(`${i} de 15`);
    await step.getByRole("button", { name: i < 15 ? "Seguinte" : "Concluir" }).click();
  }
  await expect(step).toHaveCount(0);
  await expect(page).toHaveURL(/\/pt\/gestao$/);
});
