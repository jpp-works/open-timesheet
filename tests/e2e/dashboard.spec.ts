import { expect, test, type Page } from "@playwright/test";
import ExcelJS from "exceljs";
import { SHELL_DOMAINS } from "./constants";
import { measure, signIn } from "./helpers";

// Dashboard (Dashboard.dc.html), with the seed and today = 3 Dec 2026: the numbers of the
// acceptance table. In series: the admin signs in in more than one test.
test.describe.configure({ mode: "serial" });
const email = (name: string) => `${name}@${SHELL_DOMAINS.dashboard}`;
// Next keeps the previous page hidden in the DOM: visible elements only.
const kpi = (page: Page, id: string) => page.getByTestId(id).filter({ visible: true });
const rows = (page: Page) => page.getByRole("region", { name: "Projetos" }).locator("tbody tr");
const row = (page: Page, name: string) => rows(page).filter({ hasText: name });

test("admin: company as in the prototype, with the seed numbers", async ({ page }) => {
  await signIn(page, email("carlos.mendes"));
  await page.goto("/pt/dashboard");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Empresa");
  await expect(page.getByText("Valores aprovados até 3 dez 2026 · sem IVA")).toBeVisible();
  const view = page.getByRole("group", { name: "Vista" });
  await expect(view.getByRole("link", { name: "Empresa" })).toHaveAttribute("aria-current", "page");

  await expect(kpi(page, "kpi-active")).toContainText("8");
  await expect(kpi(page, "kpi-active")).toContainText("3 dentro");
  await expect(kpi(page, "kpi-active")).toContainText("3 atenção");
  await expect(kpi(page, "kpi-active")).toContainText("2 excedidos");
  await expect(kpi(page, "kpi-value")).toContainText("168 400 €");
  await expect(kpi(page, "kpi-value")).toContainText("Margem alvo média 25 %");
  await expect(kpi(page, "kpi-cost")).toContainText("94 100 €");
  await expect(kpi(page, "kpi-cost")).toContainText("+3 856 € por aprovar");
  await expect(kpi(page, "kpi-available")).toContainText("31 710 €");

  // Most critical first.
  await expect(rows(page).locator("th a")).toHaveText([
    "Estudo geotécnico, Parque Logístico de Valongo",
    "Contenção periférica, Rua do Breiner",
    "Muro de suporte, Variante Norte",
    "Fiscalização da Escola Básica de Leça",
    "Edifício Boavista 1280",
    "Ponte pedonal do Freixo",
    "Moradia unifamiliar em Gaia",
    "Pavilhão industrial da Maia",
  ]);
  const freixo = row(page, "Ponte pedonal do Freixo");
  await expect(freixo).toContainText("2026-014 · Construções Lima & Filhos");
  await expect(freixo).toContainText("Pedro Matos");
  await expect(freixo).toContainText("48 000 €");
  await expect(freixo).toContainText("21 400 €");
  await expect(freixo).toContainText("59,4 %");
  await expect(freixo).toContainText("471 h");
  await expect(freixo).toContainText("36 dias");
  await expect(freixo).toContainText("Dentro do orçamento");
  const breiner = row(page, "Rua do Breiner");
  await expect(breiner).toContainText("108,5 %");
  await expect(breiner).toContainText("−32 h");
  await expect(breiner).toContainText("esgotado");
  await expect(breiner).toContainText("Excedido");
  await expect(row(page, "Muro de suporte")).toContainText("Atenção");

  // Sort by name: it stays in the address.
  await page.getByRole("combobox", { name: "Ordenar por" }).click();
  await page.getByRole("option", { name: "Nome" }).click();
  await expect(page).toHaveURL(/ordem=name/);
  await expect(rows(page).first()).toContainText("Contenção periférica, Rua do Breiner");
});

