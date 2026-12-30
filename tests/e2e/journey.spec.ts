import { expect, test, type Page } from "@playwright/test";
import { SHELL_DOMAINS } from "./constants";
import { signIn } from "./helpers";

// Main end-to-end flows (Phase 10), in a separate copy of the sample company: the admin creates a
// project, João records and submits the week, the PM approves and the cost appears on the
// dashboard. Each step only uses what the previous one left.
test.describe.configure({ mode: "serial" });
const email = (name: string) => `${name}@${SHELL_DOMAINS.journey}`;
const PROJECT = "Passadiço do percurso";
const toasts = (page: Page) => page.getByRole("region", { name: "Avisos" });

test("create project → record and submit → approve → dashboard", async ({ browser }) => {
  // Four sign-ins with a code and the whole journey in a single test: in CI, with the others
  // running alongside, it went over the default 30 s.
  test.setTimeout(120_000);
  // 1. The admin creates the project, with Pedro as PM and João in the team.
  const admin = await (await browser.newContext()).newPage();
  await signIn(admin, email("carlos.mendes"));
  await admin.goto("/pt/gestao?separador=projetos");
  await admin.getByRole("button", { name: "Novo projeto" }).click();
  const sheet = admin.getByRole("dialog", { name: "Novo projeto" });
  await sheet.getByLabel("Nome", { exact: true }).fill(PROJECT);
  await sheet.getByLabel("Cliente").fill("Câmara de Teste");
  await sheet.getByRole("combobox", { name: "Project manager" }).click();
  await admin.getByRole("option", { name: "Pedro Matos" }).click();
  await sheet.getByLabel("Nome da fase").fill("Projeto");
  await sheet.getByLabel("Valor (€, sem IVA)").fill("10000");
  await sheet.getByRole("combobox", { name: "+ Adicionar pessoa" }).click();
  await admin.getByRole("option", { name: /^João Teixeira/ }).click();
  await sheet.getByRole("button", { name: "Criar projeto" }).click();
  await expect(toasts(admin)).toContainText("Projeto criado");
  await admin.close();

  // 2. João records 40 h in week 51 in that project and submits.
  const joao = await (await browser.newContext()).newPage();
  await signIn(joao, email("joao.teixeira"));
  await joao.goto("/pt/horas?semana=2026-W51");
  await joao.getByRole("button", { name: "Adicionar projeto" }).click();
  await joao
    .getByRole("dialog", { name: "Adicionar projeto" })
    .getByRole("button", { name: new RegExp(PROJECT) })
    .click();
  await expect(toasts(joao)).toContainText("Linha adicionada");
  for (const day of ["Seg 14", "Ter 15", "Qua 16", "Qui 17", "Sex 18"]) {
    await joao.getByLabel(`${PROJECT} · Projeto, ${day}, horas`).fill("8");
  }
  await expect(joao.getByText("40 / 40 h")).toBeVisible();
  await joao.getByRole("button", { name: "Submeter semana" }).click();
  await expect(toasts(joao)).toContainText("Semana 51 submetida");

  // 3. The PM approves the week.
  const pm = await (await browser.newContext()).newPage();
  await signIn(pm, email("pedro.matos"));
  await pm.goto("/pt/aprovacoes");
  const card = pm.getByRole("region", { name: /^João Teixeira, Semana 51/ });
  await expect(card).toContainText(PROJECT);
  await card.getByRole("button", { name: "Aprovar semana" }).click();
  await expect(toasts(pm)).toContainText("Semana aprovada");

  // 4. The approved cost appears on the PM's dashboard: 40 h × €22 = €880.
  await pm.goto("/pt/dashboard");
  const row = pm
    .getByRole("region", { name: "Projetos" })
    .locator("tbody tr")
    .filter({ hasText: PROJECT });
  await expect(row).toContainText("10 000 €");
  await expect(row).toContainText("880 €");
  await expect(row).toContainText("11,7 %");
  await expect(row).toContainText("Dentro do orçamento");

  // And João sees the week as approved.
  await joao.reload();
  await expect(joao.getByRole("button", { name: "Semana aprovada" })).toBeVisible();
});
