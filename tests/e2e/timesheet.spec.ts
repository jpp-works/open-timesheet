import { expect, test, type Page } from "@playwright/test";
import { SHELL_DOMAINS } from "./constants";
import { countEmails, measure, signIn, waitForEmail } from "./helpers";

// Weekly grid (Main.dc.html), with the seed data and today = 3 Dec 2026 (APP_TODAY).
const email = (name: string) => `${name}@${SHELL_DOMAINS.timesheet}`;
const grid = (page: Page) => page.getByRole("table");
const row = (page: Page, name: RegExp) =>
  grid(page)
    .getByRole("row")
    .filter({ has: page.getByRole("rowheader", { name }) });

test("Ana's week 49, as in the prototype", async ({ page }) => {
  await signIn(page, email("ana.ribeiro"));
  // Without ?semana it opens the current week.
  await expect(page.getByRole("heading", { level: 1, name: "Semana 49" })).toBeVisible();
  await expect(
    page.getByText("30 nov – 6 dez 2026 · Submetida, a aguardar aprovação"),
  ).toBeVisible();

  // Header: days and today (Thursday 3) marked.
  await expect(grid(page).locator("th[aria-current=date]")).toContainText("Qui3");

  // Ana's lines and automatic lines; blocked days tell screen readers the reason.
  await expect(row(page, /Ponte pedonal do Freixo/).getByRole("cell")).toHaveText([
    "4",
    "Feriado: Restauração da Independência",
    "6",
    "3",
    "Férias aprovadas",
    "Fim de semana",
    "Fim de semana",
    "13",
  ]);
  await expect(
    row(page, /Edifício Boavista 1280/)
      .getByRole("cell")
      .last(),
  ).toHaveText("9,5");
  await expect(row(page, /Feriado/)).toContainText("Restauração da Independência");
  await expect(row(page, /^Férias/)).toContainText("Aprovadas");
  await expect(grid(page).locator("tfoot")).toContainText("40");
  await expect(page.getByText("40 / 40 h")).toBeVisible();
  await expect(page.getByTestId("week-status")).toHaveText("completa");
  await expect(page.getByRole("button", { name: "Semana submetida" })).toBeDisabled();

  // Submitted: it accepts no changes, and the hours appear as plain numbers, without a box (decided
  // on 8 Nov 2026).
  await expect(grid(page).locator("input")).toHaveCount(0);
  const readOnly = grid(page).locator("tbody td div.font-mono").filter({ hasText: /\d/ }).first();
  await expect(readOnly).toHaveCSS("border-top-color", "rgba(0, 0, 0, 0)");
  await expect(readOnly).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(page.getByRole("button", { name: "Adicionar projeto" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Copiar semana anterior" })).toBeDisabled();
});

/**
 * On each day, how far the end of the header text is to the right (or left) of the end of the
 * column's numbers (field or read-only number), in px. Blocked days do not count.
 */
async function headerToNumbers(page: Page) {
  return page.evaluate(() => {
    const table = document.querySelector("table")!;
    const heads = [...table.querySelectorAll("thead tr:first-child th")].slice(1, 8);
    const textRight = (el: Element) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return Math.max(...[...range.getClientRects()].map((r) => r.right));
    };
    const contentRight = (el: HTMLElement) => {
      const style = getComputedStyle(el);
      return (
        el.getBoundingClientRect().right -
        parseFloat(style.paddingRight) -
        parseFloat(style.borderRightWidth)
      );
    };
    const gaps: number[] = [];
    for (const tr of table.querySelectorAll("tbody tr")) {
      const cells = [...tr.querySelectorAll(":scope > td")].slice(0, 7);
      cells.forEach((td, i) => {
        const number = td.querySelector<HTMLElement>("input, div.justify-end");
        if (number) gaps.push(textRight(heads[i]!) - contentRight(number));
      });
    }
    return gaps;
  });
}

test("the days sit above the numbers, read-only and while editing", async ({ page }) => {
  // A single person (Carlos, not used by any other test in this file): two sign-ins by the same
  // person at the same time mix up the codes.
  await signIn(page, email("carlos.mendes"));
  const check = async (mode: string) => {
    for (const width of [1280, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      const gaps = await headerToNumbers(page);
      expect(gaps.length, `${mode} a ${width} px`).toBeGreaterThan(0);
      expect(Math.max(...gaps.map(Math.abs)), `${mode} a ${width} px`).toBeLessThanOrEqual(2);
    }
  };
  // Read-only: week 48, approved.
  await page.goto("/pt/horas?semana=2026-W48");
  await expect(grid(page).locator("tbody div.justify-end").first()).toBeVisible();
  await check("só de leitura");
  // Editing: copies the lines of week 48 to 49 (no hours, open fields).
  await page.goto("/pt/horas?semana=2026-W49");
  await page.getByRole("button", { name: "Copiar semana anterior" }).click();
  await expect(grid(page).locator("tbody input").first()).toBeVisible();
  await check("a editar");
});

test("arrows between weeks, with their own address", async ({ page }) => {
  // Records, on every frame, the week on screen and the grid's opacity: on the first click on the
  // arrow, the week on screen must not repeat its entry animation (it flickered, 20 Nov 2026); only
  // the new week enters.
  await page.addInitScript(() => {
    const w = window as unknown as { gridFrames: [string, number][] };
    w.gridFrames = [];
    const tick = () => {
      const grid = document.querySelector('[data-tour="grid"]');
      const week = document.querySelector("#week-title")?.textContent;
      if (grid && week) w.gridFrames.push([week, Number(getComputedStyle(grid).opacity)]);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  const frames = () =>
    page.evaluate(() => (window as unknown as { gridFrames: [string, number][] }).gridFrames);
  await signIn(page, email("pedro.matos"));
  await page.goto("/pt/horas?semana=2026-W49");
  const back = page.getByRole("link", { name: "Semana anterior" });
  // Only after React takes over the page (before that, the arrow reloads the whole page).
  await back.evaluate(
    (link) =>
      new Promise<void>((resolve) => {
        const ready = () =>
          Object.keys(link).some((key) => key.startsWith("__reactProps"))
            ? resolve()
            : requestAnimationFrame(ready);
        ready();
      }),
  );
  await back.click();
  await expect(page).toHaveURL(/\/pt\/horas\?semana=2026-W48$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Semana 48");
  await expect.poll(async () => (await frames()).at(-1)).toEqual(["Semana 48", 1]);
  const seen = await frames();
  expect(seen.filter(([week, opacity]) => week === "Semana 49" && opacity < 1)).toEqual([]);
  // The new week entered with the animation (proves that the measurement sees the animation).
  expect(seen.some(([week, opacity]) => week === "Semana 48" && opacity < 1)).toBe(true);

  await page.goto("/pt/horas?semana=2026-W50");
  await expect(page.getByText("Ainda não há linhas nesta semana.")).toBeVisible();
  await expect(row(page, /Feriado/)).toContainText("Imaculada Conceição");
  await expect(page.getByText("8 / 40 h")).toBeVisible();
  await expect(page.getByTestId("week-status")).toHaveText("faltam 32 h");

  // An invalid parameter opens the current week.
  await page.goto("/pt/horas?semana=2025-W53");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Semana 49");
});

test("pending vacation and English", async ({ page }) => {
  await signIn(page, email("marta.silva"));
  await page.goto("/pt/horas?semana=2026-W53");
  await expect(page.getByText("28 dez 2026 – 3 jan 2027")).toBeVisible();
  // Marta has 28 to 31 Dec approved.
  await expect(row(page, /^Férias/)).toContainText("Aprovadas");

  await page.goto("/en/hours?semana=2026-W49");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Week 49");
  await expect(page.getByText("Nov 30 – Dec 6, 2026")).toBeVisible();
  await expect(grid(page).getByRole("columnheader", { name: "Project" })).toBeVisible();
});

test("the grid does not leave the card from 360 to 1920 px", async ({ page }) => {
  await signIn(page, email("joao.teixeira"));
  for (const width of [360, 540, 1280, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/pt/horas?semana=2026-W49");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const result = await measure(page);
    expect(result.overflowing, `${width} px`).toEqual([]);
    expect(result.sideScroll, `${width} px`).toBe(false);
    if (width === 1280) await page.screenshot({ path: "test-results/week-grid.png" });
  }
});

test.describe("typing hours", () => {
  test("add a line, type with autosave, validate and remove", async ({ page }) => {
    await signIn(page, email("sofia.almeida"));
    await page.goto("/pt/horas?semana=2026-W50");
    await expect(page.getByText("Ainda não há linhas nesta semana.")).toBeVisible();

    // Add project: three groups.
    await page.getByRole("button", { name: "Adicionar projeto" }).click();
    const menu = page.getByRole("dialog", { name: "Adicionar projeto" });
    await expect(menu.getByRole("group", { name: "Projetos da sua equipa" })).toBeVisible();
    await expect(menu.getByRole("group", { name: "Atividades internas" })).toBeVisible();
    await expect(menu.getByRole("group", { name: "Ausências" })).toBeVisible();
    await expect(menu).not.toContainText("Férias");
    const project = menu
      .getByRole("group", { name: "Projetos da sua equipa" })
      .getByRole("button")
      .first();
    // Line name: project and phase ("Ponte pedonal do Freixo · Projeto de execução").
    const [title, sub] = await project.locator("span").allTextContents();
    const projectName = `${title} · ${sub.split(" · ")[1]}`;
    await project.click();
    await expect(page.getByRole("region", { name: "Avisos" })).toContainText("Linha adicionada");

    const monday = page.getByLabel(`${projectName}, Seg 7, horas`);
    await monday.fill("7,5");
    await expect(page.getByTestId("save-status")).toHaveText("A guardar…");
    await expect(page.getByTestId("save-status")).toHaveText("Guardado");
    await expect(page.getByText("15,5 / 40 h")).toBeVisible(); // + 8 Dec public holiday

    // Invalid: marked and not saved.
    await monday.fill("7,3");
    await expect(monday).toHaveAttribute("aria-invalid", "true");
    await monday.fill("10,5");
    await expect(monday).toHaveAttribute("aria-invalid", "true");
    await page.reload();
    await expect(page.getByLabel(`${projectName}, Seg 7, horas`)).toHaveValue("7,5");

    // Above 8 h: overtime in the day's total.
    await page.getByLabel(`${projectName}, Seg 7, horas`).fill("9");
    await expect(grid(page).locator("tfoot")).toContainText("+1 h extra");
    await expect(page.getByTestId("save-status")).toHaveText("Guardado");

    // A line without hours can be removed.
    await page.getByRole("button", { name: "Adicionar projeto" }).click();
    await menu.getByRole("button", { name: "Formação Atividade interna" }).click();
    await page.getByRole("button", { name: "Retirar a linha Formação" }).click();
    await expect(page.getByRole("region", { name: "Avisos" })).toContainText("Linha retirada");
    await expect(row(page, /^Formação/)).toHaveCount(0);
  });

  test("copying the previous week brings the lines without hours", async ({ page }) => {
    await signIn(page, email("rui.costa"));
    await page.goto("/pt/horas?semana=2026-W49");
    await page.getByRole("button", { name: "Copiar semana anterior" }).click();
    await expect(page.getByRole("region", { name: "Avisos" })).toContainText(
      "Linhas da semana 48 copiadas",
    );
    await expect(grid(page).locator("tbody tr[data-status]")).not.toHaveCount(0);
    await expect(page.getByText("8 / 40 h")).toBeVisible(); // only the 1 Dec public holiday
  });
});

test.describe("submit week", () => {
  const submitEmail = (name: string) => `${name}@${SHELL_DOMAINS.submit}`;
  const toasts = (page: Page) => page.getByRole("region", { name: "Avisos" });

  test("incomplete warns; complete becomes locked and reaches the PM", async ({
    page,
    browser,
  }) => {
    await signIn(page, submitEmail("joao.teixeira"));
    await page.goto("/pt/horas?semana=2026-W50");
    await page.getByRole("button", { name: "Copiar semana anterior" }).click();
    const cell = (day: string) =>
      page.getByLabel(`Ponte pedonal do Freixo · Projeto de execução, ${day}, horas`);
    await cell("Seg 7").fill("8");

    await page.getByRole("button", { name: "Submeter semana" }).click();
    await expect(toasts(page)).toContainText("Semana incompleta");
    await expect(toasts(page)).toContainText(
      "Faltam 24 h para as 40 h. Complete a semana antes de submeter.",
    );

    for (const day of ["Qua 9", "Qui 10", "Sex 11"]) await cell(day).fill("8");
    const warnings = await countEmails(submitEmail("pedro.matos"), "notifications");
    // Submits at once, without waiting for autosave.
    await page.getByRole("button", { name: "Submeter semana" }).click();
    await expect(toasts(page)).toContainText("Semana 50 submetida");
    await expect(toasts(page)).toContainText("Enviada para aprovação.");
    await expect(page.getByRole("button", { name: "Semana submetida" })).toBeDisabled();
    await expect(page.getByText("Submetida, a aguardar aprovação")).toBeVisible();
    await expect(grid(page).locator("input")).toHaveCount(0);
    await expect(page.getByText("40 / 40 h")).toBeVisible();

    // The project's PM gets the notification and a short warning email, without details.
    const warning = await waitForEmail(submitEmail("pedro.matos"), "notifications", warnings);
    expect(warning.subject).toBe("Tem notificações novas no Timesheet");
    expect(warning.text).not.toContain("João");
    const pm = await browser.newPage();
    await signIn(pm, submitEmail("pedro.matos"));
    await pm.getByRole("button", { name: /^Notificações/ }).click();
    await expect(pm.getByRole("dialog", { name: "Notificações" })).toContainText(
      "João Teixeira submeteu a semana 50",
    );
    await pm.close();
  });

  test("the admin's week is approved on submission", async ({ page }) => {
    await signIn(page, submitEmail("carlos.mendes"));
    await page.goto("/pt/horas?semana=2026-W50");
    await page.getByRole("button", { name: "Adicionar projeto" }).click();
    await page
      .getByRole("dialog", { name: "Adicionar projeto" })
      .getByRole("button", { name: "Formação Atividade interna" })
      .click();
    for (const day of ["Seg 7", "Qua 9", "Qui 10", "Sex 11"]) {
      await page.getByLabel(`Formação, ${day}, horas`).fill("8");
    }
    await page.getByRole("button", { name: "Submeter semana" }).click();
    await expect(toasts(page)).toContainText("Ficou aprovada automaticamente.");
    await expect(page.getByRole("button", { name: "Semana aprovada" })).toBeDisabled();
    await expect(page.getByText("7 dez – 13 dez 2026 · Aprovada")).toBeVisible();
  });
});

test("submitting an already submitted week in a second tab: warns and updates the grid", async ({
  page,
  context,
}) => {
  const toasts = (p: Page) => p.getByRole("region", { name: "Avisos" });
  await signIn(page, `sofia.almeida@${SHELL_DOMAINS.submit}`);
  await page.goto("/pt/horas?semana=2026-W51");
  await page.getByRole("button", { name: "Adicionar projeto" }).click();
  await page
    .getByRole("dialog", { name: "Adicionar projeto" })
    .getByRole("button", { name: "Formação Atividade interna" })
    .click();
  for (const day of ["Seg 14", "Ter 15", "Qua 16", "Qui 17", "Sex 18"]) {
    await page.getByLabel(`Formação, ${day}, horas`).fill("8");
  }
  await expect(page.getByTestId("save-status")).toHaveText("Guardado");

  // The same user, in another tab, still with the week not submitted.
  const other = await context.newPage();
  await other.goto("/pt/horas?semana=2026-W51");
  await expect(other.getByText("40 / 40 h")).toBeVisible();

  await page.getByRole("button", { name: "Submeter semana" }).click();
  await expect(toasts(page)).toContainText("Semana 51 submetida");

  await other.getByRole("button", { name: "Submeter semana" }).click();
  await expect(toasts(other)).toContainText("Esta semana já foi submetida");
  await expect(toasts(other)).toContainText(
    "A grelha foi atualizada com o estado atual da semana.",
  );
  await expect(toasts(other)).not.toContainText("Tente outra vez");
  await expect(other.getByRole("button", { name: "Semana submetida" })).toBeDisabled();
  await expect(grid(other).locator("input")).toHaveCount(0);
});

test("requesting an unlock: consecutive days, phase and reason", async ({ page }) => {
  await signIn(page, `ana.ribeiro@${SHELL_DOMAINS.submit}`);
  await page.goto("/pt/horas?semana=2026-W49");
  await page.getByRole("button", { name: "Pedir desbloqueio" }).click();
  const sheet = page.getByRole("dialog", { name: "Pedir desbloqueio" });
  // Closed working days: 30 Nov, 2 and 3 Dec (1 Dec is a public holiday and 4 Dec vacation).
  await expect(sheet.getByRole("checkbox")).toHaveCount(3);

  const send = sheet.getByRole("button", { name: "Enviar pedido" });
  await send.click();
  await expect(sheet).toContainText("Escolha pelo menos um dia.");
  await expect(sheet).toContainText("Escolha a fase.");
  await expect(sheet).toContainText("Indique o motivo.");

  await sheet.getByLabel("Seg 30 nov").click();
  await sheet.getByLabel("Qui 3 dez").click();
  await sheet.getByRole("radio", { name: /Ponte pedonal do Freixo/ }).click();
  await sheet.getByLabel("Motivo").fill("Registei as horas na fase errada.");
  await send.click();
  await expect(sheet).toContainText("Escolha dias seguidos.");

  await sheet.getByLabel("Qua 2 dez").click();
  await send.click();
  await expect(sheet).toBeHidden();
  const toasts = page.getByRole("region", { name: "Avisos" });
  await expect(toasts).toContainText("Pedido de desbloqueio enviado");
  await expect(toasts).toContainText("30 nov a 3 dez · recebe uma notificação com a decisão.");
  await expect(
    page.getByText("Desbloqueio de 30 nov a 3 dez pedido · a aguardar decisão"),
  ).toBeVisible();
  // It stays closed until the PM decides.
  await expect(grid(page).locator("input")).toHaveCount(0);
});

test("requesting an absence in a future week, without submitting the week", async ({ page }) => {
  await signIn(page, `marta.silva@${SHELL_DOMAINS.submit}`);
  await page.goto("/pt/horas?semana=2026-W51");
  await page.getByRole("button", { name: "Adicionar projeto" }).click();
  await page
    .getByRole("dialog", { name: "Adicionar projeto" })
    .getByRole("button", { name: "Doença Ausência" })
    .click();
  await page.getByLabel("Doença, Seg 14, horas").fill("8");
  await page.getByLabel("Doença, Ter 15, horas").fill("8");
  await expect(page.getByTestId("save-status")).toHaveText("Guardado");

  await page.getByRole("button", { name: "Pedir a ausência Doença" }).click();
  const toasts = page.getByRole("region", { name: "Avisos" });
  await expect(toasts).toContainText("Pedido de ausência enviado");
  await expect(toasts).toContainText("Doença · 14 e 15 dez");
  const sick = row(page, /^Doença/);
  await expect(sick.getByTestId("line-status")).toHaveText("Em aprovação");
  await expect(sick.locator("input")).toHaveCount(0);
  // The week is still not submitted.
  await expect(page.getByRole("button", { name: "Submeter semana" })).toBeEnabled();

  await page.reload();
  await expect(row(page, /^Doença/).getByTestId("line-status")).toHaveText("Em aprovação");
  await expect(page.getByRole("button", { name: "Pedir a ausência Doença" })).toHaveCount(0);
});
