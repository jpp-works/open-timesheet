import { expect, test, type Page } from "@playwright/test";
import { SHELL_DOMAINS } from "./constants";
import {
  PASSWORD,
  TEMP_PASSWORD,
  codeFrom,
  countEmails,
  fillSignIn,
  linkFrom,
  signIn,
  signOut,
  waitForEmail,
  formError,
} from "./helpers";

// Phase 2: the sign-in flows, running over the seeded test database (global-setup). In series:
// several tests share the outbox and change the state of the accounts.
test.describe.configure({ mode: "serial" });

test.describe("sign in", () => {
  test("password, 6-digit code and sign out", async ({ page }) => {
    const before = await countEmails("ana.ribeiro@empresa.example", "verificationCode");
    await page.goto("/pt/entrar");
    await fillSignIn(page, "ana.ribeiro@empresa.example", PASSWORD);

    await expect(page).toHaveURL(/\/pt\/codigo$/);
    await expect(page.getByText("a•••@empresa.example")).toBeVisible();
    const code = codeFrom(
      await waitForEmail("ana.ribeiro@empresa.example", "verificationCode", before),
    );

    await page.getByLabel("Código").fill(code === "000000" ? "111111" : "000000");
    await page.getByRole("button", { name: "Verificar" }).click();
    await expect(formError(page)).toContainText("Código incorreto");

    await page.getByLabel("Código").fill(code);
    await page.getByRole("button", { name: "Verificar" }).click();
    await expect(page).toHaveURL(/\/pt\/horas$/);
    await expect(page.getByTestId("session-company")).toHaveText("Engenharia Exemplo, Lda.");

    await signOut(page);
    await page.goto("/pt/horas");
    await expect(page).toHaveURL(/\/pt\/entrar$/);
  });

  test("with a session, the sign-in and the root lead straight to each person's screen", async ({
    page,
  }) => {
    await signIn(page, "pedro.matos@empresa.example");
    await expect(page).toHaveURL(/\/pt\/horas$/);
    await page.goto("/pt/entrar");
    await expect(page).toHaveURL(/\/pt\/horas$/);
    await page.goto("/");
    await expect(page).toHaveURL(/\/pt\/horas$/);
  });

  test("trust this computer: the second time it does not ask for a code", async ({ page }) => {
    await signIn(page, "sofia.almeida@empresa.example", { trust: true });
    await expect(page).toHaveURL(/\/pt\/horas$/);
    await signOut(page);

    await fillSignIn(page, "sofia.almeida@empresa.example", PASSWORD);
    await expect(page).toHaveURL(/\/pt\/horas$/);
  });

  test("without trusting the computer, it asks for a code again", async ({ page }) => {
    await signIn(page, "rui.costa@empresa.example", { trust: false });
    await expect(page).toHaveURL(/\/pt\/horas$/);
    await signOut(page);

    await fillSignIn(page, "rui.costa@empresa.example", PASSWORD);
    await expect(page).toHaveURL(/\/pt\/codigo$/);
  });

  test("two sign-ins in a row in the same browser: the code goes to the right person", async ({
    page,
  }) => {
    // Step 5 regression: the old 2FA cookie made the code go to the previous person.
    await page.goto("/pt/entrar");
    await fillSignIn(page, "marta.silva@empresa.example", PASSWORD);
    await expect(page).toHaveURL(/\/pt\/codigo$/);
    const martaBefore = await countEmails("marta.silva@empresa.example", "verificationCode");

    const carlosBefore = await countEmails("carlos.mendes@empresa.example", "verificationCode");
    await page.goto("/pt/entrar");
    await fillSignIn(page, "carlos.mendes@empresa.example", PASSWORD);
    await expect(page).toHaveURL(/\/pt\/codigo$/);
    await expect(page.getByText("c•••@empresa.example")).toBeVisible();

    const code = codeFrom(
      await waitForEmail("carlos.mendes@empresa.example", "verificationCode", carlosBefore),
    );
    expect(await countEmails("marta.silva@empresa.example", "verificationCode")).toBe(martaBefore);
    await page.getByLabel("Código").fill(code);
    await page.getByRole("button", { name: "Verificar" }).click();
    await expect(page).toHaveURL(/\/pt\/horas$/);
  });

  test("in English: translated screens and URLs; the language stored for the person applies", async ({
    page,
  }) => {
    const email = "joao.teixeira@empresa.example";
    const before = await countEmails(email, "verificationCode");
    await page.goto("/en/sign-in");
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/en\/code$/);
    await expect(page.getByRole("heading", { name: "Enter the code" })).toBeVisible();
    const code = codeFrom(await waitForEmail(email, "verificationCode", before));
    await page.getByLabel("Code").fill(code);
    await page.getByRole("button", { name: "Verify" }).click();
    // João has Portuguese stored: the English sign-in screen does not change it (decided on 7 Nov
    // 2026; the sign-in screen language used to replace the person's).
    await expect(page).toHaveURL(/\/pt\/horas$/);

    // Chooses English in the avatar menu: it is stored and applies on the next sign-in, even
    // through the Portuguese screen.
    await page.getByRole("button", { name: /^Menu do perfil de / }).click();
    await page.getByRole("group", { name: "Idioma" }).getByRole("button", { name: "EN" }).click();
    await expect(page).toHaveURL(/\/en\/hours$/);
    await page.goto("/pt");
    await expect(page).toHaveURL(/\/en\/hours$/);
    await page.getByRole("button", { name: /^Profile menu for / }).click();
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/en\/sign-in$/);
    // Trusted computer (it was marked at the code step): signs in at once, already in English.
    await page.goto("/pt/entrar");
    await fillSignIn(page, email, PASSWORD);
    await expect(page).toHaveURL(/\/en\/hours$/);
  });
});

