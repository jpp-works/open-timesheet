import { describe, expect, it } from "vitest";
import { invitationEmail, resetPasswordEmail, toLocale, verificationCodeEmail } from "./templates";

const RESET_URL =
  "http://localhost:3000/api/auth/reset-password/abc?callbackURL=%2Fpt%2Frepor-password";

describe("emails", () => {
  it("verification code in PT: subject, HTML and text with the code", async () => {
    const email = await verificationCodeEmail("ana.ribeiro@empresa.example", "pt", "105047");
    expect(email.subject).toBe("105047 é o seu código do Timesheet");
    expect(email.html).toContain("105047");
    expect(email.html).toContain('lang="pt-PT"');
    expect(email.html).toContain("Código de verificação");
    expect(email.text).toContain("105047");
    expect(email.text).toContain("É válido durante 10 minutos.");
  });

  it("verification code in EN", async () => {
    const email = await verificationCodeEmail("ana@empresa.example", "en", "123456");
    expect(email.subject).toBe("123456 is your Timesheet code");
    expect(email.html).toContain("Verification code");
    expect(email.html).toContain('lang="en-US"');
  });

  it("password recovery: button and full address with the same link", async () => {
    const email = await resetPasswordEmail("joao@empresa.example", "pt", RESET_URL);
    expect(email.subject).toBe("Definir uma password nova no Timesheet");
    const escaped = RESET_URL.replace(/&/g, "&amp;");
    expect(email.html).toContain(`href="${escaped}"`);
    expect(email.html).toContain("Definir password nova");
    expect(email.text).toContain(RESET_URL);
    expect(email.text).toContain("só pode ser usado uma vez");
  });

  it("invitation: company, who invited, email and temporary password", async () => {
    const email = await invitationEmail("ines.lopes@empresa.example", "pt", {
      company: "Engenharia Exemplo, Lda.",
      inviter: "Carlos Mendes",
      temporaryPassword: "Temporaria2026!",
      signInUrl: "http://localhost:3000/pt/entrar",
    });
    expect(email.subject).toBe("Convite para o Timesheet · Engenharia Exemplo, Lda.");
    expect(email.text).toContain(
      "Na empresa Engenharia Exemplo, Lda., Carlos Mendes criou a sua conta",
    );
    expect(email.text).not.toContain("..");
    expect(email.text).toContain("ines.lopes@empresa.example");
    expect(email.html).toContain("Temporaria2026!");
    expect(email.html).toContain('href="http://localhost:3000/pt/entrar"');
  });

  it("the emails use only the DESIGN.md colours (no default blue or grey)", async () => {
    const email = await resetPasswordEmail("joao@empresa.example", "pt", RESET_URL);
    const colors = new Set(email.html!.match(/#[0-9a-fA-F]{6}\b/g) ?? []);
    const design = ["#F6F6F4", "#FFFFFF", "#14181F", "#5C626E", "#EFEFEB", "#DCDCD6", "#182C54"];
    for (const color of colors) expect(design, color).toContain(color.toUpperCase());
  });

  it("unknown language falls back to Portuguese", () => {
    expect(toLocale("fr")).toBe("pt");
    expect(toLocale(undefined)).toBe("pt");
    expect(toLocale("en")).toBe("en");
  });
});
