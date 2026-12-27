import { expect, test, type Page } from "@playwright/test";
import { PANEL_DEVELOPER } from "./constants";
import { signIn } from "./helpers";

// Developer panel with the seed companies exactly as they come out of the seed (Developer.dc.html,
// today = 3 Dec 2026). Runs before all the others (Playwright project "seed"): other tests sign in
// to these companies and change the last activity and the users.
const row = (page: Page, name: string) => page.getByTestId("company-row").filter({ hasText: name });

test("companies as in the prototype: statuses, notes, users and activity", async ({ page }) => {
  await signIn(page, PANEL_DEVELOPER);
  await expect(page).toHaveURL(/\/pt\/developer$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Empresas");
  await expect(
    page.getByText("Contas da plataforma. Daqui não se veem horas, custos nem projetos"),
  ).toBeVisible();
  await expect(page.getByRole("group", { name: "Empresas ativas" })).toBeVisible();
  await expect(page.getByRole("group", { name: "Suspensas ou a encerrar" })).toContainText("1");

  const geo = row(page, "Geocontenção Norte, Lda.");
  await expect(geo).toContainText("Admin: Marta Ferreira · marta.ferreira@geonorte.example");
  await expect(geo).toContainText("Ativa");
  await expect(geo).toContainText("12");
  await expect(geo).toContainText("18 nov 2026");
  await expect(geo).toContainText("Ontem, 18:05");

  const atelier = row(page, "Atelier Estrutura+");
  await expect(atelier).toContainText("Em configuração");
  await expect(atelier).toContainText("O admin ainda não entrou");
  await expect(atelier).toContainText("1 convite pendente");
  await expect(atelier).toContainText("—");

  const vouga = row(page, "Hidrotécnica do Vouga");
  await expect(vouga).toContainText("Suspensa");
  await expect(vouga).toContainText("Desde 28 nov 2026");
  await expect(vouga).toContainText("27 nov 2026");

  const example = row(page, "Engenharia Exemplo, Lda.").filter({
    hasText: "carlos.mendes@empresa.example",
  });
  await expect(example).toContainText("7");
  await expect(example).toContainText("1 convite pendente");

  // Search and filter by status.
  await page.getByRole("searchbox", { name: "Procurar empresa" }).fill("paula");
  await expect(page.getByTestId("company-row")).toHaveCount(1);
  await expect(page.getByTestId("company-row")).toContainText("Hidrotécnica do Vouga");
  await page.getByRole("searchbox", { name: "Procurar empresa" }).fill("");
  await page.getByRole("combobox", { name: "Estado" }).click();
  await page.getByRole("option", { name: "Em configuração" }).click();
  await expect(page.getByTestId("company-row")).toHaveCount(1);
  await page.getByRole("searchbox", { name: "Procurar empresa" }).fill("nada disto");
  await expect(page.getByText("Nenhuma empresa corresponde à pesquisa.")).toBeVisible();
});
