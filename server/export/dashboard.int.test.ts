import { mondayOf } from "@/lib/dates";
import ExcelJS from "exceljs";
import { createTranslator } from "next-intl";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import messages from "@/messages/pt.json";
import { REFERENCE_DATE } from "@/prisma/seed/example-company";
import { seedExampleCompany, seedOtherCompanies } from "@/prisma/seed/write";
import { resetTestDb, testDb } from "@/tests/integration/db";
import { loadApprovedHours, loadOverview, loadProjectDashboard } from "../data/dashboard";
import { scopeToCompany } from "../data/scoped";
import { overviewWorkbook, projectWorkbook, type ExportT } from "./dashboard";

// Excel export with the seed: the sheets, the headers and the numbers of the acceptance table, read
// back from the generated file.

let companyId: string;
let project: Map<string, string>;
const db = () => scopeToCompany(testDb, companyId);
const t = createTranslator({
  locale: "pt",
  messages,
  namespace: "Dashboard.export",
}) as unknown as ExportT;

/** Writes and reads back, as someone opening the file would. */
async function reread(workbook: ExcelJS.Workbook) {
  const copy = new ExcelJS.Workbook();
  await copy.xlsx.load(await workbook.xlsx.writeBuffer());
  return copy;
}

beforeAll(async () => {
  await resetTestDb();
  const seeded = await seedExampleCompany(testDb);
  await seedOtherCompanies(testDb);
  companyId = seeded.companyId;
  project = seeded.projectIds as Map<string, string>;
}, 120_000);

afterAll(async () => {
  await testDb.$disconnect();
});