test.describe("accounts that cannot sign in", () => {
  test("inactive account", async ({ page }) => {
    await page.goto("/pt/entrar");
    await fillSignIn(page, "tiago.faria@empresa.example", PASSWORD);
    await expect(formError(page)).toContainText("Esta conta está desativada");
    await expect(page).toHaveURL(/\/pt\/entrar$/);
  });

  test("suspended company", async ({ page }) => {
    await page.goto("/pt/entrar");
    await fillSignIn(page, "paula.reis@hidrovouga.pt", PASSWORD);
    await expect(formError(page)).toContainText("O acesso a esta empresa está suspenso");
  });

  test("a wrong password does not reveal whether the account exists", async ({ page }) => {
    await page.goto("/pt/entrar");
    await fillSignIn(page, "ninguem@empresa.example", PASSWORD);
    await expect(formError(page)).toHaveText("Email ou password incorretos.");
  });

  test("5 wrong passwords block the email, even with the right one next", async ({ page }) => {
    await page.goto("/pt/entrar");
    for (let i = 0; i < 5; i++) {
      await fillSignIn(page, "marta.silva@empresa.example", "errada-123");
      await expect(formError(page)).toHaveText("Email ou password incorretos.");
    }
    await fillSignIn(page, "marta.silva@empresa.example", PASSWORD);
    await expect(formError(page)).toContainText("Demasiadas tentativas falhadas");
  });

  test("the code screen, with no sign-in under way, goes back to the sign-in", async ({ page }) => {
    await page.goto("/pt/codigo");
    await expect(page).toHaveURL(/\/pt\/entrar$/);
  });
});

