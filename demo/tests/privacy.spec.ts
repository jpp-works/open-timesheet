import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { goToWeek, kpi, openDemo, openTab, toasts, viewAs } from "./helpers";

// Nothing typed in the demo leaves the browser or is stored in it.

const MARK = "texto-secreto-do-visitante";

/** Really uses the demo: types, submits, rejects, exports. */
async function useEverything(page: Page) {
  await openTab(page, "Aprovações");
  const ana = page.getByRole("region", { name: /^Ana Ribeiro, Semana 49/ });
  await ana.getByRole("button", { name: "Rejeitar a linha Edifício Boavista 1280" }).click();
  await ana.getByLabel(/^Motivo da rejeição/).fill(MARK);
  await ana.getByRole("button", { name: "Rejeitar linha" }).click();
  await expect(toasts(page)).toContainText("1 linha rejeitada");
  await openTab(page, "Gestão");
  await page.getByRole("link", { name: "Definições" }).click();
  await page.getByLabel("Nome da empresa").fill(MARK);
  await page.getByRole("button", { name: "Guardar definições" }).click();
  await expect(toasts(page)).toContainText("Definições guardadas");
  await openTab(page, "Dashboard");
  await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Exportar Excel" }).click(),
  ]);
  await viewAs(page, "Utilizador");
  await goToWeek(page, 50);
  await page.getByRole("button", { name: "Copiar semana anterior" }).click();
  await page.getByRole("table").locator("tbody input").first().fill("8");
  await expect(page.getByTestId("save-status")).toHaveText("Guardado");
}

test("only requests files from its own site, and what is typed never goes in a request", async ({
  page,
}) => {
  const requests: string[] = [];
  const problems: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    // blob: is the Excel file, created in the page.
    if (url.protocol === "blob:") return;
    requests.push(`${request.method()} ${url.origin}${url.pathname}`);
    if (request.url().includes(MARK) || request.postData() || request.method() !== "GET")
      problems.push(request.url());
  });
  page.on("websocket", (socket) => problems.push(socket.url()));
  page.on("console", (message) => message.type() === "error" && problems.push(message.text()));
  page.on("pageerror", (error) => problems.push(String(error)));
  await openDemo(page);
  await useEverything(page);
  expect(problems).toEqual([]);
  const files = /^GET http:\/\/localhost:4600\/open-timesheet\/(assets\/[\w.-]+|icon\.svg)?$/;
  expect(requests.filter((request) => !files.test(request))).toEqual([]);
});

test("once open, it works without internet", async ({ page, context }) => {
  await openDemo(page);
  // The Excel code arrives shortly after the page opens, without having to export.
  await page.waitForResponse(/\/assets\/route-.*\.js$/);
  await context.setOffline(true);
  await useEverything(page);
});

test("nothing is stored in the browser", async ({ page, context }) => {
  await openDemo(page);
  await useEverything(page);
  const stored = () =>
    page.evaluate(async () => {
      const frame = document.createElement("iframe");
      document.body.append(frame);
      // The real sessionStorage (the page's is an in-memory copy only).
      const real = Object.getOwnPropertyDescriptor(Window.prototype, "sessionStorage");
      const session = real?.get?.call(window) as Storage | undefined;
      frame.remove();
      return {
        local: localStorage.length,
        session: session?.length ?? 0,
        databases: (await indexedDB.databases()).map((d) => d.name),
        caches: await caches.keys(),
        workers: (await navigator.serviceWorker.getRegistrations()).length,
      };
    });
  const nothing = { local: 0, session: 0, databases: [], caches: [], workers: 0 };
  expect(await stored()).toEqual(nothing);
  expect(await context.cookies()).toEqual([]);
  await page.reload();
  await openDemo(page);
  expect(await stored()).toEqual(nothing);
  await openTab(page, "Aprovações");
  await expect(page.getByText(MARK)).toHaveCount(0);
});

