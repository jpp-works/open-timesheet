import "server-only";
import ExcelJS from "exceljs";
import type { getTranslations } from "next-intl/server";
import type { DaysToExhaust } from "@/lib/calc";
import type { ApprovedHoursRow, Overview, ProjectDashboard } from "@/server/data/dashboard";

// Excel export (Phase 7 decisions): the overview in one "Projetos" sheet with totals; the project
// in "Resumo", "Fases", "Equipa", "Custo por semana" and "Horas aprovadas". Real numbers (not
// text), formatted as €, %, h; the texts in the session language.

export type ExportT = Awaited<ReturnType<typeof getTranslations<"Dashboard.export">>>;

const EUROS = '#,##0 "€";-#,##0 "€"';
const RATE = '#,##0.00 "€"';
const PCT = "0.0%";
const HOURS = "#,##0.0";
const WHOLE = "#,##0";

type Column = { header: string; width: number; numFmt?: string };

/** A sheet with a title, subtitle and fixed header; returns it for the rows. */
function sheet(
  workbook: ExcelJS.Workbook,
  name: string,
  title: string,
  subtitle: string,
  columns: Column[],
) {
  const ws = workbook.addWorksheet(name, { views: [{ state: "frozen", ySplit: 4 }] });
  ws.columns = columns.map((c) => ({
    width: c.width,
    style: c.numFmt ? { numFmt: c.numFmt } : {},
  }));
  ws.getCell("A1").value = title;
  ws.getCell("A1").font = { bold: true, size: 14 };
  ws.getCell("A2").value = subtitle;
  ws.getCell("A2").font = { color: { argb: "FF5C626E" } };
  const header = ws.getRow(4);
  header.values = columns.map((c) => c.header);
  header.font = { bold: true };
  header.eachCell((cell) => {
    cell.border = { bottom: { style: "thin", color: { argb: "FFDCDCD6" } } };
  });
  return ws;
}

const cents = (value: number) => Math.round(value) / 100;
const daysValue = (days: DaysToExhaust | null, t: ExportT) =>
  !days ? null : days.kind === "days" ? Math.round(days.days) : t(`days.${days.kind}`);

export async function overviewWorkbook(
  overview: Overview,
  title: string,
  subtitle: string,
  t: ExportT,
) {
  const workbook = new ExcelJS.Workbook();
  workbook.created = new Date();
  const ws = sheet(workbook, t("sheets.projects"), title, subtitle, [
    { header: t("columns.code"), width: 11 },
    { header: t("columns.project"), width: 44 },
    { header: t("columns.client"), width: 28 },
    { header: t("columns.pm"), width: 20 },
    { header: t("columns.value"), width: 14, numFmt: EUROS },
    { header: t("columns.cost"), width: 14, numFmt: EUROS },
    { header: t("columns.pending"), width: 14, numFmt: EUROS },
    { header: t("columns.available"), width: 16, numFmt: EUROS },
    { header: t("columns.consumption"), width: 12, numFmt: PCT },
    { header: t("columns.hoursLeft"), width: 14, numFmt: WHOLE },
    { header: t("columns.daysLeft"), width: 14, numFmt: WHOLE },
    { header: t("columns.status"), width: 22 },
  ]);
  for (const p of overview.projects) {
    const f = p.figures;
    ws.addRow([
      p.code,
      p.name,
      p.client,
      p.pmNames.join(", "),
      cents(f.valueCents),
      cents(f.costCents),
      cents(f.pendingCostCents),
      cents(f.availableCents),
      f.consumption,
      f.remainingHours === null ? null : Math.round(f.remainingHours),
      daysValue(f.daysToExhaust, t),
      t(`light.${f.light}`),
    ]);
  }
  const c = overview.company;
  const total = ws.addRow([
    t("total"),
    t("projectCount", { count: c.projectCount }),
    null,
    null,
    cents(c.valueCents),
    cents(c.costCents),
    cents(c.pendingCostCents),
    cents(c.availableCents),
  ]);
  total.font = { bold: true };
  total.eachCell((cell) => {
    cell.border = { top: { style: "thin", color: { argb: "FFDCDCD6" } } };
  });
  return workbook;
}

