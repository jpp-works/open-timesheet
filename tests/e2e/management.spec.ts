import { expect, test, type Page } from "@playwright/test";
import { SHELL_DOMAINS } from "./constants";
import { countEmails, signIn, waitForEmail } from "./helpers";

// Management (Gestao.dc.html), with a separate copy of the sample company. In series: there is only
// one admin, and a new sign-in cancels the code of another sign-in by the same person.
test.describe.configure({ mode: "serial" });
const email = (name: string) => `${name}@${SHELL_DOMAINS.management}`;
const tabs = (page: Page) => page.getByRole("navigation", { name: "Área de gestão" });

test("tabs per role and with their own address", async ({ page, browser }) => {
  await signIn(page, email("carlos.mendes"));
  await page.goto("/pt/gestao");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Gestão");
  await expect(page.getByText("Pessoas, projetos e regras da empresa.")).toBeVisible();
  await expect(tabs(page).getByRole("link")).toHaveText([
    "Utilizadores",
    "Projetos e fases",
    "Calendário e ausências",
    "Definições",
  ]);
  await expect(tabs(page).getByRole("link", { name: "Utilizadores" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await tabs(page).getByRole("link", { name: "Definições" }).click();
  await expect(page).toHaveURL(/\/pt\/gestao\?separador=definicoes$/);
  await expect(tabs(page).getByRole("link", { name: "Definições" })).toHaveAttribute(
    "aria-current",
    "page",
  );

  // The PM only sees Projects and phases, even when asking for another tab.
  const pm = await browser.newPage();
  await signIn(pm, email("pedro.matos"));
  await pm.goto("/pt/gestao?separador=utilizadores");
  await expect(tabs(pm).getByRole("link")).toHaveText(["Projetos e fases"]);
  await expect(tabs(pm).getByRole("link", { name: "Projetos e fases" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await pm.close();
});

test("users: search, filters and columns as in the prototype", async ({ page }) => {
  await signIn(page, email("carlos.mendes"));
  await page.goto("/pt/gestao?separador=utilizadores");
  await expect(page.getByTestId("users-count")).toHaveText(
    "9 pessoas · 7 ativas · 1 convite pendente",
  );
  const rows = page.getByRole("table").locator("tbody tr");
  // By default, active and invited people (without Tiago, inactive).
  await expect(rows).toHaveCount(8);
  const ana = rows.filter({ hasText: "Ana Ribeiro" });
  await expect(ana.getByRole("cell")).toHaveText([
    "Utilizador",
    "38 €/h",
    "40 h",
    "25 dias",
    "Ativo",
    "Editar",
  ]);
  await expect(ana).toContainText("Engenheira de estruturas · ana.ribeiro@");
  await expect(rows.filter({ hasText: "Inês Lopes" })).toContainText("20 hpart-time");
  await expect(rows.filter({ hasText: "Inês Lopes" })).toContainText("Convite enviado");

  await page.getByRole("searchbox").fill("rui");
  await expect(rows).toHaveCount(1);
  await page.getByRole("searchbox").fill("");

  await page.getByRole("combobox", { name: "Acesso" }).click();
  await page.getByRole("option", { name: "Project manager" }).click();
  await expect(rows.locator("th")).toContainText(["Pedro Matos", "Rui Costa", "Sofia Almeida"]);
  await expect(rows).toHaveCount(3);
  await page.getByRole("combobox", { name: "Acesso" }).click();
  await page.getByRole("option", { name: "Todos os acessos" }).click();

  await page.getByRole("combobox", { name: "Estado" }).click();
  await page.getByRole("option", { name: "Inativos" }).click();
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("Tiago Faria");
  await page.getByRole("searchbox").fill("ninguém");
  await expect(page.getByText("Nenhum utilizador corresponde à pesquisa.")).toBeVisible();
});

test("creating and editing users, with the safeguards", async ({ page }) => {
  await signIn(page, email("carlos.mendes"));
  await page.goto("/pt/gestao?separador=utilizadores");
  const toasts = page.getByRole("region", { name: "Avisos" });

  // New user: validations and email invitation.
  await page.getByRole("button", { name: "Novo utilizador" }).click();
  const sheet = page.getByRole("dialog", { name: "Novo utilizador" });
  await expect(sheet).toContainText("A pessoa recebe um email com uma password temporária");
  await sheet.getByRole("button", { name: "Criar e enviar convite" }).click();
  await expect(sheet).toContainText("Indique o nome.");
  await expect(sheet).toContainText("Indique um valor em euros, ex.: 38 ou 37,50.");
  await sheet.getByLabel("Nome").fill("Bruno Sousa");
  await sheet.getByLabel("Email").fill(email("bruno.sousa"));
  await sheet.getByLabel("Função").fill("Engenheiro civil");
  await sheet.getByLabel("Custo/hora base").fill("31,5");
  const before = await countEmails(email("bruno.sousa"), "invitation");
  await sheet.getByRole("button", { name: "Criar e enviar convite" }).click();
  await expect(toasts).toContainText("Convite enviado");
  await expect(toasts).toContainText("Bruno recebe um email com uma password temporária.");
  const invitation = await waitForEmail(email("bruno.sousa"), "invitation", before);
  expect(invitation.subject).toBe("Convite para o Timesheet · Engenharia Exemplo, Lda.");
  const rows = page.getByRole("table").locator("tbody tr");
  await expect(rows.filter({ hasText: "Bruno Sousa" })).toContainText("31,50 €/h");
  await expect(rows.filter({ hasText: "Bruno Sousa" })).toContainText("Convite enviado");

  // Edit Ana.
  await page.getByRole("button", { name: "Editar Ana Ribeiro" }).click();
  const edit = page.getByRole("dialog", { name: "Editar utilizador" });
  await expect(edit.getByLabel("Nome")).toHaveValue("Ana Ribeiro");
  await expect(edit).toContainText("Fases onde trabalha");
  await expect(edit).toContainText("Ponte pedonal do Freixo");
  await edit.getByLabel("Custo/hora base").fill("40");
  await edit.getByRole("button", { name: "Guardar" }).click();
  await expect(toasts).toContainText("Utilizador atualizado");
  await expect(rows.filter({ hasText: "Ana Ribeiro" })).toContainText("40 €/h");

  // Part-time from the following Monday: the list shows what is already scheduled.
  await page.getByRole("button", { name: "Editar Ana Ribeiro" }).click();
  await edit.getByLabel("Horas por semana").fill("20");
  await expect(edit.getByLabel("A partir de")).toHaveValue("2026-12-07");
  await edit.getByRole("button", { name: "Guardar" }).click();
  await expect(edit).toBeHidden();
  await expect(rows.filter({ hasText: "Ana Ribeiro" })).toContainText("40 h");
  await expect(rows.filter({ hasText: "Ana Ribeiro" })).toContainText("20 h a partir de 7 dez");
  // The mouse was left over the notices (bottom corner, where "Guardar" was) and with the mouse
  // over them they do not close; stacked, they cover the bottom of the table. Move away and wait
  // for them to leave.
  await page.mouse.move(0, 0);
  await expect(toasts.getByRole("listitem")).toHaveCount(0, { timeout: 10_000 });

  // Pedro is still a PM: warns and does not allow the access to be removed.
  await page.getByRole("button", { name: "Editar Pedro Matos" }).click();
  const pedro = page.getByRole("dialog", { name: "Editar utilizador" });
  await pedro.getByRole("combobox", { name: "Acesso" }).click();
  await page.getByRole("option", { name: "Utilizador" }).click();
  await expect(pedro).toContainText("É project manager de 3 projetos.");
  await pedro.getByRole("button", { name: "Guardar" }).click();
  await expect(pedro.getByRole("alert")).toHaveText(
    "Ainda é project manager de projetos. Indique outro project manager nesses projetos antes de lhe retirar o acesso de project manager.",
  );
});

test("the user panel comes back clean after creating or cancelling", async ({ page }) => {
  await signIn(page, email("carlos.mendes"));
  await page.goto("/pt/gestao?separador=utilizadores");
  const toasts = page.getByRole("region", { name: "Avisos" });

  // Creates a part-time PM; the next panel inherits nothing from her (6 Nov 2026 trial).
  await page.getByRole("button", { name: "Novo utilizador" }).click();
  const sheet = page.getByRole("dialog", { name: "Novo utilizador" });
  await sheet.getByLabel("Nome").fill("Carla Nova");
  await sheet.getByLabel("Email").fill(email("carla.nova"));
  await sheet.getByLabel("Função").fill("Arquiteta");
  await sheet.getByRole("combobox", { name: "Acesso" }).click();
  await page.getByRole("option", { name: "Project manager" }).click();
  await expect(sheet.getByLabel("A partir de")).toBeHidden();
  await sheet.getByLabel("Horas por semana").fill("20");
  // With part-time, you choose when it starts counting (by default, this week's Monday).
  await expect(sheet.getByLabel("A partir de")).toBeVisible();
  await sheet.getByLabel("Custo/hora base").fill("30");
  await sheet.getByRole("button", { name: "Criar e enviar convite" }).click();
  await expect(toasts).toContainText("Convite enviado");
  await expect(sheet).toBeHidden();

  await page.getByRole("button", { name: "Novo utilizador" }).click();
  await expect(sheet.getByLabel("Nome")).toHaveValue("");
  await expect(sheet.getByLabel("Email")).toHaveValue("");
  await expect(sheet.getByLabel("Função")).toHaveValue("");
  await expect(sheet.getByRole("combobox", { name: "Acesso" })).toHaveText("Utilizador");
  await expect(sheet.getByLabel("Horas por semana")).toHaveValue("");
  await expect(sheet.getByLabel("Custo/hora base")).toHaveValue("");
  await sheet.getByRole("button", { name: "Cancelar" }).click();

  // Edit and cancel: on reopening, the data is the saved one.
  await page.getByRole("button", { name: "Editar Ana Ribeiro" }).click();
  const edit = page.getByRole("dialog", { name: "Editar utilizador" });
  await edit.getByLabel("Nome").fill("Outro nome");
  await edit.getByRole("button", { name: "Cancelar" }).click();
  await expect(edit).toBeHidden();
  await page.getByRole("button", { name: "Editar Ana Ribeiro" }).click();
  await expect(edit.getByLabel("Nome")).toHaveValue("Ana Ribeiro");
});

test("reset password, deactivate and anonymise", async ({ page }) => {
  await signIn(page, email("carlos.mendes"));
  await page.goto("/pt/gestao?separador=utilizadores");
  const toasts = page.getByRole("region", { name: "Avisos" });
  const sheet = page.getByRole("dialog", { name: "Editar utilizador" });
  const rows = page.getByRole("table").locator("tbody tr");

  // Reset password: email with a temporary password.
  await page.getByRole("button", { name: "Editar Rui Costa" }).click();
  const before = await countEmails(email("rui.costa"), "temporaryPassword");
  await sheet.getByRole("button", { name: "Repor password" }).click();
  await expect(toasts).toContainText("Password reposta");
  await expect(toasts).toContainText("Rui recebe um email com uma password temporária.");
  await waitForEmail(email("rui.costa"), "temporaryPassword", before);
  await expect(sheet).toContainText("desative primeiro a conta e guarde");
  await sheet.getByRole("button", { name: "Cancelar" }).click();

  // Deactivate João.
  await page.getByRole("button", { name: "Editar João Teixeira" }).click();
  await sheet.getByRole("switch", { name: "Conta ativa" }).click();
  await sheet.getByRole("button", { name: "Guardar" }).click();
  await expect(toasts).toContainText("Utilizador atualizado");
  await expect(rows.filter({ hasText: "João Teixeira" })).toHaveCount(0);

  // Anonymise, with the name as confirmation.
  await page.getByRole("combobox", { name: "Estado" }).click();
  await page.getByRole("option", { name: "Inativos" }).click();
  await page.getByRole("button", { name: "Editar João Teixeira" }).click();
  await expect(sheet).toContainText('O nome e o email passam a "Ex-colaborador 1"');
  await sheet.getByRole("button", { name: "Anonimizar", exact: true }).click();
  const confirm = sheet.getByRole("button", { name: "Anonimizar definitivamente" });
  await sheet.getByLabel('Escreva "João Teixeira" para confirmar').fill("João");
  await expect(confirm).toBeDisabled();
  await sheet.getByLabel('Escreva "João Teixeira" para confirmar').fill("João Teixeira");
  await confirm.click();
  await expect(toasts).toContainText("Dados anonimizados");
  await expect(toasts).toContainText("Passa a aparecer como Ex-colaborador 1.");
  const anonymized = rows.filter({ hasText: "Ex-colaborador 1" });
  await expect(anonymized).toContainText("Anonimizado");
  await expect(anonymized.getByRole("button", { name: "Editar Ex-colaborador 1" })).toBeDisabled();
  await expect(page.getByRole("table")).not.toContainText("João Teixeira");
});

test("projects and phases: close, reopen and save changes", async ({ page }) => {
  await signIn(page, email("carlos.mendes"));
  await page.goto("/pt/gestao?separador=projetos");
  const toasts = page.getByRole("region", { name: "Avisos" });
  const list = page.getByRole("region", { name: "Projetos" });
  await expect(list.getByRole("link")).toHaveCount(8);
  await list.getByRole("searchbox").fill("freixo");
  await list.getByRole("link", { name: /Ponte pedonal do Freixo/ }).click();
  await expect(page).toHaveURL(/separador=projetos&projeto=/);
  const project = page.getByRole("region", { name: "Dados do projeto" });
  await expect(project.getByRole("heading", { level: 2 })).toHaveText("Ponte pedonal do Freixo");
  await expect(project).toContainText("Pedro Matos");

  const phases = page.getByRole("region", { name: "Fases" });
  const row = (name: string) => phases.locator("tbody tr").filter({ hasText: name });
  await expect(row("Estudo prévio")).toContainText("Fechada");
  // With hours pending approval it does not close.
  await row("Projeto de execução").getByRole("button", { name: "Fechar" }).click();
  await expect(toasts).toContainText("Ainda não pode fechar");
  await expect(toasts).toContainText(
    "2026-014-Projeto de execução tem 4 semanas de horas por aprovar.",
  );
  await row("Assistência em obra").getByRole("button", { name: "Fechar" }).click();
  await expect(toasts).toContainText("Fase fechada");
  await expect(row("Assistência em obra")).toContainText("Fechada");
  await row("Assistência em obra").getByRole("button", { name: "Reabrir" }).click();
  await expect(toasts).toContainText("Fase reaberta");
  await expect(row("Assistência em obra")).toContainText("Ativa");

  // Draft: margin, PM, new phase with a team.
  const save = page.getByRole("button", { name: "Guardar alterações" });
  await expect(save).toBeDisabled();
  await project.getByRole("textbox").fill("95");
  await expect(page.getByText("Há alterações por guardar")).toBeVisible();
  await save.click();
  await expect(
    page.getByRole("alert").filter({ hasText: "A margem é uma percentagem" }),
  ).toBeVisible();
  await project.getByRole("textbox").fill("30");
  await project.getByRole("combobox", { name: "+ Adicionar project manager" }).click();
  await page.getByRole("option", { name: "Sofia Almeida" }).click();
  await phases.getByRole("button", { name: "Nova fase" }).click();
  await phases.getByLabel("Nome da fase").fill("Fase adicional 01");
  await phases.getByLabel("Valor (€, sem IVA)").fill("5000");
  await phases.getByRole("button", { name: "Criar fase" }).click();
  await expect(row("Fase adicional 01")).toContainText("Por guardar");
  const team = page.getByRole("region", { name: "Equipa da fase" });
  await expect(team).toContainText("2026-014-Fase adicional 01");
  await team.getByRole("combobox", { name: "+ Adicionar pessoa" }).click();
  await page.getByRole("option", { name: /^Ana Ribeiro/ }).click();
  await expect(team.getByLabel("Custo/hora de Ana Ribeiro nesta fase")).not.toHaveValue("");
  await save.click();
  await expect(toasts).toContainText("Alterações guardadas");
  await expect(toasts).toContainText("2026-014 · Ponte pedonal do Freixo.");
  // Already saved, without reloading: the new phase becomes active and nothing stays "por guardar"
  // (unsaved; 6 Nov 2026 trial: it still said "Por guardar" until the page was reloaded).
  await expect(row("Fase adicional 01")).toContainText("Ativa");
  await expect(page.getByText("Há alterações por guardar")).toBeHidden();
  await expect(save).toBeDisabled();
  await expect(team).toContainText("2026-014-Fase adicional 01");

  await page.reload();
  await expect(project.getByRole("textbox")).toHaveValue("30");
  await expect(project).toContainText("Sofia Almeida");
  await expect(row("Fase adicional 01")).toContainText("Ativa");
  await expect(row("Fase adicional 01")).toContainText("1 pessoa");
  await expect(page.getByRole("button", { name: "Guardar alterações" })).toBeDisabled();
});

test("new project in a single step, with PM and first phase", async ({ page }) => {
  await signIn(page, email("carlos.mendes"));
  await page.goto("/pt/gestao?separador=projetos");
  const toasts = page.getByRole("region", { name: "Avisos" });
  await page.getByRole("button", { name: "Novo projeto" }).click();
  const sheet = page.getByRole("dialog", { name: "Novo projeto" });
  await expect(sheet.getByLabel("Código")).toHaveValue("2026-024");
  await expect(sheet.getByLabel("Margem alvo")).toHaveValue("25");

  // Validation in the browser: name, client, PM and phase missing.
  await sheet.getByRole("button", { name: "Criar projeto" }).click();
  await expect(sheet).toContainText("Indique o nome do projeto.");
  await expect(sheet).toContainText("Indique pelo menos um project manager.");

  await sheet.getByLabel("Código").fill("2026-014");
  await sheet.getByLabel("Nome", { exact: true }).fill("Escola básica de Lordelo");
  await sheet.getByLabel("Cliente").fill("Câmara Municipal do Porto");
  await sheet.getByRole("combobox", { name: "Project manager" }).click();
  await page.getByRole("option", { name: "Pedro Matos" }).click();
  await sheet.getByLabel("Nome da fase").fill("Estudo prévio");
  await sheet.getByLabel("Valor (€, sem IVA)").fill("18000");
  await sheet.getByRole("combobox", { name: "+ Adicionar pessoa" }).click();
  await page.getByRole("option", { name: /^Ana Ribeiro/ }).click();
  await expect(sheet.getByLabel("Custo/hora de Ana Ribeiro nesta fase")).not.toHaveValue("");
  // The code already exists: the server refuses.
  await sheet.getByRole("button", { name: "Criar projeto" }).click();
  await expect(sheet).toContainText("Já existe um projeto com este código.");

  await sheet.getByLabel("Código").fill("2026-024");
  await sheet.getByRole("button", { name: "Criar projeto" }).click();
  await expect(sheet).toBeHidden();
  await expect(toasts).toContainText("Projeto criado");
  await expect(toasts).toContainText("2026-024 · Escola básica de Lordelo.");
  const project = page.getByRole("region", { name: "Dados do projeto" });
  await expect(project.getByRole("heading", { level: 2 })).toHaveText("Escola básica de Lordelo");
  await expect(project).toContainText("Pedro Matos");
  const phases = page.getByRole("region", { name: "Fases" });
  await expect(phases.locator("tbody tr")).toHaveCount(1);
  await expect(phases.locator("tbody tr")).toContainText("1 pessoa");
  await expect(page.getByRole("region", { name: "Projetos" }).getByRole("link")).toHaveCount(9);
});

test("PM: only their projects; team, hourly cost and phases, without margin or PM", async ({
  page,
}) => {
  await signIn(page, email("pedro.matos"));
  await page.goto("/pt/gestao?separador=projetos");
  const toasts = page.getByRole("region", { name: "Avisos" });
  const list = page.getByRole("region", { name: "Projetos" });
  // 2026-011, 2026-014, 2026-021 and the 2026-024 created in the previous test.
  await expect(list.getByRole("link")).toHaveCount(4);
  await expect(list).not.toContainText("Breiner");
  await expect(page.getByRole("button", { name: "Novo projeto" })).toHaveCount(0);

  // Margin and PM read-only; no "Nova fase".
  await list.getByRole("link", { name: /Ponte pedonal do Freixo/ }).click();
  const project = page.getByRole("region", { name: "Dados do projeto" });
  await expect(project.getByRole("heading", { level: 2 })).toHaveText("Ponte pedonal do Freixo");
  await expect(project.getByTestId("target-margin")).toHaveText("30 %");
  await expect(project.getByRole("textbox")).toHaveCount(0);
  await expect(project.getByRole("combobox")).toHaveCount(0);
  await expect(project.getByRole("button", { name: /Remover .* de project manager/ })).toHaveCount(
    0,
  );
  await expect(project).toContainText("Só o admin muda a margem, os project managers e as fases.");
  const phases = page.getByRole("region", { name: "Fases" });
  await expect(phases.getByRole("button", { name: "Nova fase" })).toHaveCount(0);

  // Close and reopen a phase.
  const row = (name: string) => phases.locator("tbody tr").filter({ hasText: name });
  await row("Assistência em obra").getByRole("button", { name: "Fechar" }).click();
  await expect(toasts).toContainText("Fase fechada");
  await row("Assistência em obra").getByRole("button", { name: "Reabrir" }).click();
  await expect(toasts).toContainText("Fase reaberta");

  // Team and hourly cost.
  await row("Projeto de execução")
    .getByRole("button", { name: /Projeto de execução/ })
    .click();
  const team = page.getByRole("region", { name: "Equipa da fase" });
  await team.getByLabel("Custo/hora de Ana Ribeiro nesta fase").fill("41");
  await page.getByRole("button", { name: "Guardar alterações" }).click();
  await expect(toasts).toContainText("Alterações guardadas");
  await page.reload();
  await row("Projeto de execução")
    .getByRole("button", { name: /Projeto de execução/ })
    .click();
  await expect(team.getByLabel("Custo/hora de Ana Ribeiro nesta fase")).toHaveValue("41");
});

test("calendar and absences: days, absence types and internal activities", async ({ page }) => {
  await signIn(page, email("carlos.mendes"));
  await page.goto("/pt/gestao?separador=calendario");
  const toasts = page.getByRole("region", { name: "Avisos" });
  const days = page.getByRole("region", { name: "Feriados e dias da empresa" });
  const rows = days.locator("tbody tr");
  await expect(rows).toHaveCount(16);
  await expect(days).toContainText("16 dias em 2026, 12 em dias úteis.");
  await expect(rows.filter({ hasText: "São João" })).toContainText("24 jun");
  await expect(rows.filter({ hasText: "São João" })).toContainText("Municipal");
  await expect(rows.filter({ hasText: "Natal" })).toContainText("Nacional");
  await expect(
    rows.filter({ hasText: "Natal" }).getByRole("img", { name: "Carregado automaticamente" }),
  ).toBeVisible();

  // Company day: warns if the date is already set.
  await days.getByRole("button", { name: "Adicionar dia" }).click();
  await days.getByLabel("Data").fill("2026-12-25");
  await days.getByLabel("Nome").fill("Natal da empresa");
  await expect(days).toContainText("Já existe um dia marcado nessa data.");
  await expect(days.getByRole("button", { name: "Adicionar", exact: true })).toBeDisabled();
  await days.getByLabel("Data").fill("2026-12-24");
  await days.getByRole("combobox", { name: "Tipo" }).click();
  await page.getByRole("option", { name: "Dia da empresa" }).click();
  await expect(days).toContainText("Vale só para 2026.");
  // On 24 Dec there are already vacation and absences recorded: the day cannot be set (decided on
  // 13 Nov 2026).
  await days.getByRole("button", { name: "Adicionar", exact: true }).click();
  await expect(toasts).toContainText("Já há horas, ausências ou férias registadas nesse dia.");
  await days.getByLabel("Data").fill("2026-12-18");
  await days.getByRole("button", { name: "Adicionar", exact: true }).click();
  await expect(toasts).toContainText("Dia adicionado");
  await expect(toasts).toContainText("Natal da empresa fica bloqueado na grelha de todos.");
  await expect(rows).toHaveCount(17);
  await days.getByRole("button", { name: "Remover Natal da empresa" }).click();
  await expect(toasts).toContainText("Dia removido");
  await expect(rows).toHaveCount(16);

  // Year arrows: in 2027 the 2026 company days do not appear.
  await days.getByRole("link", { name: "Ano seguinte" }).click();
  await expect(page).toHaveURL(/ano=2027/);
  await expect(rows).toHaveCount(14);
  await expect(rows.filter({ hasText: "São João" })).toContainText("24 jun");

  // Absence types: no approval switch; Férias cannot be removed.
  const types = page.getByRole("region", { name: "Tipos de ausência" });
  await expect(types.getByRole("switch")).toHaveCount(0);
  await expect(types.getByRole("button", { name: "Remover Férias" })).toHaveCount(0);
  await types.getByLabel("Novo tipo de ausência").fill("Casamento");
  await types.getByRole("button", { name: "Adicionar" }).click();
  await expect(toasts).toContainText("Tipo de ausência criado");
  await expect(types.getByRole("listitem").filter({ hasText: "Casamento" })).toBeVisible();
  await types.getByLabel("Novo tipo de ausência").fill("casamento");
  await expect(types.getByRole("button", { name: "Adicionar" })).toBeDisabled();
  await types.getByRole("button", { name: "Remover Casamento" }).click();
  await expect(toasts).toContainText("Casamento deixa de aparecer na grelha.");
  await expect(types.getByRole("listitem").filter({ hasText: "Casamento" })).toHaveCount(0);

  // Internal activities.
  const activities = page.getByRole("region", { name: "Atividades internas" });
  await activities.getByLabel("Nova atividade interna").fill("Propostas");
  await activities.getByLabel("Nova atividade interna").press("Enter");
  await expect(toasts).toContainText("Atividade interna criada");
  await expect(activities.getByRole("listitem")).toHaveCount(3);
});

// 1×1 pixel PNG.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

test("settings: working time with an effective date, traffic light and logo", async ({ page }) => {
  await signIn(page, email("carlos.mendes"));
  await page.goto("/pt/gestao?separador=definicoes");
  const toasts = page.getByRole("region", { name: "Avisos" });
  const save = page.getByRole("button", { name: "Guardar definições" });
  await expect(page.getByLabel("Nome da empresa")).toHaveValue("Engenharia Exemplo, Lda.");
  await expect(page.getByLabel("Horas por dia útil")).toHaveValue("8");
  await expect(page.getByText("h · 40 h por semana")).toBeVisible();
  await expect(page.getByLabel("Máximo de horas por dia")).toHaveValue("10");
  await expect(page.getByTestId("traffic-preview")).toContainText("41,9 %, fica verde.");
  await expect(page.getByTestId("traffic-preview")).toContainText("112,2 %, fica vermelha.");
  await expect(save).toBeDisabled();

  // Validations while typing and "Descartar" (discard).
  await page.getByLabel("Excedido acima de").fill("70");
  await expect(
    page.getByText("O limite de atenção tem de ser inferior ao de excedido"),
  ).toBeVisible();
  await expect(page.getByText("Há alterações por guardar")).toBeVisible();
  await page.getByRole("button", { name: "Descartar" }).click();
  await expect(page.getByLabel("Excedido acima de")).toHaveValue("100");
  await expect(save).toBeDisabled();

  // Hours per working day with an effective date; turning overtime off hides the maximum.
  await page.getByLabel("Horas por dia útil").fill("7,5");
  await expect(page.getByText("h · 37,5 h por semana")).toBeVisible();
  await expect(page.getByLabel("A partir de", { exact: true })).toHaveValue("2026-12-07");
  await page.getByRole("switch", { name: "Horas extra", exact: true }).click();
  await expect(page.getByLabel("Máximo de horas por dia")).toHaveCount(0);
  await page.getByRole("switch", { name: "Registar ao fim de semana" }).click();
  await expect(page.getByRole("switch", { name: "Conta como horas extra" })).toBeVisible();
  await page.getByLabel("Atenção a partir de").fill("40");
  await expect(page.getByTestId("traffic-preview")).toContainText("41,9 %, fica amarela.");
  await save.click();
  await expect(toasts).toContainText("Definições guardadas");
  await expect(toasts).toContainText("O horário novo conta a partir de 7 dez");

  await page.reload();
  await expect(page.getByLabel("Horas por dia útil")).toHaveValue("7,5");
  await expect(page.getByLabel("Atenção a partir de")).toHaveValue("40");
  await expect(page.getByRole("switch", { name: "Horas extra", exact: true })).not.toBeChecked();
  await expect(page.getByRole("switch", { name: "Registar ao fim de semana" })).toBeChecked();

  // Logo: PNG or SVG only; appears at once in the top bar.
  const file = page.locator('input[type="file"]');
  await file.setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: Buffer.from("x") });
  await expect(toasts).toContainText("O ficheiro tem de ser PNG ou SVG.");
  await file.setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: PNG });
  await expect(toasts).toContainText("Logótipo carregado");
  const header = page.locator("header:visible");
  await expect(header.getByRole("img", { name: "Engenharia Exemplo, Lda." })).toBeVisible();
  await expect(header.getByTestId("session-company")).toHaveCount(0);
  await page.getByRole("button", { name: "Remover", exact: true }).click();
  await expect(toasts).toContainText("Logótipo removido");
  await expect(header.getByTestId("session-company")).toBeVisible();
});

test("a wide logo fits in the bar, on one line, at 640 and 1024 px", async ({ page }) => {
  await signIn(page, email("carlos.mendes"));
  await page.goto("/pt/gestao?separador=definicoes");
  const toasts = page.getByRole("region", { name: "Avisos" });
  const wide = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="90"><rect width="900" height="90" fill="#345"/></svg>`;
  // Right after opening, the page may not be listening yet: a file chosen then is lost.
  await expect(async () => {
    await page
      .locator('input[type="file"]')
      .setInputFiles({ name: "logo.svg", mimeType: "image/svg+xml", buffer: Buffer.from(wide) });
    await expect(toasts).toContainText("Logótipo carregado", { timeout: 2_000 });
  }).toPass({ timeout: 15_000 });
  const header = page.locator("header:visible");
  const logo = header.getByRole("img", { name: "Engenharia Exemplo, Lda." });
  for (const [width, max] of [
    [640, 160],
    [1024, 112],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    await expect(logo).toBeVisible();
    const box = (await logo.boundingBox())!;
    expect(box.width, `${width} px`).toBeGreaterThan(40);
    expect(box.width, `${width} px`).toBeLessThanOrEqual(max);
    expect((await header.boundingBox())!.height, `${width} px`).toBeLessThanOrEqual(65);
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole("button", { name: "Remover", exact: true }).click();
  await expect(toasts).toContainText("Logótipo removido");
  await expect(header.getByTestId("session-company")).toBeVisible();
});
