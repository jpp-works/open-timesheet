import { expect, test, type Page } from "@playwright/test";
import { PANEL_DEVELOPER } from "./constants";
import {
  codeFrom,
  countEmails,
  fillSignIn,
  formError,
  measure,
  signIn,
  waitForEmail,
} from "./helpers";

/**
 * Confirming with the emailed code (decided on 6 Nov 2026): "Enviar código", the code that reaches
 * the developer and the action button.
 */
async function confirmWithCode(page: Page, dialogName: string, submit: string) {
  const dialog = page.getByRole("alertdialog", { name: dialogName });
  const before = await countEmails(PANEL_DEVELOPER, "actionCode");
  await dialog.getByRole("button", { name: "Enviar código" }).click();
  const code = codeFrom(await waitForEmail(PANEL_DEVELOPER, "actionCode", before));
  await dialog.getByLabel("Código do email").fill(code);
  await dialog.getByRole("button", { name: submit }).click();
  await expect(dialog).toBeHidden();
}

// Developer panel (Developer.dc.html), with the seed companies and today = 3 Dec 2026. The test
// database also has the other tests' copies of the sample company. The companies as in the
// prototype are in developer-seed.spec.ts, which runs before all the others.
test.describe.configure({ mode: "serial" });
const row = (page: Page, name: string) => page.getByTestId("company-row").filter({ hasText: name });

// The two new-company tests repeat together (in series) when one fails in CI. The previous attempt
// has already created the company and the admin's account, so each repeat uses its own company and
// email. The number goes in the middle of the name: the 1st attempt's name does not fit inside the
// others'.
const attemptCompany = () =>
  test.info().retry
    ? `Estruturas do Norte ${test.info().retry + 1}, Lda.`
    : "Estruturas do Norte, Lda.";
const attemptAdminEmail = () =>
  `rita.sousa${test.info().retry ? test.info().retry + 1 : ""}@estruturas-norte.example`;

