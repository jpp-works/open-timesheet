import { expect, test, type Page } from "@playwright/test";
import { SHELL_DOMAINS } from "./constants";
import { measure, signIn } from "./helpers";

// Approvals (Aprovacoes.dc.html), in Pedro's (PM) and Carlos's (admin) views, with the seed and
// today = 3 Dec 2026.
const email = (name: string) => `${name}@${SHELL_DOMAINS.approvals}`;
const tab = (page: Page, name: RegExp) =>
  page.getByRole("tablist", { name: "Tipo de pedido" }).getByRole("tab", { name });
const card = (page: Page, name: string) =>
  page.getByRole("region", { name: new RegExp(`^${name}`) });

test("PM view: only the lines of their projects", async ({ page }) => {
  await signIn(page, email("pedro.matos"));
  // The top bar tab shows the requests to handle.
  await expect(
    page.getByRole("navigation", { name: "Principal" }).getByRole("link", { name: /^Aprovações/ }),
  ).toContainText("4");
  await page.goto("/pt/aprovacoes");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Aprovações");
  await expect(page.getByTestId("approvals-subtitle")).toHaveText(
    "4 pedidos por tratar, do mais antigo para o mais recente.",
  );
  await expect(page.getByRole("tab")).toHaveText(["Horas3", "Desbloqueios1"]);
  await expect(tab(page, /^Horas/)).toHaveAttribute("aria-selected", "true");
  // The sentence at the top was removed (visual batch 1, 16 Nov 2026); the one at the bottom of
  // each card stays.
  await expect(page.getByText("Vê só as linhas dos projetos onde é project manager.")).toHaveCount(
    0,
  );
  await expect(page.getByText("Como admin, vê as linhas", { exact: false })).toHaveCount(0);

  // From oldest to most recent.
  const cards = page.getByRole("tabpanel").getByRole("region");
  await expect(cards).toHaveCount(3);
  await expect(cards.nth(0)).toHaveAccessibleName("Marta Silva, Semana 48 · 23 – 29 nov");
  await expect(cards.nth(1)).toHaveAccessibleName("Ana Ribeiro, Semana 49 · 30 nov – 6 dez");
  await expect(cards.nth(2)).toHaveAccessibleName("João Teixeira, Semana 49 · 30 nov – 6 dez");
  await expect(cards.nth(0).getByTestId("submission-age")).toHaveText("Submetida há 6 dias");
  await expect(cards.nth(0).getByTestId("submission-age")).toHaveClass(/text-warning/);
  await expect(cards.nth(1).getByTestId("submission-age")).toHaveText("Submetida há 1 dia");
  await expect(cards.nth(2).getByTestId("submission-age")).toHaveText("Submetida hoje");

  const ana = card(page, "Ana Ribeiro");
  await expect(ana).toContainText("22,5 h");
  await expect(ana.getByRole("columnheader")).toHaveText([
    "Projeto e fase",
    "Seg 30",
    "Ter 1",
    "Qua 2",
    "Qui 3",
    "Sex 4",
    "Total",
    "Ações",
  ]);
  await expect(
    ana.getByRole("row").filter({ hasText: "Ponte pedonal do Freixo" }).getByRole("cell"),
  ).toHaveText(["4", "—", "6", "3", "—", "13", "Rejeitar"]);
  await expect(ana).not.toContainText("Breiner");
  await expect(ana).toContainText("Só aparecem as linhas dos seus projetos.");

  await tab(page, /^Desbloqueios/).click();
  await expect(page.getByRole("tabpanel")).toContainText(
    "João Teixeira pede desbloqueio de 25 e 26 nov",
  );
  await expect(page.getByRole("tabpanel")).toContainText("Semana 48 · Ponte pedonal do Freixo");
  await expect(page.getByRole("tabpanel")).toContainText(
    "“Registei as horas na fase errada. Eram da Assistência em obra.”",
  );
});

