import { expect, test, type Page } from "@playwright/test";
import { HEADERS_DEVELOPER, SHELL_DOMAINS } from "./constants";
import { TEMP_PASSWORD, signIn } from "./helpers";

// Security headers: the CSP must not break anything. Each violation is recorded in the browser
// before the page loads and goes to the console, where the test catches it (including those that
// happen during start-up).

const email = (name: string) => `${name}@${SHELL_DOMAINS.headers}`;

function watchCsp(page: Page): string[] {
  const violations: string[] = [];
  void page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) => {
      console.error(`CSP-VIOLATION ${event.violatedDirective} ${event.blockedURI}`);
    });
  });
  page.on("console", (message) => {
    const text = message.text();
    if (text.startsWith("CSP-VIOLATION") || /Content Security Policy|Refused to/.test(text)) {
      violations.push(`${page.url()} → ${text}`);
    }
  });
  return violations;
}

test.describe.configure({ mode: "serial" });

test("no page violates the CSP", async ({ browser }) => {
  // Sign-in, code and recovery (no session).
  const visitor = await browser.newPage();
  const seen = watchCsp(visitor);
  await visitor.goto("/pt/recuperar");
  await expect(visitor.getByRole("button", { name: "Enviar link" })).toBeVisible();

  // First access: the temporary password leads to the screen for choosing the new one.
  await signIn(visitor, email("ines.lopes"), { password: TEMP_PASSWORD });
  await expect(visitor).toHaveURL(/\/pt\/nova-password$/);
  await visitor.close();

  // Admin: hours, dashboard with export, approvals, management (logo) and tutorial.
  const admin = await browser.newPage();
  const adminSeen = watchCsp(admin);
  await signIn(admin, email("carlos.mendes"));
  await expect(admin.getByRole("heading", { level: 1 })).toBeVisible();
  await admin.goto("/pt/dashboard");
  const download = admin.waitForEvent("download");
  await admin.getByRole("button", { name: "Exportar Excel" }).click();
  await download;
  await admin.goto("/pt/aprovacoes");
  await expect(admin.getByRole("heading", { level: 1 })).toBeVisible();
  await admin.goto("/pt/gestao");
  await expect(admin.getByRole("heading", { level: 1 })).toBeVisible();
  await admin.goto("/pt/horas");
  await admin.getByRole("button", { name: /^Menu do perfil de / }).click();
  await admin.getByRole("button", { name: "Ver tutorial" }).click();
  await expect(admin.locator(".driver-popover")).toBeVisible();
  await admin.close();

  // Developer.
  const developer = await browser.newPage();
  const developerSeen = watchCsp(developer);
  await signIn(developer, HEADERS_DEVELOPER);
  await expect(developer).toHaveURL(/\/pt\/developer$/);
  await developer.close();

  // Demo.
  const demo = await browser.newPage();
  const demoSeen = watchCsp(demo);
  await demo.goto("/pt/demo");
  await expect(demo).toHaveURL(/\/pt\/dashboard$/);
  await demo.getByRole("link", { name: "Horas e férias" }).click();
  await expect(demo).toHaveURL(/\/pt\/horas$/);
  await demo.close();

  expect([...seen, ...adminSeen, ...developerSeen, ...demoSeen]).toEqual([]);
});

test("the responses include the CSP and do not say that the server is Next.js", async ({
  request,
}) => {
  for (const path of ["/pt/entrar", "/api/health"]) {
    const response = await request.get(path);
    const headers = response.headers();
    expect(headers["content-security-policy"], path).toContain("frame-ancestors 'none'");
    expect(headers["content-security-policy"], path).toContain("object-src 'none'");
    // The development exceptions (code reloading) do not reach production.
    expect(headers["content-security-policy"], path).not.toMatch(/unsafe-eval|ws:/);
    expect(headers["x-powered-by"], path).toBeUndefined();
  }
});

test("the logo does not get the general CSP (it keeps its own, stricter one)", async ({
  request,
}) => {
  // Without a session it answers 401, but the next.config headers come all the same: the general
  // CSP does not apply to this path (the route's own, with sandbox, comes when there is an image).
  const response = await request.get("/api/logo?k=x");
  expect(response.headers()["content-security-policy"] ?? "").not.toContain("'unsafe-inline'");
  expect(response.headers()["x-powered-by"]).toBeUndefined();
});