test("the panel does not overflow from 360 to 1920 px", async ({ page }) => {
  await signIn(page, PANEL_DEVELOPER);
  for (const width of [360, 540, 1280, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/pt/developer");
    await expect(page.getByTestId("company-row").first()).toBeVisible();
    const result = await measure(page);
    expect(result.overflowing, `${width} px`).toEqual([]);
    expect(result.sideScroll, `${width} px`).toBe(false);
  }
});

test("new company: the admin receives the password, signs in and the company becomes active", async ({
  page,
  browser,
}) => {
  // Long: three sign-ins with a code, creating the company and sending emails.
  test.slow();
  const name = attemptCompany();
  const adminEmail = attemptAdminEmail();
  await signIn(page, PANEL_DEVELOPER);
  await page.getByRole("button", { name: "Nova empresa" }).click();
  const sheet = page.getByRole("dialog", { name: "Nova empresa" });
  await expect(sheet).toContainText("EUR (€)");
  await sheet.getByRole("button", { name: "Criar e enviar convite" }).click();
  await expect(sheet).toContainText("Indique o nome da empresa");
  await sheet.getByLabel("Nome da empresa").fill(name);
  await sheet.getByLabel("Nome", { exact: true }).fill("Rita Sousa");
  // An email that already has an account on the platform will not do.
  await sheet.getByLabel("Email").fill("carlos.mendes@empresa.example");
  await sheet.getByRole("button", { name: "Criar e enviar convite" }).click();
  await expect(sheet).toContainText("Este email já tem conta na plataforma.");
  const before = await countEmails(adminEmail, "companyAdmin");
  await sheet.getByLabel("Email").fill(adminEmail);
  await sheet.getByRole("button", { name: "Criar e enviar convite" }).click();
  // Creating the company and sending the invitation takes time in CI, so the wait is longer here.
  await expect(sheet).toBeHidden({ timeout: 45_000 });
  const toasts = page.getByRole("region", { name: "Avisos" });
  await expect(toasts).toContainText("Empresa criada");
  await expect(toasts).toContainText("Rita Sousa recebe um email com uma password temporária.");
  const created = row(page, name);
  await expect(created).toContainText("Em configuração");
  await expect(created).toContainText("O admin ainda não entrou");

  // While suspended, the invitation still counts on the card, as in the row (6 Nov 2026 trial: the
  // card went to 0 and the row still said "1 convite pendente"). Reactivating goes back to "Em
  // configuração", because the admin has not signed in yet.
  const invites = page.getByRole("group", { name: "Convites pendentes" });
  const invitesBefore = await invites.textContent();
  await created.getByRole("button", { name: `Ações para ${name}` }).click();
  await page.getByRole("menuitem", { name: "Suspender" }).click();
  await confirmWithCode(page, `Suspender ${name}?`, "Suspender");
  await expect(created).toContainText("Suspensa");
  await expect(created).toContainText("1 convite pendente");
  await expect(invites).toHaveText(invitesBefore!);
  await created.getByRole("button", { name: `Ações para ${name}` }).click();
  await page.getByRole("menuitem", { name: "Reativar" }).click();
  await confirmWithCode(page, `Reativar ${name}?`, "Reativar");
  await expect(created).toContainText("Em configuração");

  // Resend invitation: another temporary password.
  await created.getByRole("button", { name: `Ações para ${name}` }).click();
  await page.getByRole("menuitem", { name: "Reenviar convite ao admin" }).click();
  await expect(toasts).toContainText("Convite reenviado");
  const invitation = await waitForEmail(adminEmail, "companyAdmin", before + 1);
  expect(invitation.subject).toBe(`A sua empresa no Timesheet · ${name}`);
  const lines = invitation.text.split(/\n+/);
  const password = lines[lines.findIndex((l) => l.startsWith("Entre com o seu email")) + 1]!;

  // The admin signs in, chooses their password and the company becomes active.
  const admin = await (await browser.newContext()).newPage();
  await signIn(admin, adminEmail, { password: password.trim() });
  await expect(admin).toHaveURL(/\/pt\/nova-password$/);
  await admin.getByLabel("Nova password").fill("RitaNova2026");
  await admin.getByLabel("Confirmar password").fill("RitaNova2026");
  await admin.getByRole("button", { name: "Guardar e entrar" }).click();
  await expect(admin).not.toHaveURL(/nova-password/);
  // The current week has a working time: the admin's first screen opens without an error.
  await expect(admin.getByRole("heading", { level: 1 })).toBeVisible();
  // First access: the tutorial opens by itself; once skipped, it does not open again.
  const tour = admin.locator(".driver-popover.timesheet-tour");
  await expect(tour).toContainText("A sua semana");
  await expect(tour).toContainText(/^.*1 de \d+/);
  await tour.getByRole("button", { name: "Saltar" }).click();
  await expect(tour).toHaveCount(0);
  await admin.reload();
  await expect(admin.getByRole("heading", { level: 1 })).toBeVisible();
  await admin.waitForTimeout(500);
  await expect(tour).toHaveCount(0);

  await page.reload();
  await expect(row(page, name)).toContainText("Ativa");
  await expect(row(page, name)).not.toContainText("convite pendente");
});

test("suspend, reactivate and close with the name as confirmation", async ({ page, browser }) => {
  // Long: two sign-ins with a code and four email confirmations.
  test.slow();
  // The company created in the previous test (in the same attempt), with Rita already active.
  const name = attemptCompany();
  const ritaEmail = attemptAdminEmail();
  const rita = await (await browser.newContext()).newPage();
  await signIn(rita, ritaEmail, { password: "RitaNova2026" });
  await expect(rita.getByRole("heading", { level: 1 })).toBeVisible();

  await signIn(page, PANEL_DEVELOPER);
  const toasts = page.getByRole("region", { name: "Avisos" });
  const actions = () =>
    row(page, name)
      .getByRole("button", { name: `Ações para ${name}` })
      .click();

  // Suspend: Rita's session ends and she can no longer sign in.
  await actions();
  await expect(page.getByRole("menuitem")).toHaveText(["Suspender", "Encerrar empresa"]);
  await page.getByRole("menuitem", { name: "Suspender" }).click();
  // Asks for confirmation (6 Nov 2026 trial); cancelling changes nothing.
  const suspend = page.getByRole("alertdialog", { name: `Suspender ${name}?` });
  await expect(suspend).toContainText("as sessões abertas terminam já");
  await suspend.getByRole("button", { name: "Cancelar" }).click();
  await expect(suspend).toBeHidden();
  await expect(row(page, name)).toContainText("Ativa");
  await actions();
  await page.getByRole("menuitem", { name: "Suspender" }).click();
  // Without the email code it does not suspend; a wrong code is refused.
  await expect(suspend.getByRole("button", { name: "Suspender" })).toHaveCount(0);
  const before = await countEmails(PANEL_DEVELOPER, "actionCode");
  await suspend.getByRole("button", { name: "Enviar código" }).click();
  const email = await waitForEmail(PANEL_DEVELOPER, "actionCode", before);
  expect(email.subject).toBe(`${codeFrom(email)} é o código para suspender ${name}`);
  await expect(suspend.getByLabel("Código do email")).toBeFocused();
  const wrong = codeFrom(email) === "000000" ? "111111" : "000000";
  await suspend.getByLabel("Código do email").fill(wrong);
  await suspend.getByRole("button", { name: "Suspender" }).click();
  await expect(suspend.getByRole("alert")).toHaveText(
    "Código incorreto. Verifique e tente outra vez.",
  );
  await expect(row(page, name)).toContainText("Ativa");
  await suspend.getByLabel("Código do email").fill(codeFrom(email));
  await suspend.getByRole("button", { name: "Suspender" }).click();
  await expect(suspend).toBeHidden();
  await expect(toasts).toContainText(`${name} suspensa`);
  await expect(row(page, name)).toContainText("Suspensa");
  await expect(row(page, name)).toContainText("Desde 3 dez 2026");
  await rita.reload();
  await expect(rita).toHaveURL(/\/pt\/entrar/);
  await fillSignIn(rita, ritaEmail, "RitaNova2026");
  await expect(formError(rita)).toContainText("O acesso a esta empresa está suspenso");

  // Reactivate.
  await actions();
  await page.getByRole("menuitem", { name: "Reativar" }).click();
  await confirmWithCode(page, `Reativar ${name}?`, "Reativar");
  await expect(toasts).toContainText(`${name} reativada`);
  await expect(row(page, name)).toContainText("Ativa");

  // Close: only with the right name. The card counts one more (a previous attempt may have left
  // another one closing, so it is compared with the earlier number).
  const paused = page
    .getByRole("group", { name: "Suspensas ou a encerrar" })
    .locator("span")
    .nth(1);
  const pausedBefore = Number(await paused.textContent());
  // On the 1st attempt only the seed's: reactivating took this company out of the count.
  if (test.info().retry === 0) expect(pausedBefore).toBe(1);
  await actions();
  await page.getByRole("menuitem", { name: "Encerrar empresa" }).click();
  const dialog = page.getByRole("alertdialog", { name: `Encerrar ${name}?` });
  await expect(dialog).toContainText("Os dados são apagados definitivamente a 2 jan 2027");
  await expect(dialog.getByLabel("Escreva o nome da empresa para confirmar")).toBeFocused();
  const sendCode = dialog.getByRole("button", { name: "Enviar código" });
  await dialog.getByLabel("Escreva o nome da empresa para confirmar").fill("Estruturas");
  await expect(sendCode).toBeDisabled();
  await dialog.getByLabel("Escreva o nome da empresa para confirmar").fill(name);
  await confirmWithCode(page, `Encerrar ${name}?`, "Encerrar empresa");
  await expect(toasts).toContainText(`${name} encerrada`);
  await expect(toasts).toContainText("Os dados são apagados a 2 jan 2027. Até lá pode reativar.");
  await expect(row(page, name)).toContainText("A encerrar");
  await expect(row(page, name)).toContainText("Dados apagados a 2 jan 2027");
  await expect(paused).toHaveText(String(pausedBefore + 1));

  // Until then it can be reactivated.
  await actions();
  await expect(page.getByRole("menuitem")).toHaveText(["Reativar"]);
  await page.getByRole("menuitem", { name: "Reativar" }).click();
  await confirmWithCode(page, `Reativar ${name}?`, "Reativar");
  await expect(row(page, name)).toContainText("Ativa");
});

test("the developer does not open any company screen", async ({ page }) => {
  await signIn(page, PANEL_DEVELOPER);
  for (const path of [
    "/pt/horas",
    "/pt/aprovacoes",
    "/pt/dashboard",
    "/pt/dashboard/projetos/qualquer",
    "/pt/gestao",
    "/pt/gestao?separador=definicoes",
  ]) {
    await page.goto(path);
    await expect(page, path).toHaveURL(/\/pt\/developer$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Empresas");
  }
  // Nor the data through a direct address: Excel and logo.
  expect((await page.request.get("/api/export")).status()).toBe(401);
  expect((await page.request.get("/api/logo?k=qualquer")).status()).toBe(401);
});
