import { expect, test, type Page } from "@playwright/test";
import { goToWeek, kpi, openDemo, openTab, toasts, viewAs } from "./helpers";

// The demo's hours, vacation and approvals, with people passing work on to each other ("Ver como"),
// all in the same page.

const project = "Ponte pedonal do Freixo · Projeto de execução";
const cell = (page: Page, day: string) => page.getByLabel(`${project}, ${day}, horas`);
const saved = (page: Page) => expect(page.getByTestId("save-status")).toHaveText("Guardado");

test("typing hours changes the total and is kept when switching tabs", async ({ page }) => {
  await openDemo(page);
  await viewAs(page, "Utilizador");
  await goToWeek(page, 50);
  await page.getByRole("button", { name: "Copiar semana anterior" }).click();
  await expect(page.getByText("8 / 40 h", { exact: true })).toBeVisible();
  await cell(page, "Seg 7").fill("7,5");
  await expect(page.getByText("15,5 / 40 h")).toBeVisible();
  await saved(page);

  await viewAs(page, "Project manager");
  // The PM's dashboard only has their own projects.
  await page.getByRole("link", { name: "Dashboard", exact: true }).click();
  await expect(page.getByRole("link", { name: "Ponte pedonal do Freixo" }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: /^Estudo geotécnico/ })).toHaveCount(0);
  await viewAs(page, "Utilizador");
  await goToWeek(page, 50);
  await expect(cell(page, "Seg 7")).toHaveValue("7,5");
  await expect(page.getByText("15,5 / 40 h")).toBeVisible();
});

test("Ana submits the week, the admin approves and the project cost changes", async ({ page }) => {
  await openDemo(page);
  await expect(kpi(page, "kpi-cost")).toContainText("94 100 €");
  await viewAs(page, "Utilizador");
  await goToWeek(page, 50);
  await page.getByRole("button", { name: "Copiar semana anterior" }).click();
  for (const day of ["Seg 7", "Qua 9", "Qui 10", "Sex 11"]) await cell(page, day).fill("8");
  await page.getByRole("button", { name: "Submeter semana" }).click();
  await expect(toasts(page)).toContainText("Semana 50 submetida");
  await expect(page.getByRole("button", { name: "Semana submetida" })).toBeDisabled();

  await viewAs(page, "Admin");
  await openTab(page, "Aprovações");
  const card = page.getByRole("region", { name: /^Ana Ribeiro, Semana 50/ });
  await expect(card).toContainText("32 h");
  await card.getByRole("button", { name: /^Aprovar/ }).click();
  await expect(toasts(page)).toContainText("Semana 50 de Ana Ribeiro.");

  await openTab(page, "Dashboard");
  // Ana's 32 h at €38/h: €1,216.
  await expect(kpi(page, "kpi-cost")).toContainText("95 316 €");
});

test("rejecting requires a reason, and Ana gets the note in the bell", async ({ page }) => {
  await openDemo(page);
  await openTab(page, "Aprovações");
  const ana = page.getByRole("region", { name: /^Ana Ribeiro, Semana 49/ });
  await ana.getByRole("button", { name: "Rejeitar a linha Edifício Boavista 1280" }).click();
  const confirm = ana.getByRole("button", { name: "Rejeitar linha" });
  await expect(confirm).toBeDisabled();
  await ana.getByLabel(/^Motivo da rejeição/).fill("Estas horas são da fase Estudo prévio.");
  await confirm.click();
  await expect(toasts(page)).toContainText("1 linha rejeitada");

  await viewAs(page, "Utilizador");
  await page.getByRole("button", { name: "Notificações, 2 por ler" }).click();
  const panel = page.getByRole("dialog", { name: "Notificações" });
  await expect(panel).toContainText("Estas horas são da fase Estudo prévio.");
  await panel.getByRole("button", { name: "Marcar todas como lidas" }).click();
  await expect(panel.locator("button[data-unread]")).toHaveCount(0);
});

test("requesting vacation changes the balance, and the admin approves it", async ({ page }) => {
  await openDemo(page);
  await viewAs(page, "Utilizador");
  const balance = page.getByTestId("vacation-balance");
  await expect(balance).toHaveText("6 dias disponíveis · 4 em aprovação");
  for (const date of ["2026-12-21", "2026-12-22", "2026-12-23"])
    await page.locator(`button[data-date="${date}"]`).click();
  await page.getByRole("button", { name: "Submeter férias" }).click();
  await expect(toasts(page)).toContainText("Pedido de férias submetido");
  await expect(balance).toHaveText("3 dias disponíveis · 7 em aprovação");

  await viewAs(page, "Admin");
  await openTab(page, "Aprovações");
  await page.getByRole("tab", { name: /^Férias e ausências/ }).click();
  const request = page.getByRole("region").filter({ hasText: "21 a 23 dez" });
  await request.getByRole("button", { name: "Aprovar", exact: true }).click();
  await viewAs(page, "Utilizador");
  await expect(balance).toHaveText("3 dias disponíveis · 4 em aprovação");
});

test("one person's read notices and selected days do not carry over to another", async ({
  page,
}) => {
  await openDemo(page);
  await viewAs(page, "Utilizador");
  await page.getByRole("button", { name: /^Notificações/ }).click();
  const panel = page.getByRole("dialog", { name: "Notificações" });
  await panel.getByRole("button", { name: "Marcar todas como lidas" }).click();
  await expect(panel.locator("button[data-unread]")).toHaveCount(0);
  await page.keyboard.press("Escape");
  const day = page.locator('button[data-date="2026-12-21"]');
  await day.click();
  await expect(page.getByRole("button", { name: "Submeter férias" })).toBeEnabled();

  await viewAs(page, "Project manager");
  await expect(page.getByRole("button", { name: "Notificações, 3 por ler" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Submeter férias" })).toBeDisabled();
});

test("the PM approves the lines of their own projects", async ({ page }) => {
  await openDemo(page);
  await viewAs(page, "Project manager");
  await openTab(page, "Aprovações");
  const marta = page.getByRole("region", { name: /^Marta Silva, Semana 48/ });
  await marta.getByRole("button", { name: /^Aprovar/ }).click();
  await expect(toasts(page)).toContainText("Marta Silva");
  await expect(page.getByRole("region", { name: /^Marta Silva, Semana 48/ })).toHaveCount(0);
});

test("approving an unlock opens the days for correction", async ({ page }) => {
  await openDemo(page);
  await openTab(page, "Aprovações");
  await page.getByRole("tab", { name: /^Desbloqueios/ }).click();
  await page.getByRole("button", { name: "Desbloquear", exact: true }).click();
  await expect(toasts(page)).toContainText("João Teixeira");
  await expect(page.getByRole("button", { name: "Desbloquear", exact: true })).toHaveCount(0);
});