test("admin: by PM, and the PM only their own projects", async ({ page, browser }) => {
  await signIn(page, email("carlos.mendes"));
  await page.goto("/pt/dashboard");
  await page
    .getByRole("group", { name: "Vista" })
    .getByRole("link", { name: "Project manager" })
    .click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Projetos de Pedro Matos");
  await expect(rows(page)).toHaveCount(3);
  await page.getByRole("combobox", { name: "Escolher project manager" }).click();
  await page.getByRole("option", { name: "Sofia Almeida" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Projetos de Sofia Almeida");
  await expect(rows(page)).toHaveCount(3);
  await expect(kpi(page, "kpi-active")).toContainText("3");

  const pm = await (await browser.newContext()).newPage();
  await signIn(pm, email("pedro.matos"));
  await pm.goto("/pt/dashboard?vista=pm&pm=qualquer");
  await expect(pm.getByRole("heading", { level: 1 })).toHaveText("Os meus projetos");
  await expect(pm.getByRole("group", { name: "Vista" }).getByRole("link")).toHaveText([
    "Os meus projetos",
  ]);
  await expect(rows(pm)).toHaveCount(3);
  await expect(rows(pm)).not.toContainText(["Breiner"]);
});

test("overview and project view do not overflow from 360 to 1920 px", async ({ page }) => {
  await signIn(page, email("carlos.mendes"));
  for (const width of [360, 540, 1280, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/pt/dashboard");
    await expect(rows(page)).toHaveCount(8);
    const result = await measure(page);
    expect(result.overflowing, `${width} px`).toEqual([]);
    expect(result.sideScroll, `${width} px`).toBe(false);
    // From 1280 px the table fits in the card, without scrolling: it used to cut off the Status and
    // shrink the usage bar to a dot (6 Nov 2026 trial).
    if (width >= 1280) {
      const table = page.locator("#projects-title").locator("xpath=ancestor::section[1]");
      const slides = await table
        .locator(".overflow-x-auto")
        .evaluate((el) => el.scrollWidth > el.clientWidth);
      expect(slides, `table at ${width} px`).toBe(false);
    }
  }
  // The project view, with the chart scrolling inside the card.
  const href = await row(page, "Ponte pedonal do Freixo").locator("th a").getAttribute("href");
  for (const width of [360, 540, 1280, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(href!);
    await expect(page.getByTestId("cost-chart")).toBeVisible();
    const result = await measure(page);
    expect(result.overflowing, `project at ${width} px`).toEqual([]);
    expect(result.sideScroll, `project at ${width} px`).toBe(false);
  }
});

test("project view: Freixo as in the prototype, with the team member's record", async ({
  page,
  browser,
}) => {
  await signIn(page, email("carlos.mendes"));
  await page.goto("/pt/dashboard");
  const breinerHref = await row(page, "Rua do Breiner").locator("th a").getAttribute("href");
  await row(page, "Ponte pedonal do Freixo").getByRole("link").click();
  await expect(page).toHaveURL(/\/pt\/dashboard\/projetos\//);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Ponte pedonal do Freixo");
  await expect(
    page.getByText(
      "2026-014 · Construções Lima & Filhos · Project manager Pedro Matos · Margem alvo 25 %",
    ),
  ).toBeVisible();
  await expect(page.getByText("Dentro do orçamento").first()).toBeVisible();

  await expect(kpi(page, "kpi-value")).toContainText("48 000 €");
  await expect(kpi(page, "kpi-value")).toContainText("3 fases");
  await expect(kpi(page, "kpi-cost")).toContainText("21 400 €");
  await expect(kpi(page, "kpi-available")).toContainText("14 600 €");
  await expect(kpi(page, "kpi-available")).toContainText("59,4 % consumido");
  await expect(kpi(page, "kpi-hours")).toContainText("471 h");
  await expect(kpi(page, "kpi-hours")).toContainText("Custo médio da equipa 30 €/h");
  await expect(kpi(page, "kpi-days")).toContainText("36 dias");
  await expect(kpi(page, "kpi-days")).toContainText("Ritmo das últimas 4 semanas: 405 €/dia");

  const phases = page.getByRole("region", { name: "Fases" }).locator("tbody tr");
  await expect(phases).toHaveCount(3);
  await expect(phases.nth(0)).toContainText("Estudo prévio");
  await expect(phases.nth(0)).toContainText("Fechada");
  await expect(phases.nth(0)).toContainText("5 904 €");
  await expect(phases.nth(1)).toContainText("13 532 €");
  await expect(phases.nth(2)).toContainText("1 964 €");

  // Chart: from W35 to W49; W49 only with the pending hours. It can be read with the keyboard.
  const chart = page.getByRole("group", { name: /^Custo acumulado do projeto por semana/ });
  await expect(chart).toHaveAttribute(
    "aria-label",
    /a 21\s400\s€ na semana 49, face a um orçamento disponível de 36\s000\s€/,
  );
  await expect(page.getByText("Orçamento disponível · 36 000 €")).toBeVisible();
  await chart.focus();
  await page.keyboard.press("End");
  const tip = page.getByRole("status").filter({ hasText: "Semana" });
  await expect(tip).toContainText("Semana 49");
  await expect(tip).toContainText("21 400 €");
  await expect(tip).toContainText("+1 828 € por aprovar");
  await page.keyboard.press("Home");
  await expect(tip).toContainText("Semana 35");
  await page.keyboard.press("Escape");
  await expect(tip).toBeHidden();
  await expect(page.locator(".sr-only table tbody tr")).toHaveCount(15);

  const team = page.getByRole("region", { name: "Equipa" });
  const ana = team.locator("tbody tr").filter({ hasText: "Ana Ribeiro" });
  await expect(ana).toContainText("240 h");
  await expect(ana).toContainText("38 €/h");
  await expect(ana).toContainText("9 120 €");
  await expect(ana).toContainText("384 h");
  await expect(team.locator("tbody tr").filter({ hasText: "Pedro Matos" })).toContainText(
    "Engenheiro sénior · Project manager",
  );

  // Ana's record: every project for the admin.
  await ana.getByRole("button", { name: "Ana Ribeiro" }).click();
  const profile = page.getByRole("dialog", { name: "Ana Ribeiro" });
  await expect(profile).toContainText("Engenheira de estruturas · custo base 38 €/h");
  await expect(profile).toContainText("Pavilhão industrial da Maia");
  await expect(
    profile.locator("tr").filter({ hasText: "Pavilhão industrial da Maia" }),
  ).toContainText("diferente da base");
  await page.keyboard.press("Escape");
  await expect(profile).toBeHidden();

  // The PM: only their own projects in the record; another PM's project does not open.
  const pm = await (await browser.newContext()).newPage();
  await signIn(pm, email("pedro.matos"));
  await pm.goto(page.url());
  await pm
    .getByRole("region", { name: "Equipa" })
    .getByRole("button", { name: "Ana Ribeiro" })
    .click();
  const own = pm.getByRole("dialog", { name: "Ana Ribeiro" });
  await expect(own).toContainText("Mostra só os projetos onde é project manager.");
  await expect(own).not.toContainText("Pavilhão industrial da Maia");
  await pm.keyboard.press("Escape");
  await pm.getByRole("combobox", { name: "Escolher projeto" }).click();
  await expect(pm.getByRole("option")).toHaveCount(3);
  await pm.keyboard.press("Escape");
  await pm.goto(breinerHref!);
  await expect(pm.getByText("404")).toBeVisible();
});

test("export Excel: overview and project; the PM does not export other people's projects", async ({
  page,
  browser,
}) => {
  await signIn(page, email("carlos.mendes"));
  await page.goto("/pt/dashboard");
  const overviewDownload = page.waitForEvent("download");
  await page.getByRole("button", { name: "Exportar Excel" }).click();
  const overview = await overviewDownload;
  expect(overview.suggestedFilename()).toBe("timesheet-empresa-2026-12-03.xlsx");
  const book = new ExcelJS.Workbook();
  await book.xlsx.readFile((await overview.path())!);
  expect(book.getWorksheet("Projetos")!.getCell("A1").value).toBe("Empresa");

  const breinerHref = await row(page, "Rua do Breiner").locator("th a").getAttribute("href");
  const breinerId = breinerHref!.split("/").at(-1)!;
  await row(page, "Ponte pedonal do Freixo").getByRole("link").click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Ponte pedonal do Freixo");
  const projectDownload = page.waitForEvent("download");
  await page.getByRole("button", { name: "Exportar Excel" }).filter({ visible: true }).click();
  const projectFile = await projectDownload;
  expect(projectFile.suggestedFilename()).toBe("timesheet-2026-014-2026-12-03.xlsx");
  const projectBook = new ExcelJS.Workbook();
  await projectBook.xlsx.readFile((await projectFile.path())!);
  expect(projectBook.worksheets.map((w) => w.name)).toEqual([
    "Resumo",
    "Fases",
    "Equipa",
    "Custo por semana",
    "Horas aprovadas",
  ]);

  const pm = await (await browser.newContext()).newPage();
  await signIn(pm, email("pedro.matos"));
  expect((await pm.request.get(`/api/export?projeto=${breinerId}`)).status()).toBe(404);
  const own = await pm.request.get("/api/export?lingua=en");
  expect(own.status()).toBe(200);
  expect(own.headers()["content-disposition"]).toContain("timesheet-my-projects-2026-12-03.xlsx");
});

test("live data: counting up once per session, traffic light pulse and reduced motion", async ({
  browser,
}) => {
  // Records each value the cost KPI shows while the page loads.
  const watchKpi = () => {
    const w = window as unknown as { seen: string[] };
    w.seen = [];
    new MutationObserver(() => {
      const el = document.querySelector('[data-testid="kpi-cost"] span:nth-child(2)');
      const text = el?.textContent ?? "";
      if (text && w.seen.at(-1) !== text) w.seen.push(text);
    }).observe(document, { subtree: true, childList: true, characterData: true });
  };
  const seen = (page: Page) => page.evaluate(() => (window as unknown as { seen: string[] }).seen);

  const context = await browser.newContext();
  const page = await context.newPage();
  await signIn(page, email("carlos.mendes"));
  await page.addInitScript(watchKpi);
  await page.goto("/pt/dashboard");
  await expect(kpi(page, "kpi-cost")).toContainText("94 100 €");
  // First time in the session: goes through intermediate values up to 94 100 €. The final value
  // already comes from the server, so the test waits for the end of the animation (in CI it takes
  // longer).
  await expect
    .poll(
      async () => {
        const values = await seen(page);
        return values.length > 2 && /^94\s100\s€$/.test(values.at(-1) ?? "");
      },
      { timeout: 5_000 },
    )
    .toBe(true);

  // In the same session it no longer counts up.
  await page.reload();
  await expect(kpi(page, "kpi-cost")).toContainText("94 100 €");
  await page.waitForTimeout(800);
  expect((await seen(page)).every((text) => /^94\s100\s€$/.test(text))).toBe(true);

  // Freixo was "red" the last time: now green, the dot pulses once.
  const freixoId = (await row(page, "Ponte pedonal do Freixo")
    .locator("th a")
    .getAttribute("href"))!
    .split("/")
    .at(-1)!;
  // The others keep the colour they already had (stored on opening), to prove that whatever did not
  // change colour does not pulse.
  await page.evaluate((id) => {
    const seen = JSON.parse(sessionStorage.getItem("timesheet:lights") ?? "{}");
    sessionStorage.setItem("timesheet:lights", JSON.stringify({ ...seen, [id]: "red" }));
  }, freixoId);
  // Records, on every frame and inside the page, the maximum opacity of each project's ring. The
  // pulse lasts 1 s and only goes above 0.1 at the start; reading it from outside, in time, failed
  // on a slow machine. Motion animates with browser animations, which do not change the style
  // attribute, so the computed style is read.
  await page.addInitScript(() => {
    const w = window as unknown as { pulses: Record<string, number> };
    w.pulses = {};
    const tick = () => {
      for (const el of document.querySelectorAll('[data-testid="light-pulse"]')) {
        const href = el.closest("tr")?.querySelector("th a")?.getAttribute("href");
        if (!href) continue;
        const id = href.split("/").at(-1)!;
        w.pulses[id] = Math.max(w.pulses[id] ?? 0, Number(getComputedStyle(el).opacity));
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await page.reload();
  const pulses = () =>
    page.evaluate(() => (window as unknown as { pulses: Record<string, number> }).pulses);
  await expect.poll(async () => (await pulses())[freixoId] ?? 0).toBeGreaterThan(0.1);
  // Only Freixo changed colour: the other seven projects did not pulse.
  const seenPulses = await pulses();
  expect(Object.keys(seenPulses)).toHaveLength(8);
  expect(Object.entries(seenPulses).filter(([id, max]) => id !== freixoId && max > 0.01)).toEqual(
    [],
  );
  await context.close();

  // Reduce motion: the final value straight away.
  const calm = await browser.newContext({ reducedMotion: "reduce" });
  const still = await calm.newPage();
  await signIn(still, email("carlos.mendes"));
  await still.addInitScript(watchKpi);
  await still.goto("/pt/dashboard");
  await expect(kpi(still, "kpi-cost")).toContainText("94 100 €");
  await still.waitForTimeout(800);
  expect((await seen(still)).every((text) => /^94\s100\s€$/.test(text))).toBe(true);
  await calm.close();
});

/**
 * The project cost chart, as seen: the effective opacity of each element (including that of its
 * groups), how much of the cost line is drawn (1 = all) and the width of the usage bars.
 */
async function chartState(page: Page) {
  return page.evaluate(() => {
    // Next keeps the previous page hidden in the DOM: visible chart only.
    const svg = [...document.querySelectorAll<SVGSVGElement>('svg[data-testid="cost-chart"]')].find(
      (el) => el.getBoundingClientRect().width > 0,
    )!;
    const effective = (el: Element) => {
      let value = 1;
      for (let node: Element | null = el; node && node !== svg; node = node.parentElement) {
        value *= Number(getComputedStyle(node).opacity);
      }
      return value;
    };
    const hidden = [...svg.querySelectorAll("line, text, circle, polyline")]
      .filter((el) => effective(el) < 0.99)
      .map((el) => `${el.tagName} ${el.textContent ?? ""}`.trim());
    const line = svg.querySelector("polyline")!;
    const dash = line.getAttribute("stroke-dasharray") ?? getComputedStyle(line).strokeDasharray;
    const drawn = dash && dash !== "none" ? parseFloat(dash) : 1;
    const bars = [...document.querySelectorAll("div[aria-hidden].bg-muted > div")]
      .filter((el) => (el as HTMLElement).offsetParent !== null)
      .map((el) => el.getBoundingClientRect().width);
    return { hidden, drawn, bars };
  });
}

test("reduced motion: opening a project directly shows the whole chart", async ({
  page,
  browser,
}) => {
  await signIn(page, email("carlos.mendes"));
  await page.goto("/pt/dashboard");
  const href = await row(page, "Ponte pedonal do Freixo").locator("th a").getAttribute("href");

  // Without reduced motion, everything is visible at the end of the animation.
  await page.goto(href!);
  await expect(page.getByTestId("cost-chart").filter({ visible: true })).toBeVisible();
  await expect.poll(async () => (await chartState(page)).hidden, { timeout: 5_000 }).toEqual([]);
  expect((await chartState(page)).drawn).toBeGreaterThanOrEqual(0.99);

  // With reduced motion, opened through the address (without clicking inside the app): everything
  // visible at once, without waiting (visual batch 1: the budget line and the final value stayed
  // invisible).
  const calm = await browser.newContext({ reducedMotion: "reduce" });
  const still = await calm.newPage();
  await signIn(still, email("pedro.matos"));
  await still.goto(href!);
  await expect(still.getByTestId("cost-chart").filter({ visible: true })).toBeVisible();
  // Without waiting for the animation: with the bug, the opacity stays at 0 forever.
  await expect.poll(async () => (await chartState(still)).hidden, { timeout: 5_000 }).toEqual([]);
  const state = await chartState(still);
  expect(state.drawn).toBeGreaterThanOrEqual(0.99);
  expect(state.bars.length).toBeGreaterThan(0);
  expect(Math.min(...state.bars)).toBeGreaterThan(0);
  await calm.close();
});
