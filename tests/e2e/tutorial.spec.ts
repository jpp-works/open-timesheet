import { expect, test, type Page } from "@playwright/test";
import { SHELL_DOMAINS } from "./constants";
import { signIn } from "./helpers";

// Guided tutorial (SPECIFICATION.md; Phase 9 decisions), with Ana's week 49.
test.describe.configure({ mode: "serial" });
const email = (name: string) => `${name}@${SHELL_DOMAINS.tutorial}`;
const popover = (page: Page) => page.locator(".driver-popover.timesheet-tour");

async function openFromMenu(page: Page) {
  await page.getByRole("button", { name: /^Menu do perfil de / }).click();
  await page.getByRole("button", { name: "Ver tutorial" }).click();
}

test("user: the 10 steps, with Previous, Next and Finish", async ({ page }) => {
  await signIn(page, email("ana.ribeiro"));
  // The seed already marks the tutorial as seen: it does not open by itself.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Semana 49");
  await expect(popover(page)).toHaveCount(0);

  await openFromMenu(page);
  await expect(popover(page)).toContainText("A sua semana");
  await expect(popover(page)).toContainText("1 de 10");
  await expect(popover(page).getByRole("button", { name: "Anterior" })).toBeDisabled();

  const titles = [
    "Adicionar projeto",
    "Escrever horas",
    "Feriados e férias",
    "Copiar semana anterior",
    "Total da semana",
    "Submeter semana",
    "Calendário de férias",
    "Submeter férias",
    "Notificações",
  ];
  for (const [i, title] of titles.entries()) {
    await popover(page).getByRole("button", { name: "Seguinte" }).click();
    await expect(popover(page)).toContainText(title);
    await expect(popover(page)).toContainText(`${i + 2} de 10`);
  }
  await popover(page).getByRole("button", { name: "Anterior" }).click();
  await expect(popover(page)).toContainText("Submeter férias");
  await popover(page).getByRole("button", { name: "Seguinte" }).click();
  await popover(page).getByRole("button", { name: "Concluir" }).click();
  await expect(popover(page)).toHaveCount(0);
});

test("Skip and Esc close it; week without public holidays or vacation: the step highlights the grid", async ({
  page,
}) => {
  await signIn(page, email("ana.ribeiro"));
  await openFromMenu(page);
  await expect(popover(page)).toContainText("1 de 10");
  await popover(page).getByRole("button", { name: "Saltar" }).click();
  await expect(popover(page)).toHaveCount(0);

  await openFromMenu(page);
  await expect(popover(page)).toContainText("1 de 10");
  await page.keyboard.press("Escape");
  await expect(popover(page)).toHaveCount(0);

  // Week 51 has no public holidays or approved vacation: the 4th step is not skipped (the counter
  // went from 3 to 5), it highlights the grid.
  await page.goto("/pt/horas?semana=2026-W51");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Semana 51");
  await openFromMenu(page);
  for (let i = 0; i < 2; i++) {
    await popover(page).getByRole("button", { name: "Seguinte" }).click();
  }
  await expect(popover(page)).toContainText("3 de 10");
  await popover(page).getByRole("button", { name: "Seguinte" }).click();
  await expect(popover(page)).toContainText("Feriados e férias");
  await expect(popover(page)).toContainText("4 de 10");
  await expect(page.locator('[data-tour="grid"]')).toHaveClass(/driver-active-element/);
  await popover(page).getByRole("button", { name: "Seguinte" }).click();
  await expect(popover(page)).toContainText("Copiar semana anterior");
  await expect(popover(page)).toContainText("5 de 10");
});

async function nextUntil(page: Page, step: number, total: number) {
  for (;;) {
    const text = await popover(page).textContent();
    if (text?.includes(`${step} de ${total}`)) return;
    await popover(page).getByRole("button", { name: "Seguinte" }).click();
    await expect(popover(page)).not.toContainText(text ?? "");
  }
}

test("PM: after the user's steps, it changes screen by itself", async ({ page }) => {
  await signIn(page, email("pedro.matos"));
  await openFromMenu(page);
  await expect(popover(page)).toContainText("1 de 14");
  await nextUntil(page, 11, 14);
  await expect(popover(page)).toContainText("Separadores");

  await popover(page).getByRole("button", { name: "Seguinte" }).click();
  await expect(page).toHaveURL(/\/pt\/aprovacoes$/);
  await expect(popover(page)).toContainText("Aprovações");
  await expect(popover(page)).toContainText("12 de 14");

  await popover(page).getByRole("button", { name: "Seguinte" }).click();
  await expect(page).toHaveURL(/\/pt\/dashboard$/);
  await expect(popover(page)).toContainText("Os seus projetos");
  await expect(popover(page)).toContainText("13 de 14");

  // Previous goes back to the earlier screen.
  await popover(page).getByRole("button", { name: "Anterior" }).click();
  await expect(page).toHaveURL(/\/pt\/aprovacoes$/);
  await expect(popover(page)).toContainText("12 de 14");
  await popover(page).getByRole("button", { name: "Seguinte" }).click();
  await popover(page).getByRole("button", { name: "Seguinte" }).click();
  await expect(popover(page)).toContainText("Semáforo e dias até esgotar");
  await expect(popover(page)).toContainText("14 de 14");
  await popover(page).getByRole("button", { name: "Concluir" }).click();
  await expect(popover(page)).toHaveCount(0);
});

test("admin: company selector and Management at the end", async ({ page }) => {
  await signIn(page, email("carlos.mendes"));
  await openFromMenu(page);
  await expect(popover(page)).toContainText("1 de 15");
  await nextUntil(page, 13, 15);
  await expect(page).toHaveURL(/\/pt\/dashboard$/);
  await expect(popover(page)).toContainText("Empresa, project manager ou projeto");
  await nextUntil(page, 15, 15);
  await expect(page).toHaveURL(/\/pt\/gestao$/);
  await expect(popover(page)).toContainText("Gestão");
  await popover(page).getByRole("button", { name: "Concluir" }).click();
  await expect(popover(page)).toHaveCount(0);
});

test("PM with no pending requests: the Approvals step highlights the tabs", async ({ page }) => {
  // 6 Nov 2026 trial: in a company without requests the step was skipped and the counter went from
  // 11 to 13. Rui is PM of projects with no hours pending approval.
  await signIn(page, email("rui.costa"));
  await page.goto("/pt/aprovacoes");
  await expect(page.getByTestId("approvals-subtitle")).toHaveText("Está tudo em dia.");
  await page.goto("/pt/horas");
  await openFromMenu(page);
  await nextUntil(page, 11, 14);
  await popover(page).getByRole("button", { name: "Seguinte" }).click();
  await expect(page).toHaveURL(/\/pt\/aprovacoes$/);
  await expect(popover(page)).toContainText("12 de 14");
  await expect(popover(page)).toContainText("Aprovações");
  await expect(page.getByRole("tablist", { name: "Tipo de pedido" })).toHaveClass(
    /driver-active-element/,
  );
  await popover(page).getByRole("button", { name: "Seguinte" }).click();
  await expect(popover(page)).toContainText("13 de 14");
});