export async function projectWorkbook(
  data: ProjectDashboard,
  hours: ApprovedHoursRow[],
  subtitle: string,
  t: ExportT,
) {
  const workbook = new ExcelJS.Workbook();
  workbook.created = new Date();
  const { project } = data;
  const f = project.figures;
  const title = `${project.code} · ${project.name}`;

  const summary = sheet(workbook, t("sheets.summary"), title, subtitle, [
    { header: t("columns.item"), width: 34 },
    { header: t("columns.amount"), width: 30 },
  ]);
  const item = (label: string, value: ExcelJS.CellValue, numFmt?: string) => {
    const row = summary.addRow([label, value]);
    if (numFmt) row.getCell(2).numFmt = numFmt;
    row.getCell(2).alignment = { horizontal: "right" };
  };
  item(t("summary.client"), project.client);
  item(t("summary.pms"), project.pms.map((p) => p.name).join(", "));
  item(t("summary.margin"), project.targetMarginBp / 10_000, PCT);
  item(t("summary.value"), cents(f.valueCents), EUROS);
  item(t("summary.cost"), cents(f.costCents), EUROS);
  item(t("summary.pending"), cents(f.pendingCostCents), EUROS);
  item(t("summary.available"), cents(f.availableCents), EUROS);
  item(t("summary.consumption"), f.consumption, PCT);
  item(
    t("summary.hoursLeft"),
    f.remainingHours === null ? null : Math.round(f.remainingHours),
    WHOLE,
  );
  item(
    t("summary.averageRate"),
    f.averageRateCents === null ? null : cents(f.averageRateCents),
    RATE,
  );
  item(t("summary.daysLeft"), daysValue(f.daysToExhaust, t), WHOLE);
  item(t("summary.pace"), f.dailyRateCents === null ? null : cents(f.dailyRateCents), EUROS);
  item(t("summary.status"), t(`light.${f.light}`));

  const phases = sheet(workbook, t("sheets.phases"), title, subtitle, [
    { header: t("columns.phase"), width: 30 },
    { header: t("columns.state"), width: 12 },
    { header: t("columns.budget"), width: 14, numFmt: EUROS },
    { header: t("columns.cost"), width: 14, numFmt: EUROS },
    { header: t("columns.pending"), width: 14, numFmt: EUROS },
    { header: t("columns.available"), width: 16, numFmt: EUROS },
    { header: t("columns.consumption"), width: 12, numFmt: PCT },
    { header: t("columns.hoursLeft"), width: 14, numFmt: WHOLE },
    { header: t("columns.daysLeft"), width: 14, numFmt: WHOLE },
  ]);
  project.phases.forEach((ph, i) => {
    const pf = f.phases[i]!;
    const active = pf.status === "active";
    phases.addRow([
      ph.name,
      t(`phaseState.${pf.status}`),
      cents(pf.valueCents),
      cents(pf.costCents),
      cents(pf.pendingCostCents),
      cents(pf.availableCents),
      pf.consumption,
      active && pf.remainingHours !== null ? Math.round(pf.remainingHours) : null,
      active ? daysValue(pf.daysToExhaust, t) : null,
    ]);
  });

  const team = sheet(workbook, t("sheets.team"), title, subtitle, [
    { header: t("columns.person"), width: 24 },
    { header: t("columns.role"), width: 28 },
    { header: t("columns.hours"), width: 10, numFmt: HOURS },
    // The current hourly cost; the cost is the actual one (with the hourly cost of each approval),
    // so hours × hourly cost may not give the cost (6 Nov 2026 trial).
    { header: t("columns.currentRate"), width: 22, numFmt: RATE },
    { header: t("columns.cost"), width: 14, numFmt: EUROS },
    { header: t("columns.alone"), width: 18, numFmt: WHOLE },
  ]);
  for (const person of data.team) {
    team.addRow([
      person.name,
      person.isPm ? t("pmRole", { role: person.jobTitle }) : person.jobTitle,
      person.hoursTenths / 10,
      person.rateCents === null ? null : cents(person.rateCents),
      cents(person.costCents),
      person.aloneHours === null ? null : Math.round(person.aloneHours),
    ]);
  }

  const weeks = sheet(workbook, t("sheets.weeks"), title, subtitle, [
    { header: t("columns.week"), width: 10 },
    { header: t("columns.weekStart"), width: 14 },
    { header: t("columns.cumulative"), width: 18, numFmt: EUROS },
  ]);
  for (const w of data.weeks) {
    const row = weeks.addRow([w.week, new Date(`${w.monday}T00:00:00Z`), cents(w.cumulativeCents)]);
    row.getCell(2).numFmt = t("dateFormat");
  }
  if (f.pendingCostCents > 0) {
    weeks.addRow([]);
    const row = weeks.addRow([t("pendingNote"), null, cents(f.pendingCostCents)]);
    row.font = { italic: true };
  }

  const approved = sheet(workbook, t("sheets.hours"), title, subtitle, [
    { header: t("columns.person"), width: 24 },
    { header: t("columns.week"), width: 10 },
    { header: t("columns.weekStart"), width: 14 },
    { header: t("columns.phase"), width: 30 },
    { header: t("columns.hours"), width: 10, numFmt: HOURS },
    { header: t("columns.rate"), width: 14, numFmt: RATE },
    { header: t("columns.cost"), width: 14, numFmt: EUROS },
  ]);
  for (const h of hours) {
    const row = approved.addRow([
      h.name,
      h.week,
      new Date(`${h.monday}T00:00:00Z`),
      h.phaseName,
      h.hoursTenths / 10,
      cents(h.rateCents),
      // Exact cost (hours × hourly cost), shown with 2 decimals: adding up the column gives the
      // cost in Resumo, which only rounds the total.
      (h.hoursTenths * h.rateCents) / 1000,
    ]);
    row.getCell(3).numFmt = t("dateFormat");
  }
  return workbook;
}
