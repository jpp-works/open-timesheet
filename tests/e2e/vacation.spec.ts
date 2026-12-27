import { expect, test, type Page } from "@playwright/test";
import { SHELL_DOMAINS } from "./constants";
import { signIn, TEMP_PASSWORD } from "./helpers";

// Vacation calendar (Main.dc.html), with Ana's data and today = 3 Dec 2026.
const calendar = (page: Page) => page.getByRole("region", { name: "Férias 2026" });
const dayButton = (page: Page, date: string) =>
  calendar(page).locator(`button[data-date="${date}"]`);

test("balance, legend, colleagues and vacation request", async ({ page }) => {
  await signIn(page, `ana.ribeiro@${SHELL_DOMAINS.vacation}`);
  await expect(page.getByRole("heading", { name: "Férias 2026" })).toBeVisible();
  await expect(page.getByTestId("vacation-balance")).toHaveText(
    "6 dias disponíveis · 4 em aprovação",
  );
  await expect(calendar(page).getByRole("list", { name: "Legenda" })).toContainText(
    "AprovadasEm aprovaçãoDesbloqueio pedidoColaboradores de férias",
  );

  // Days: approved, pending, public holiday, past and colleagues.
  await expect(dayButton(page, "2026-12-04")).toHaveAttribute("title", "Férias aprovadas");
  await expect(dayButton(page, "2026-12-28")).toHaveAttribute(
    "title",
    "Férias em aprovação · De férias: Marta Silva e Rui Costa",
  );
  await expect(dayButton(page, "2026-12-08")).toBeDisabled();
  await expect(dayButton(page, "2026-12-08")).toHaveAttribute(
    "title",
    "Feriado: Imaculada Conceição",
  );
  await expect(dayButton(page, "2026-12-02")).toBeDisabled();
  // Past days appear faded, like the weekend; future ones do not (8 Nov 2026).
  await expect(dayButton(page, "2026-12-02")).toHaveClass(/text-muted-foreground/);
  await expect(dayButton(page, "2026-12-10")).not.toHaveClass(/text-muted-foreground/);
  await expect(dayButton(page, "2026-12-21").getByTestId("colleague-dot")).toHaveCount(1);
  await expect(page.getByTestId("vacation-selection")).toHaveText(
    "Selecione no calendário os dias que quer marcar.",
  );

  // Selecting: counts, warns about the overlap and does not allow going over the balance.
  for (const date of ["2026-12-21", "2026-12-22", "2026-12-23"])
    await dayButton(page, date).click();
  await expect(dayButton(page, "2026-12-21")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("vacation-selection")).toHaveText("3 dias selecionados");
  await expect(calendar(page)).toContainText("Coincide com as férias de Rui Costa.");
  for (const date of ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17"]) {
    await dayButton(page, date).click();
  }
  await expect(page.getByTestId("vacation-selection")).toHaveText(
    "7 dias selecionados · excede o saldo",
  );
  const submit = calendar(page).getByRole("button", { name: "Submeter férias" });
  await expect(submit).toBeDisabled();
  for (const date of ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17"]) {
    await dayButton(page, date).click();
  }

  await submit.click();
  const toasts = page.getByRole("region", { name: "Avisos" });
  await expect(toasts).toContainText("Pedido de férias submetido");
  await expect(toasts).toContainText("3 dias enviados para aprovação.");
  await expect(page.getByTestId("vacation-balance")).toHaveText(
    "3 dias disponíveis · 7 em aprovação",
  );
  await expect(dayButton(page, "2026-12-22")).toHaveAttribute("title", /^Férias em aprovação/);
  await expect(page.getByTestId("vacation-selection")).toHaveText(
    "Pedido submetido. Aguarda aprovação.",
  );

  // In the week 52 grid, those days appear as pending and blocked.
  await page.goto("/pt/horas?semana=2026-W52");
  await expect(
    page.getByRole("table").getByRole("row").filter({ hasText: "Em aprovação" }),
  ).toBeVisible();
});

test("year arrows, without losing the week", async ({ page }) => {
  await signIn(page, `rui.costa@${SHELL_DOMAINS.vacation}`);
  await page.goto("/pt/horas?semana=2026-W50");
  await page.getByRole("link", { name: "Ano seguinte" }).click();
  await expect(page).toHaveURL(/\/pt\/horas\?semana=2026-W50&ano=2027$/);
  await expect(page.getByRole("heading", { name: "Férias 2027" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Semana 50");
  await page.getByRole("link", { name: "Semana seguinte" }).click();
  await expect(page).toHaveURL(/semana=2026-W51&ano=2027$/);
});

test("Phase 4 acceptance: 20 h part-time submits with 20 h, before the end of the week", async ({
  page,
}) => {
  // Inês's first access (part-time, 20 h a week).
  await signIn(page, `ines.lopes@${SHELL_DOMAINS.vacation}`, { password: TEMP_PASSWORD });
  await page.getByLabel("Nova password").fill("InesNova2026");
  await page.getByLabel("Confirmar password").fill("InesNova2026");
  await page.getByRole("button", { name: "Guardar e entrar" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Semana 49");

  // The 1 Dec public holiday fills in her hours for the day: 20 h ÷ 5 = 4 h.
  await expect(page.getByText("4 / 20 h")).toBeVisible();
  await page.getByRole("button", { name: "Adicionar projeto" }).click();
  const option = page
    .getByRole("dialog", { name: "Adicionar projeto" })
    .getByRole("group", { name: "Projetos da sua equipa" })
    .getByRole("button")
    .first();
  const [title, sub] = await option.locator("span").allTextContents();
  const project = `${title} · ${sub.split(" · ")[1]}`;
  await option.click();

  // Friday 4 Dec is still in the future (today is Thursday 3): hours in advance.
  for (const day of ["Seg 30", "Qua 2", "Qui 3", "Sex 4"]) {
    await page.getByLabel(`${project}, ${day}, horas`).fill("4");
  }
  await expect(page.getByText("20 / 20 h")).toBeVisible();
  await expect(page.getByTestId("week-status")).toHaveText("completa");
  await page.getByRole("button", { name: "Submeter semana" }).click();
  await expect(page.getByRole("region", { name: "Avisos" })).toContainText("Semana 49 submetida");
  await expect(page.getByRole("button", { name: "Semana submetida" })).toBeDisabled();
});