test("the page has its security policy, and the browser obeys it", async ({ page }) => {
  await openDemo(page);
  const policy = page.locator('head > meta[http-equiv="Content-Security-Policy"]');
  const csp = (await policy.getAttribute("content"))!;
  expect(csp).toContain("default-src 'none'");
  expect(csp).toContain("connect-src 'self'");
  expect(csp).toMatch(/script-src 'self' 'wasm-unsafe-eval';/);
  expect(csp).not.toContain("http");
  // Code written as text does not run, and nothing can be asked of another site: it is the policy
  // that refuses it, not the network.
  const blocked = await page.evaluate(async () => {
    const refused: string[] = [];
    document.addEventListener("securitypolicyviolation", (event) =>
      refused.push(event.effectiveDirective),
    );
    const script = document.createElement("script");
    script.textContent = "window.ranFromText = true";
    document.head.append(script);
    await fetch("https://example.com/").catch(() => {});
    await new Promise((done) => setTimeout(done, 100));
    return { ran: "ranFromText" in window, refused };
  });
  expect(blocked).toEqual({ ran: false, refused: ["script-src-elem", "connect-src"] });
});

test("the headers file, for other hosts, has the security headers", () => {
  const headers = readFileSync(path.resolve(__dirname, "../dist/_headers"), "utf8");
  expect(headers).toContain("X-Frame-Options: DENY");
  expect(headers).toContain("X-Content-Type-Options: nosniff");
  expect(headers).toMatch(/Strict-Transport-Security: max-age=\d+/);
  expect(headers).toContain("frame-ancestors 'none'");
});

test("the published files and the sample data have no secrets, passwords or source code", () => {
  const dist = path.resolve(__dirname, "../dist");
  const files = readdirSync(dist, { recursive: true, encoding: "utf8" });
  expect(files.filter((file) => /\.map$|\.env/.test(file))).toEqual([]);
  const example = files.filter((file) => /example-[\w-]+\.data$/.test(file));
  expect(example).toHaveLength(1);
  const database = gunzipSync(readFileSync(path.join(dist, example[0]))).toString("utf8");
  // Proof that the sample database is really being read.
  expect(database.includes("Edifício Boavista 1280")).toBe(true);
  const text = files
    .filter((file) => /\.(js|css|html)$/.test(file) || file === "_headers")
    .map((file) => readFileSync(path.join(dist, file), "utf8"))
    .concat(database)
    .join("\n");
  const secret =
    /railway\.app|railway\.internal|rlwy\.net|sentry\.io|Timesheet2026!|Temporaria2026!|postgres(ql)?:\/\/\w+:\w+@|sk_live|re_[A-Za-z0-9]{20}|-----BEGIN [A-Z ]+-----[\s\\n]*[A-Za-z0-9+/]{40}|(?<![\w+/])AKIA[A-Z0-9]{16}(?![\w+/])|ci-only-secret/;
  expect(text.match(secret)?.[0]).toBeUndefined();
  for (const [name, value] of Object.entries(process.env))
    if (/SECRET|PASSWORD|TOKEN|_KEY|DATABASE_URL/.test(name) && value && value.length > 7)
      expect(text.includes(value), name).toBe(false);
});

test("no serious accessibility errors, on the computer and on the phone", async ({ page }) => {
  await openDemo(page);
  const problems: string[] = [];
  const analyse = async (screen: string) => {
    await expect(page.locator('[data-slot="skeleton"]')).toHaveCount(0);
    await page.waitForTimeout(500);
    const { violations } = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    for (const v of violations)
      if (v.impact === "serious" || v.impact === "critical")
        problems.push(`${screen}: ${v.id} (${v.nodes.map((n) => n.target.join(" ")).join(", ")})`);
  };
  for (const width of [1440, 375]) {
    await page.setViewportSize({ width, height: 850 });
    for (const name of ["Horas", "Aprovações", "Dashboard", "Gestão"] as const) {
      await openTab(page, name);
      await analyse(`${name} a ${width} px`);
    }
    await openTab(page, "Dashboard");
    await expect(kpi(page, "kpi-value")).toBeVisible();
    await page.getByRole("link", { name: "Ponte pedonal do Freixo" }).first().click();
    await expect(page.getByTestId("cost-chart")).toBeVisible();
    await analyse(`projeto a ${width} px`);
  }
  expect(problems).toEqual([]);
});