test("admin view: every line, PMs' hours and vacation and absences", async ({ page }) => {
  await signIn(page, email("carlos.mendes"));
  await page.goto("/pt/aprovacoes");
  await expect(page.getByTestId("approvals-subtitle")).toHaveText(
    "7 pedidos por tratar, do mais antigo para o mais recente.",
  );
  await expect(page.getByRole("tab")).toHaveText([
    "Horas4",
    "Desbloqueios1",
    "Férias e ausências2",
  ]);
  // The admin still sees the sentence at the top (the PM's was removed in visual batch 1).
  await expect(
    page.getByText(
      "Como admin, vê as linhas de todos os projetos e as horas dos project managers.",
    ),
  ).toBeVisible();
  await expect(card(page, "Pedro Matos")).toHaveAccessibleName(
    "Pedro Matos, Semana 49 · 30 nov – 6 dez",
  );
  await expect(card(page, "Pedro Matos")).toContainText(
    "Semana 49 · 30 nov – 6 dez · horas de project manager",
  );
  await expect(card(page, "Pedro Matos")).toContainText(
    "Horas do próprio project manager, aprovadas pelo admin.",
  );
  await expect(card(page, "Ana Ribeiro")).toContainText("Contenção periférica, Rua do Breiner");

  await tab(page, /^Férias e ausências/).click();
  const panel = page.getByRole("tabpanel");
  await expect(panel.getByRole("region")).toHaveCount(2);
  await expect(panel.getByRole("region").nth(0)).toContainText("Ana Ribeiro · Férias");
  await expect(panel.getByRole("region").nth(0)).toContainText(
    "28 a 31 dez · 4 dias úteis · saldo depois do pedido: 6 dias",
  );
  await expect(panel.getByRole("region").nth(0)).toContainText(
    "Coincide com as férias de Marta Silva e Rui Costa.",
  );
  await expect(panel.getByRole("region").nth(1)).toContainText("João Teixeira · Dia cedido");
  await expect(panel.getByRole("region").nth(1)).toContainText("24 dez · 1 dia");
});

