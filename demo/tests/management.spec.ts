import { expect, test, type Page } from "@playwright/test";
import ExcelJS from "exceljs";
import { openDemo, openTab, toasts } from "./helpers";

// Demo dashboards, Excel and Management.

const managementTab = (page: Page, name: string) =>
  page.getByRole("navigation", { name: "Área de gestão" }).getByRole("link", { name }).click();
const projectLink = (page: Page) =>
  page
    .getByRole("region", { name: "Projetos" })
    .getByRole("link", { name: "Ponte pedonal do Freixo" });

test("opening a project shows the chart, the phases and the team", async ({ page }) => {
  await openDemo(page);
  await projectLink(page).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Ponte pedonal do Freixo");
  await expect(page.getByTestId("cost-chart")).toBeVisible();
  await expect(page.getByText("Assistência em obra").first()).toBeVisible();
  await expect(page.getByText("Ana Ribeiro").first()).toBeVisible();
});

test("the Excel file downloads and has the numbers on screen", async ({ page }) => {
  await openDemo(page);
  const read = async () => {
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Exportar Excel" }).click(),
    ]);
    const book = new ExcelJS.Workbook();
    await book.xlsx.readFile((await download.path())!);
    return { name: download.suggestedFilename(), book };
  };
  const company = await read();
  expect(company.name).toBe("timesheet-empresa-2026-12-03.xlsx");
  const numbers: unknown[] = [];
  company.book.eachSheet((sheet) =>
    sheet.eachRow((row) => row.eachCell((c) => numbers.push(c.result ?? c.value))),
  );
  expect(numbers).toContain(168_400);
  expect(numbers).toContain(94_100);

  await projectLink(page).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Ponte pedonal do Freixo");
  const project = await read();
  expect(project.name).toBe("timesheet-2026-014-2026-12-03.xlsx");
  expect(project.book.worksheets.map((sheet) => sheet.name)).toContain("Horas aprovadas");
});

test("creating and editing a project", async ({ page }) => {
  await openDemo(page);
  await openTab(page, "Gestão");
  await managementTab(page, "Projetos e fases");
  await page.getByRole("button", { name: "Novo projeto" }).click();
  const sheet = page.getByRole("dialog", { name: "Novo projeto" });
  await sheet.getByLabel("Nome", { exact: true }).fill("Escola básica de Lordelo");
  await sheet.getByLabel("Cliente").fill("Câmara Municipal do Porto");
  await sheet.getByRole("combobox", { name: "Project manager" }).click();
  await page.getByRole("option", { name: "Pedro Matos" }).click();
  await sheet.getByLabel("Nome da fase").fill("Estudo prévio");
  await sheet.getByLabel("Valor (€, sem IVA)").fill("18000");
  await sheet.getByRole("button", { name: "Criar projeto" }).click();
  await expect(sheet).toBeHidden();
  const project = page.getByRole("region", { name: "Dados do projeto" });
  await expect(project.getByRole("heading", { level: 2 })).toHaveText("Escola básica de Lordelo");

  await project.getByRole("textbox").fill("30");
  await page.getByRole("button", { name: "Guardar alterações" }).click();
  await expect(toasts(page)).toContainText("Alterações guardadas");

  await openTab(page, "Dashboard");
  await expect(page.getByRole("region", { name: "Projetos" })).toContainText(
    "Escola básica de Lordelo",
  );
});

test("anonymising a person", async ({ page }) => {
  await openDemo(page);
  await openTab(page, "Gestão");
  const sheet = page.getByRole("dialog", { name: "Editar utilizador" });
  await page.getByRole("button", { name: "Editar João Teixeira" }).click();
  await sheet.getByRole("switch", { name: "Conta ativa" }).click();
  await sheet.getByRole("button", { name: "Guardar" }).click();
  await expect(sheet).toBeHidden();
  await page.getByRole("combobox", { name: "Estado" }).click();
  await page.getByRole("option", { name: "Inativos" }).click();
  await page.getByRole("button", { name: "Editar João Teixeira" }).click();
  await sheet.getByRole("button", { name: "Anonimizar", exact: true }).click();
  await sheet.getByLabel('Escreva "João Teixeira" para confirmar').fill("João Teixeira");
  await sheet.getByRole("button", { name: "Anonimizar definitivamente" }).click();
  await expect(toasts(page)).toContainText("Dados anonimizados");
  await expect(page.getByRole("table")).toContainText("Ex-colaborador 1");
});

test("creating accounts and changing passwords stay blocked, with a notice", async ({ page }) => {
  await openDemo(page);
  await openTab(page, "Gestão");
  await page.getByRole("button", { name: "Novo utilizador" }).click();
  const sheet = page.getByRole("dialog", { name: "Novo utilizador" });
  await sheet.getByLabel("Nome").fill("Bruno Sousa");
  await sheet.getByLabel("Email").fill("bruno.sousa@example.com");
  await sheet.getByLabel("Função").fill("Engenheiro civil");
  await sheet.getByLabel("Custo/hora base").fill("31,5");
  await sheet.getByRole("button", { name: "Criar e enviar convite" }).click();
  await expect(sheet).toContainText(
    "Na demonstração não é possível criar contas nem enviar emails.",
  );
  await sheet.getByRole("button", { name: "Cancelar" }).click();
  await expect(page.getByRole("table")).not.toContainText("Bruno Sousa");

  await page.getByRole("button", { name: "Editar Rui Costa" }).click();
  const edit = page.getByRole("dialog", { name: "Editar utilizador" });
  await edit.getByRole("button", { name: "Repor password" }).click();
  await expect(toasts(page)).toContainText(
    "Na demonstração não é possível criar contas nem enviar emails.",
  );
});

test("changing settings; uploading a logo stays blocked, with a notice", async ({ page }) => {
  await openDemo(page);
  await openTab(page, "Gestão");
  await managementTab(page, "Definições");
  await page.getByLabel("Nome da empresa").fill("Estruturas do Norte, Lda.");
  await page.getByRole("button", { name: "Guardar definições" }).click();
  await expect(toasts(page)).toContainText("Definições guardadas");
  await managementTab(page, "Utilizadores");
  await managementTab(page, "Definições");
  await expect(page.getByLabel("Nome da empresa")).toHaveValue("Estruturas do Norte, Lda.");

  await page.locator("input[type=file]").setInputFiles({
    name: "logo.png",
    mimeType: "image/png",
    buffer: Buffer.from("89504e470d0a1a0a", "hex"),
  });
  await expect(page.getByText("Na demonstração não se carregam ficheiros.")).toBeVisible();
});
