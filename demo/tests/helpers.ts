import { expect, type Page } from "@playwright/test";

export type Role = "Utilizador" | "Project manager" | "Admin";

/** Opens the demo and waits for the admin's dashboard. */
export async function openDemo(page: Page, path = "./") {
  await page.goto(path);
  await expect(page.getByRole("heading", { level: 1, name: "Empresa" })).toBeVisible({
    timeout: 40_000,
  });
}

export const banner = (page: Page) => page.getByRole("region", { name: "Demonstração" });
const roleButton = (page: Page, role: Role) =>
  banner(page).getByRole("group", { name: "Ver como" }).getByRole("button", { name: role });

/** "Ver como": switches to Ana (user), Pedro (PM) or Carlos (admin). */
export async function viewAs(page: Page, role: Role) {
  await roleButton(page, role).click();
  await expect(page).toHaveURL(/\/pt\/horas$/);
  await expect(roleButton(page, role)).toBeEnabled();
  await expect(roleButton(page, role)).toHaveAttribute("aria-pressed", "true");
}

/** A top bar tab. */
export async function openTab(page: Page, name: "Horas" | "Aprovações" | "Dashboard" | "Gestão") {
  await page
    .getByRole("navigation", { name: "Principal" })
    .getByRole("link", { name: new RegExp(`^${name}`) })
    .click();
  const title = { Horas: /^Semana/, Aprovações: name, Dashboard: "Empresa", Gestão: name }[name];
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
}

/** Moves forward weeks with the arrows (in Hours). */
export async function goToWeek(page: Page, week: number) {
  const title = page.getByRole("heading", { level: 1 });
  for (;;) {
    const now = Number((await title.textContent())!.replace(/\D/g, ""));
    if (now === week) return;
    const next = now + Math.sign(week - now);
    await page
      .getByRole("link", { name: next > now ? "Semana seguinte" : "Semana anterior" })
      .click();
    await expect(title).toHaveText(`Semana ${next}`);
  }
}

export const toasts = (page: Page) => page.getByRole("region", { name: "Avisos" });
export const kpi = (page: Page, id: string) => page.getByTestId(id).filter({ visible: true });
