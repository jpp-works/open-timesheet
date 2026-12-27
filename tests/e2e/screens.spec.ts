import { expect, test, type Page } from "@playwright/test";

// Phase 2 acceptance: the four entry screens match the prototypes (Login, Codigo, NovaPassword,
// Recuperar .dc.html): exact texts and sizes of the card, fields and buttons.

const box = async (page: Page, selector: string) =>
  (await page.locator(selector).first().boundingBox())!;

async function expectCardMeasures(page: Page) {
  const card = await box(page, "form, [data-slot=card]");
  // 380 px card (border-box, as in the prototype) with 32 px of padding and a 1 px outline on each
  // side: 380 − 64 − 2 = 314 px of form.
  expect(Math.round(card.width)).toBe(314);
  const button = await box(page, "button[type=submit]");
  expect(Math.round(button.height)).toBe(44);
}

test("Sign in (Login.dc.html)", async ({ page }) => {
  await page.goto("/pt/entrar");
  await expect(page.getByText("Timesheet", { exact: true })).toBeVisible();
  await expect(page.getByRole("group", { name: "Idioma" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Entrar" })).toBeVisible();
  await expect(page.getByLabel("Email", { exact: true })).toHaveAttribute(
    "placeholder",
    "nome@empresa.example",
  );
  await expect(page.getByRole("button", { name: "Mostrar password" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Esqueceu-se da password?" })).toBeVisible();
  expect(Math.round((await box(page, "#login-email")).height)).toBe(40);
  await expectCardMeasures(page);

  await page.getByRole("button", { name: "Mostrar password" }).click();
  await expect(page.locator("#login-password")).toHaveAttribute("type", "text");
  await expect(page.getByRole("button", { name: "Esconder password" })).toBeVisible();
});

test("Code (Codigo.dc.html)", async ({ page, context }) => {
  await context.addCookies([
    {
      name: "ts-code-hint",
      value: encodeURIComponent("a•••@empresa.example"),
      url: "http://localhost:3200",
    },
  ]);
  await page.goto("/pt/codigo");
  await expect(page.getByRole("heading", { name: "Introduza o código" })).toBeVisible();
  await expect(
    page.getByText(
      "Enviámos um código de 6 dígitos para a•••@empresa.example. É válido durante 10 minutos.",
    ),
  ).toBeVisible();
  await expect(page.getByLabel("Código")).toHaveAttribute("placeholder", "000000");
  await expect(
    page.getByRole("checkbox", { name: "Confiar neste computador durante 30 dias" }),
  ).toBeChecked();
  await expect(page.getByRole("button", { name: "Verificar" })).toBeDisabled();
  await expect(page.getByRole("link", { name: "Voltar" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Reenviar código" })).toBeVisible();
  expect(Math.round((await box(page, "#otp")).height)).toBe(48);
  await expectCardMeasures(page);

  // Pasting with spaces, hyphens or letters keeps only the 6 digits.
  await page.getByLabel("Código").fill("123 456");
  await expect(page.getByLabel("Código")).toHaveValue("123456");
  await page.getByLabel("Código").fill("12a-34b-567");
  await expect(page.getByLabel("Código")).toHaveValue("123456");
  await expect(page.getByRole("button", { name: "Verificar" })).toBeEnabled();
});

test("Recover (Recuperar.dc.html)", async ({ page }) => {
  await page.goto("/pt/recuperar");
  await expect(page.getByRole("heading", { name: "Recuperar password" })).toBeVisible();
  await expect(
    page.getByText(
      "Indique o email da sua conta. Enviamos um link para definir uma password nova.",
    ),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Enviar link" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Voltar ao login" })).toBeVisible();
  await expectCardMeasures(page);

  await page.getByLabel("Email", { exact: true }).fill("alguem@empresa.example");
  await page.getByRole("button", { name: "Enviar link" }).click();
  await expect(page.getByRole("heading", { name: "Verifique o seu email" })).toBeVisible();
  await expect(
    page.getByText(
      "Se existir uma conta com esse email, vai receber um link para definir uma password nova. O link é válido durante 1 hora.",
    ),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Não recebeu? Enviar de novo" })).toBeVisible();
});

test("New password (NovaPassword.dc.html, through the recovery link)", async ({ page }) => {
  await page.goto("/pt/repor-password?token=qualquer");
  await expect(page.getByLabel("Nova password")).toBeVisible();
  await expect(page.getByLabel("Confirmar password")).toBeVisible();
  const length = page.getByText("Pelo menos 8 caracteres");
  const match = page.getByText("As duas passwords coincidem");
  await expect(length).toHaveClass(/text-muted-foreground/);
  await expect(match).toHaveClass(/text-muted-foreground/);
  await page.getByLabel("Nova password").fill("12345678");
  await expect(length).toHaveClass(/text-success/);
  await page.getByLabel("Confirmar password").fill("12345678");
  await expect(match).toHaveClass(/text-success/);
  await expectCardMeasures(page);
});