test("Approvals do not overflow the screen from 360 to 1920 px", async ({ page }) => {
  await signIn(page, email("sofia.almeida"));
  for (const width of [360, 540, 1280, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/pt/aprovacoes");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const result = await measure(page);
    expect(result.overflowing, `${width} px`).toEqual([]);
    expect(result.sideScroll, `${width} px`).toBe(false);
  }
});

// The two decision tests share the "decidir" copy: in series, so that one's counters do not change
// in the middle of the other.
test.describe("decide", () => {
  test.describe.configure({ mode: "serial" });

  test("rejecting a line with a note, approving the rest and the person corrects it", async ({
    page,
    browser,
  }) => {
    const decideEmail = (name: string) => `${name}@${SHELL_DOMAINS.decide}`;
    await signIn(page, decideEmail("pedro.matos"));
    await page.goto("/pt/aprovacoes");
    const ana = card(page, "Ana Ribeiro");
    await ana.getByRole("button", { name: "Rejeitar a linha Edifício Boavista 1280" }).click();
    const reason = ana.getByLabel(/^Motivo da rejeição/);
    await expect(ana.getByText("(obrigatório, enviado a Ana)")).toBeVisible();
    await expect(reason).toBeFocused();
    const confirm = ana.getByRole("button", { name: "Rejeitar linha" });
    await expect(confirm).toBeDisabled();
    await reason.fill("Estas horas são da fase Estudo prévio.");
    await confirm.click();

    const toasts = page.getByRole("region", { name: "Avisos" });
    await expect(toasts).toContainText("1 linha rejeitada");
    await expect(toasts).toContainText("Ana recebe uma notificação com a nota e pode corrigir.");
    await expect(ana.getByRole("row").filter({ hasText: "Edifício Boavista" })).toContainText(
      "Rejeitada",
    );
    await expect(ana).toContainText("1 linha rejeitada. As restantes podem ser aprovadas.");
    await ana.getByRole("button", { name: "Aprovar restantes (1)" }).click();
    await expect(toasts).toContainText("Linhas aprovadas");
    await expect(toasts).toContainText("Semana 49 de Ana Ribeiro.");
    await expect(ana).toHaveCount(0);

    await card(page, "Marta Silva").getByRole("button", { name: "Aprovar semana" }).click();
    await expect(toasts).toContainText("Semana aprovada");
    await expect(page.getByRole("tab")).toHaveText(["Horas1", "Desbloqueios1"]);
    // The top bar counter follows.
    await expect(
      page
        .getByRole("navigation", { name: "Principal" })
        .getByRole("link", { name: /^Aprovações/ }),
    ).toContainText("2");

    // Ana is told and corrects the rejected line in the grid.
    const anaPage = await browser.newPage();
    await signIn(anaPage, decideEmail("ana.ribeiro"));
    await anaPage.getByRole("button", { name: /^Notificações/ }).click();
    await expect(anaPage.getByRole("dialog", { name: "Notificações" })).toContainText(
      "Pedro Matos rejeitou 1 linha da semana 49",
    );
    await anaPage.keyboard.press("Escape");
    await anaPage.goto("/pt/horas?semana=2026-W49");
    const boavista = anaPage
      .getByRole("table")
      .getByRole("row")
      .filter({ hasText: "Edifício Boavista" });
    await expect(boavista.getByTestId("line-status")).toHaveText("Rejeitada");
    await expect(boavista).toContainText("“Estas horas são da fase Estudo prévio.”");
    await expect(boavista.locator("input").first()).toBeEnabled();
    // The rejected line's days open on the other lines, to move hours from one phase to another,
    // and the screen says which ones and that it has to be submitted again (6 Nov 2026).
    const others = anaPage
      .getByRole("table")
      .getByRole("row")
      .filter({ hasText: "Ponte pedonal do Freixo" });
    await expect(others.locator("input").first()).toBeEnabled();
    await expect(
      anaPage.getByText(/^Aberto para corrigir: .+\. Depois volte a submeter a semana\.$/),
    ).toBeVisible();
    await expect(anaPage.getByRole("button", { name: "Submeter semana" })).toBeEnabled();
    await anaPage.close();
  });

  test("unlock: the days reopen and whoever asked is notified", async ({ page, browser }) => {
    const decideEmail = (name: string) => `${name}@${SHELL_DOMAINS.decide}`;
    await signIn(page, decideEmail("carlos.mendes"));
    await page.goto("/pt/aprovacoes");
    await tab(page, /^Desbloqueios/).click();
    const request = page.getByRole("region", {
      name: "João Teixeira pede desbloqueio de 25 e 26 nov",
    });

    // Refusing asks for the reason; cancelling goes back.
    await request.getByRole("button", { name: "Recusar" }).click();
    await expect(request.getByLabel(/^Motivo da recusa/)).toBeFocused();
    await expect(request.getByRole("button", { name: "Recusar pedido" })).toBeDisabled();
    await request.getByRole("button", { name: "Cancelar" }).click();

    await request.getByRole("button", { name: "Desbloquear" }).click();
    const toasts = page.getByRole("region", { name: "Avisos" });
    await expect(toasts).toContainText("Dias desbloqueados");
    await expect(toasts).toContainText("João Teixeira já pode corrigir 25 e 26 nov.");
    await expect(page.getByText("Não há pedidos de desbloqueio.")).toBeVisible();

    const joao = await browser.newPage();
    await signIn(joao, decideEmail("joao.teixeira"));
    await joao.getByRole("button", { name: /^Notificações/ }).click();
    await joao
      .getByRole("dialog", { name: "Notificações" })
      .getByRole("button", { name: /Desbloqueio de 25 e 26 nov aprovado por Carlos Mendes/ })
      .click();
    await expect(joao).toHaveURL(/\/pt\/horas\?semana=2026-W48$/);
    const grid = joao.getByRole("table");
    // Only the unlocked days have fields to type in.
    await expect(grid.locator('input[aria-label$=", Qua 25, horas"]').first()).toBeEnabled();
    await expect(grid.locator('input[aria-label$=", Qui 26, horas"]').first()).toBeEnabled();
    await expect(grid.locator('input[aria-label$=", Seg 23, horas"]')).toHaveCount(0);
    await expect(
      joao.getByText("Aberto para corrigir: 25 e 26 nov. Depois volte a submeter a semana."),
    ).toBeVisible();
    await joao.close();
  });

  test("approved vacation and absence refused with a reason", async ({ page, browser }) => {
    const decideEmail = (name: string) => `${name}@${SHELL_DOMAINS.decide}`;
    await signIn(page, decideEmail("carlos.mendes"));
    await page.goto("/pt/aprovacoes");
    await tab(page, /^Férias e ausências/).click();
    const toasts = page.getByRole("region", { name: "Avisos" });

    await page
      .getByRole("region", { name: "Ana Ribeiro · Férias" })
      .getByRole("button", { name: "Aprovar" })
      .click();
    await expect(toasts).toContainText("Pedido aprovado");
    await expect(toasts).toContainText("Ana Ribeiro · Férias, 28 a 31 dez.");

    const dayOff = page.getByRole("region", { name: "João Teixeira · Dia cedido" });
    await dayOff.getByRole("button", { name: "Recusar" }).click();
    await dayOff.getByLabel(/^Motivo da recusa/).fill("Nesse dia há entrega do projeto.");
    await dayOff.getByRole("button", { name: "Recusar pedido" }).click();
    await expect(toasts).toContainText("Pedido recusado");
    await expect(toasts).toContainText("João Teixeira recebe uma notificação.");
    await expect(page.getByText("Não há pedidos de férias nem de ausências.")).toBeVisible();

    // Ana sees the approved vacation in the calendar.
    const ana = await browser.newPage();
    await signIn(ana, decideEmail("ana.ribeiro"));
    await expect(ana.getByTestId("vacation-balance")).toHaveText(
      "6 dias disponíveis · 0 em aprovação",
    );
    await expect(ana.locator('button[data-date="2026-12-28"]')).toHaveAttribute(
      "title",
      /^Férias aprovadas/,
    );
    await ana.close();

    // João sees the refused line, with the reason, and can correct it.
    const joao = await browser.newPage();
    await signIn(joao, decideEmail("joao.teixeira"));
    await joao.goto("/pt/horas?semana=2026-W52");
    const line = joao.getByRole("table").getByRole("row").filter({ hasText: "Dia cedido" });
    await expect(line.getByTestId("line-status")).toHaveText("Rejeitada");
    await expect(line).toContainText("“Nesse dia há entrega do projeto.”");
    await expect(joao.getByLabel("Dia cedido, Qui 24, horas")).toBeEnabled();
    await joao.close();
  });
});
