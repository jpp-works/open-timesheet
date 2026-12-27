import { createTranslator, hasLocale } from "next-intl";
import { routing, type AppLocale } from "@/i18n/routing";
import { MESSAGES } from "@/i18n/messages";
import { isProjectOrder } from "@/lib/calc";
import { formatLongDate } from "@/lib/format/dates";
import { ctxCan } from "@/server/auth/context";
import { getActiveCtx } from "@/server/auth/session";
import {
  dashboardPms,
  loadApprovedHours,
  loadOverview,
  loadProjectDashboard,
} from "@/server/data/dashboard";
import { forCompany } from "@/server/data/db";
import { overviewWorkbook, projectWorkbook, type ExportT } from "@/server/export/dashboard";
import { appToday } from "@/server/today";

// Dashboard Excel export (Phase 7 decisions). Read-only: ?projeto=<id> for one project; without it,
// the overview (?vista=pm&pm=… for the admin). Same permissions as the screen: the PM only gets
// their own projects.
export async function GET(request: Request) {
  // With the temporary password still unchanged, same as no session (the proxy does not protect
  // /api).
  const ctx = await getActiveCtx();
  if (!ctx || ctx.kind !== "member" || !ctxCan(ctx, "dashboard.access")) {
    return new Response(null, { status: 401 });
  }
  const params = new URL(request.url).searchParams;
  const asked = params.get("lingua");
  const locale: AppLocale = hasLocale(routing.locales, asked) ? asked : routing.defaultLocale;
  // A route handler has no route locale: the translator is built with the messages of the requested
  // language (getTranslations reads the route locale, which does not exist here).
  const messages = MESSAGES[locale];
  const translator = (namespace: "Dashboard" | "Dashboard.export") =>
    createTranslator({ locale, messages, namespace, timeZone: "Europe/Lisbon" });
  const t = translator("Dashboard.export") as unknown as ExportT;
  const dash = translator("Dashboard");
  const admin = ctxCan(ctx, "dashboard.company");
  const db = forCompany(ctx.companyId);
  const today = appToday();
  const subtitle = dash("subtitle", { date: formatLongDate(today, locale) });

  let workbook;
  let name: string;
  const projectId = params.get("projeto");
  if (projectId) {
    if (!ctxCan(ctx, "finance.view", { projectId })) return new Response(null, { status: 404 });
    const [data, hours] = await Promise.all([
      loadProjectDashboard(db, today, projectId, admin ? {} : { managedBy: ctx.memberId }),
      loadApprovedHours(db, projectId),
    ]);
    if (!data) return new Response(null, { status: 404 });
    workbook = await projectWorkbook(data, hours, subtitle, t);
    name = data.project.code;
  } else {
    const askedOrder = params.get("ordem");
    const order = isProjectOrder(askedOrder) ? askedOrder : "critical";
    const pms = admin && params.get("vista") === "pm" ? await dashboardPms(db) : [];
    const pm = pms.find((p) => p.memberId === params.get("pm")) ?? pms[0];
    const managedBy = admin ? pm?.memberId : ctx.memberId;
    const overview = await loadOverview(db, today, { managedBy, order });
    const title = !admin
      ? dash("title.mine")
      : pm
        ? dash("title.pm", { name: pm.name })
        : dash("title.company");
    workbook = await overviewWorkbook(overview, title, subtitle, t);
    name = !admin ? t("file.mine") : pm ? pm.name : t("file.company");
  }

  const buffer = await workbook.xlsx.writeBuffer();
  const slug = name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  const filename = `timesheet-${slug}-${today}.xlsx`;
  return new Response(buffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