describe("Excel", () => {
  it("overview: one Projetos sheet with totals", async () => {
    const overview = await loadOverview(db(), REFERENCE_DATE, { order: "critical" });
    const book = await reread(await overviewWorkbook(overview, "Empresa", "Valores…", t));
    expect(book.worksheets.map((w) => w.name)).toEqual(["Projetos"]);
    const ws = book.getWorksheet("Projetos")!;
    expect(ws.getCell("A1").value).toBe("Empresa");
    expect(ws.getRow(4).getCell(2).value).toBe("Projeto");
    const freixo = ws.getRows(5, 8)!.find((r) => r.getCell(1).value === "2026-014")!;
    expect(freixo.getCell(5).value).toBe(48_000);
    expect(freixo.getCell(6).value).toBe(21_400);
    expect(freixo.getCell(8).value).toBe(14_600);
    expect(Math.round((freixo.getCell(9).value as number) * 100)).toBe(59);
    expect(freixo.getCell(10).value).toBe(471);
    expect(freixo.getCell(11).value).toBe(36);
    expect(freixo.getCell(12).value).toBe("Dentro do orçamento");
    expect(ws.getRow(5).getCell(11).value).toBe("esgotado");
    const total = ws.getRow(13);
    expect(total.getCell(1).value).toBe("Total");
    expect(total.getCell(2).value).toBe("8 projetos");
    expect(Math.round(total.getCell(6).value as number)).toBe(94_100);
    expect(Math.round(total.getCell(7).value as number)).toBe(3_856);
    expect(Math.round(total.getCell(8).value as number)).toBe(31_710);
  });

  it("project: five sheets and the approved hours matching the cost", async () => {
    const id = project.get("freixo")!;
    const [data, hours] = await Promise.all([
      loadProjectDashboard(db(), REFERENCE_DATE, id, {}),
      loadApprovedHours(db(), id),
    ]);
    const book = await reread(await projectWorkbook(data!, hours, "Valores…", t));
    expect(book.worksheets.map((w) => w.name)).toEqual([
      "Resumo",
      "Fases",
      "Equipa",
      "Custo por semana",
      "Horas aprovadas",
    ]);
    const summary = book.getWorksheet("Resumo")!;
    expect(summary.getCell("A1").value).toBe("2026-014 · Ponte pedonal do Freixo");
    expect(summary.getCell("B8").value).toBe(48_000);
    expect(summary.getCell("B9").value).toBe(21_400);
    const phases = book.getWorksheet("Fases")!;
    expect(phases.getRow(5).getCell(2).value).toBe("Fechada");
    expect(phases.getRow(5).getCell(8).value).toBeNull();
    expect(phases.getRow(6).getCell(4).value).toBe(13_532);
    const team = book.getWorksheet("Equipa")!;
    // The hourly cost is the current one (the cost is the actual one): the title says so (6 Nov
    // 2026 trial).
    expect(team.getRow(4).getCell(4).value).toBe("Custo/hora na fase atual (€)");
    expect(team.getRow(5).values).toEqual(
      expect.arrayContaining(["Ana Ribeiro", 240, 38, 9_120, 384]),
    );
    const weeks = book.getWorksheet("Custo por semana")!;
    expect(weeks.getRow(5).getCell(1).value).toBe(35);
    const approved = book.getWorksheet("Horas aprovadas")!;
    const rows = approved.getRows(5, approved.rowCount - 4)!;
    const sum = (col: number) => rows.reduce((s, r) => s + (r.getCell(col).value as number), 0);
    expect(Math.round(sum(5))).toBe(713);
    expect(Math.round(sum(7))).toBe(21_400);
  });

  it("approved hours: people with the same name are not merged and the total matches to the cent (bug 19)", async () => {
    const id = project.get("freixo")!;
    const execution = await testDb.phase.findFirstOrThrow({
      where: { projectId: id, name: "Projeto de execução" },
    });
    const entries = await testDb.timeEntry.findMany({
      where: { phaseId: execution.id, status: "APPROVED" },
      include: { member: { include: { user: true } } },
      orderBy: { date: "asc" },
    });
    const weekOf = (d: Date) => mondayOf(d.toISOString().slice(0, 10));
    // Two people in the same week: the second one now has the name and hourly cost of the first.
    const a = entries[0];
    const sameWeek = entries.filter(
      (e) => weekOf(e.date) === weekOf(a.date) && e.memberId !== a.memberId,
    );
    const b = sameWeek[0];
    const bWeek = entries.filter(
      (e) => e.memberId === b.memberId && weekOf(e.date) === weekOf(a.date),
    );
    // Two lines with half a cent each (7.5 h × €37.55 = €281.625), in weeks of person a.
    const halves = entries
      .filter((e) => e.memberId === a.memberId && weekOf(e.date) !== weekOf(a.date))
      .filter((e, k, all) => all.findIndex((x) => weekOf(x.date) === weekOf(e.date)) === k)
      .slice(0, 2);
    const aWeeks = entries.filter(
      (e) => e.memberId === a.memberId && halves.some((h) => weekOf(h.date) === weekOf(e.date)),
    );

    const before = await loadApprovedHours(db(), id);
    const saved = [...bWeek, ...aWeeks].map((e) => ({
      id: e.id,
      hoursTenths: e.hoursTenths,
      approvedRateCents: e.approvedRateCents,
    }));
    try {
      await testDb.user.update({
        where: { id: b.member.userId },
        data: { name: a.member.user.name },
      });
      await testDb.timeEntry.updateMany({
        where: { id: { in: bWeek.map((e) => e.id) } },
        data: { approvedRateCents: a.approvedRateCents },
      });
      // In the weeks of the two lines, a single 7.5 h entry at €37.55; the others at 0 h.
      for (const e of aWeeks) {
        const half = halves.some((h) => h.id === e.id);
        await testDb.timeEntry.update({
          where: { id: e.id },
          data: { hoursTenths: half ? 75 : 0, approvedRateCents: 3755 },
        });
      }
      const [data, hours] = await Promise.all([
        loadProjectDashboard(db(), REFERENCE_DATE, id, {}),
        loadApprovedHours(db(), id),
      ]);
      expect(hours.length).toBe(before.length);
      const book = await reread(await projectWorkbook(data!, hours, "Valores…", t));
      const sheetRows = book.getWorksheet("Horas aprovadas")!;
      const rows = sheetRows.getRows(5, sheetRows.rowCount - 4)!;
      const total = rows.reduce((sum, r) => sum + (r.getCell(7).value as number), 0);
      expect(Math.round(total * 100)).toBe(data!.project.figures.costCents);
    } finally {
      await testDb.user.update({
        where: { id: b.member.userId },
        data: { name: b.member.user.name },
      });
      for (const e of saved) {
        await testDb.timeEntry.update({
          where: { id: e.id },
          data: { hoursTenths: e.hoursTenths, approvedRateCents: e.approvedRateCents },
        });
      }
    }
  });
});