test.describe("first access", () => {
  test("the temporary password forces choosing a new one; the account becomes active", async ({
    page,
  }) => {
    await signIn(page, "ines.lopes@empresa.example", { password: TEMP_PASSWORD });
    await expect(page).toHaveURL(/\/pt\/nova-password$/);
    await expect(page.getByRole("heading", { name: "Defina a sua password" })).toBeVisible();
    // The password manager knows which account the new password belongs to (6 Nov 2026).
    await expect(page.locator('input[name="username"][autocomplete="username"]')).toHaveValue(
      "ines.lopes@empresa.example",
    );

    // Without choosing the password there is no access to the app.
    await page.goto("/pt/horas");
    await expect(page).toHaveURL(/\/pt\/nova-password$/);

    const save = page.getByRole("button", { name: "Guardar e entrar" });
    await page.getByLabel("Nova password").fill("curta");
    await expect(save).toBeDisabled();
    await page.getByLabel("Nova password").fill("InesNova2026");
    await page.getByLabel("Confirmar password").fill("InesNova2026");
    await expect(page.getByText("Pelo menos 8 caracteres")).toHaveClass(/text-success/);
    await save.click();

    await expect(page).toHaveURL(/\/pt\/horas$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Semana 49");
  });

  // Its own account: the test uses up the invitation.
  test("with the temporary password, another session opened earlier ends when the new one is chosen", async ({
    browser,
  }) => {
    const email = `ines.lopes@${SHELL_DOMAINS.firstAccess}`;
    const other = await browser.newPage();
    await signIn(other, email, { password: TEMP_PASSWORD });
    await expect(other).toHaveURL(/\/pt\/nova-password$/);

    const page = await browser.newPage();
    await signIn(page, email, { password: TEMP_PASSWORD });
    await page.getByLabel("Nova password").fill("InesNova2026");
    await page.getByLabel("Confirmar password").fill("InesNova2026");
    await page.getByRole("button", { name: "Guardar e entrar" }).click();
    await expect(page).toHaveURL(/\/pt\/horas$/);

    // The other session, opened with the temporary password, no longer exists.
    await other.goto("/pt/horas");
    await expect(other).toHaveURL(/\/pt\/entrar$/);
    // And this one goes on.
    await page.reload();
    await expect(page).toHaveURL(/\/pt\/horas$/);

    await other.close();
    await page.close();
  });
});

test.describe("recover password", () => {
  test("single-use link: set the new one, sign in with it, and the link stops being valid", async ({
    page,
  }) => {
    const email = "pedro.matos@empresa.example";
    const before = await countEmails(email, "resetPassword");
    await page.goto("/pt/recuperar");
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByRole("button", { name: "Enviar link" }).click();
    await expect(page.getByRole("heading", { name: "Verifique o seu email" })).toBeVisible();

    const link = linkFrom(await waitForEmail(email, "resetPassword", before));
    await page.goto(link);
    await expect(page).toHaveURL(/\/pt\/repor-password\?token=/);
    await page.getByLabel("Nova password").fill("PedroNova2026");
    await page.getByLabel("Confirmar password").fill("PedroNova2026");
    await page.getByRole("button", { name: "Guardar password" }).click();
    await expect(page.getByRole("heading", { name: "Password definida" })).toBeVisible();

    await signIn(page, email, { password: "PedroNova2026" });
    await expect(page).toHaveURL(/\/pt\/horas$/);

    await page.goto(link);
    await expect(page.getByRole("heading", { name: "Link inválido" })).toBeVisible();
  });

  test("the response is the same for an email that does not exist, and no email goes out", async ({
    page,
  }) => {
    await page.goto("/pt/recuperar");
    await page.getByLabel("Email", { exact: true }).fill("ninguem@empresa.example");
    await page.getByRole("button", { name: "Enviar link" }).click();
    await expect(page.getByRole("heading", { name: "Verifique o seu email" })).toBeVisible();
    expect(await countEmails("ninguem@empresa.example", "resetPassword")).toBe(0);
  });
});

test.describe("isolation between companies and roles (Phase 2 acceptance)", () => {
  test("each person only sees their own company's data", async ({ browser }) => {
    const ana = await browser.newPage();
    await signIn(ana, "ana.ribeiro@empresa.example");
    await expect(ana.getByTestId("session-company")).toHaveText("Engenharia Exemplo, Lda.");
    // Ana's grid shows her week 49 lines.
    await ana.goto("/pt/horas?semana=2026-W49");
    await expect(ana.getByRole("rowheader", { name: /Ponte pedonal do Freixo/ })).toBeVisible();

    const marta = await browser.newPage();
    await signIn(marta, "marta.ferreira@geonorte.example");
    await expect(marta.getByTestId("session-company")).toHaveText("Geocontenção Norte, Lda.");
    // Another company: the same week with no line from Engenharia Exemplo.
    await marta.goto("/pt/horas?semana=2026-W49");
    await expect(marta.getByText("Ainda não há linhas nesta semana.")).toBeVisible();
    await expect(marta.getByText("Ponte pedonal do Freixo")).toHaveCount(0);

    await ana.close();
    await marta.close();
  });

  test("another role's area redirects, without showing the content", async ({ browser }) => {
    const member = await browser.newPage();
    await signIn(member, "carlos.mendes@empresa.example");
    await member.goto("/pt/developer");
    await expect(member).toHaveURL(/\/pt\/horas$/);
    await expect(member.getByRole("heading", { name: "Empresas" })).toHaveCount(0);

    const developer = await browser.newPage();
    await signIn(developer, process.env.DEVELOPER_EMAIL ?? "developer@timesheet.local");
    await expect(developer).toHaveURL(/\/pt\/developer$/);
    await developer.goto("/pt/horas");
    await expect(developer).toHaveURL(/\/pt\/developer$/);
    await expect(developer.getByRole("heading", { level: 1 })).toHaveText("Empresas");
    await expect(developer.getByText("Semana", { exact: false })).toHaveCount(0);

    await member.close();
    await developer.close();
  });
});

// Better Auth published addresses under /api/auth that the app does not use and that bypass it. Its
// own accounts: before the fix, these requests really turned the code off and really changed the
// name.
test.describe("Better Auth addresses the app does not use", () => {
  /**
   * A direct request to Better Auth, as someone with the session open in the browser would make it.
   */
  const postAuth = (page: Page, path: string, data: object) =>
    page.request.post(`/api/auth/${path}`, {
      data,
      headers: { Origin: new URL(page.url()).origin },
    });

  test("when signed in, the verification code cannot be turned off from outside the app; the next sign-in still asks for a code", async ({
    page,
  }) => {
    const email = `sofia.almeida@${SHELL_DOMAINS.authEndpoints}`;
    await signIn(page, email);

    const response = await postAuth(page, "two-factor/disable", { password: PASSWORD });
    expect.soft(response.status(), await response.text()).toBe(404);

    await signOut(page);
    await fillSignIn(page, email, PASSWORD);
    await expect(page).toHaveURL(/\/pt\/codigo$/);
  });

  test("when signed in, the person's own name cannot be changed through /api/auth/update-user", async ({
    page,
  }) => {
    await signIn(page, `pedro.matos@${SHELL_DOMAINS.authEndpoints}`);
    const profile = page.getByRole("button", { name: /^Menu do perfil de / });
    const name = await profile.getAttribute("aria-label");

    const response = await postAuth(page, "update-user", { name: "Pedro (Admin)" });
    expect.soft(response.status(), await response.text()).toBe(404);

    await page.reload();
    await expect(profile).toHaveAttribute("aria-label", name!);
    await expect(page.getByRole("button", { name: /Pedro \(Admin\)/ })).toHaveCount(0);
  });
});
