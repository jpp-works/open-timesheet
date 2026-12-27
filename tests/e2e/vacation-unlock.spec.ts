import { expect, test, type Page } from "@playwright/test";
import { SHELL_DOMAINS } from "./constants";
import { signIn, signOut } from "./helpers";

// Vacation with the same flow as hours, in a separate copy of the sample company; today = 3 Dec
// 2026. In series: Carlos signs in in two tests.
test.describe.configure({ mode: "serial" });

const email = (name: string) => `${name}@${SHELL_DOMAINS.vacationUnlock}`;
const calendar = (page: Page) => page.getByRole("region", { name: "Férias 2026" });
const dayButton = (page: Page, date: string) =>
  calendar(page).locator(`button[data-date="${date}"]`);
const toasts = (page: Page) => page.getByRole("region", { name: "Avisos" });

test("withdrawing a pending request returns the days to the balance", async ({ page }) => {
  await signIn(page, email("joao.teixeira"));
  const balance = page.getByTestId("vacation-balance");
  const before = await balance.textContent();

  await dayButton(page, "2026-12-16").click();
  await dayButton(page, "2026-12-17").click();
  await calendar(page).getByRole("button", { name: "Submeter férias" }).click();
  await expect(toasts(page)).toContainText("Pedido de férias submetido");
  await expect(dayButton(page, "2026-12-16")).toHaveAttribute("title", /^Férias em aprovação/);

  // One click on a day of the request selects the whole request.
  await dayButton(page, "2026-12-16").click();
  await expect(dayButton(page, "2026-12-17")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("vacation-selection")).toHaveText("Pedido de 2 dias em aprovação");
  await calendar(page).getByRole("button", { name: "Retirar pedido" }).click();
  await expect(toasts(page)).toContainText("Pedido retirado");
  await expect(toasts(page)).toContainText("2 dias voltaram ao saldo.");
  await expect(balance).toHaveText(before!);
  await expect(dayButton(page, "2026-12-16")).not.toHaveAttribute("title", /Férias/);
});

test("requesting the unlock of a past vacation day; the admin approves and the day returns to the grid", async ({
  page,
}) => {
  // Long: three sign-ins with a code (CI on main ran out of its 30 s here, Nov 2026).
  test.slow();
  // Marta was on vacation from 20 to 31 Jul; the 20th turned out to be a working day.
  await signIn(page, email("marta.silva"));
  await expect(dayButton(page, "2026-07-20")).toBeEnabled();
  await dayButton(page, "2026-07-20").click();
  await expect(page.getByTestId("vacation-selection")).toHaveText(
    "1 dia de férias para desbloquear",
  );
  const send = calendar(page).getByRole("button", { name: "Pedir desbloqueio" });
  await expect(send).toBeDisabled();
  await calendar(page)
    .getByLabel(/^Motivo do desbloqueio/)
    .fill("Fui chamada para obra.");
  await send.click();
  await expect(toasts(page)).toContainText("Pedido de desbloqueio enviado");
  await expect(dayButton(page, "2026-07-20")).toHaveAttribute(
    "title",
    "Férias aprovadas · desbloqueio pedido",
  );
  await expect(dayButton(page, "2026-07-20")).toBeDisabled();
  await signOut(page);

  // The admin decides in Approvals › Vacation and absences.
  await signIn(page, email("carlos.mendes"));
  await page.goto("/pt/aprovacoes");
  await page
    .getByRole("tablist", { name: "Tipo de pedido" })
    .getByRole("tab", { name: /^Férias e ausências/ })
    .click();
  const card = page.getByRole("region", { name: "Marta Silva · Desbloqueio de férias" });
  await expect(card).toContainText("20 jul · 1 dia");
  await expect(card).toContainText("“Fui chamada para obra.”");
  await card.getByRole("button", { name: "Desbloquear" }).click();
  await expect(toasts(page)).toContainText("Férias desbloqueadas");
  await expect(toasts(page)).toContainText("Marta Silva: 20 jul voltam ao saldo.");
  await signOut(page);

  // Marta: the day left the vacation, in the calendar and in that week's grid.
  await signIn(page, email("marta.silva"));
  await expect(dayButton(page, "2026-07-20")).not.toHaveAttribute("title", /Férias/);
  await page.goto("/pt/horas?semana=2026-W30");
  const vacationRow = page.locator('tr[data-auto="vacation"]');
  await expect(vacationRow.locator("td").nth(0)).toHaveText("");
  await expect(vacationRow.locator("td").nth(1)).not.toHaveText("");
});

test("the admin unlocks one vacation day to set it as a company day", async ({ page }) => {
  await signIn(page, email("carlos.mendes"));
  await page.goto("/pt/gestao?separador=calendario");
  const days = page.getByRole("region", { name: "Feriados e dias da empresa" });
  await days.getByRole("button", { name: "Adicionar dia" }).click();
  await days.getByLabel("Data").fill("2026-12-22");
  await days.getByLabel("Nome").fill("Ponte de Natal");
  await days.getByRole("combobox", { name: "Tipo" }).click();
  await page.getByRole("option", { name: "Dia da empresa" }).click();
  const add = days.getByRole("button", { name: "Adicionar", exact: true });
  await add.click();

  // Rui has approved vacation on that day.
  const block = days.getByRole("group", { name: "Há férias marcadas neste dia" });
  await expect(block).toContainText("Rui Costa · férias aprovadas");
  await block.getByLabel(/^Motivo/).fill("Dia da empresa");
  await block.getByRole("button", { name: "Desbloquear férias de 1 pessoa" }).click();
  await expect(toasts(page)).toContainText("Férias desbloqueadas");
  await expect(toasts(page)).toContainText(
    "Férias de 1 pessoa desbloqueadas. Já pode adicionar o dia.",
  );
  await expect(block).toBeHidden();

  await add.click();
  await expect(toasts(page)).toContainText("Dia adicionado");
  await expect(days.locator("tbody tr").filter({ hasText: "Ponte de Natal" })).toContainText(
    "22 dez",
  );
});
