import { Suspense } from "react";
import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { ApprovalsView } from "@/components/approvals/approvals-view";
import { ApprovalsSkeleton } from "@/components/approvals/approvals-skeleton";
import { ClientMessages } from "@/i18n/client-messages";
import type { AppLocale } from "@/i18n/routing";
import { diffDays, todayInLisbon } from "@/lib/dates";
import { formatWhen } from "@/lib/format/dates";
import { requireMember } from "@/server/auth/guards";
import {
  loadAbsenceApprovals,
  loadHourApprovals,
  loadUnlockApprovals,
  loadVacationUnlockApprovals,
} from "@/server/data/approvals";
import { forCompany } from "@/server/data/db";
import { appNow, appToday } from "@/server/today";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Shell.nav");
  return { title: t("approvals") };
}

// Approvals (Aprovacoes.dc.html): what this person decides, oldest first. PMs and admins only
// (approvals.access).
async function Approvals() {
  const ctx = await requireMember("approvals.access");
  const db = forCompany(ctx.companyId);
  const approver = { memberId: ctx.memberId, role: ctx.role };
  const [hours, unlocks, absences, vacationUnlocks, locale] = await Promise.all([
    loadHourApprovals(db, approver),
    loadUnlockApprovals(db, approver),
    loadAbsenceApprovals(db, approver),
    loadVacationUnlockApprovals(db, approver),
    getLocale(),
  ]);
  const today = appToday();
  const now = appNow();
  return (
    <ApprovalsView
      role={ctx.role === "ADMIN" ? "ADMIN" : "PM"}
      hours={hours.map((week) => ({
        ...week,
        ageDays: Math.max(0, diffDays(todayInLisbon(week.submittedAt), today)),
      }))}
      unlocks={unlocks.map((item) => ({
        ...item,
        when: formatWhen(item.submittedAt, locale as AppLocale, now),
      }))}
      absences={absences}
      vacationUnlocks={vacationUnlocks.map((item) => ({
        ...item,
        when: formatWhen(item.submittedAt, locale as AppLocale, now),
      }))}
    />
  );
}

export default function ApprovalsPage() {
  return (
    <ClientMessages namespaces={["Approvals", "Toasts"]}>
      <Suspense fallback={<ApprovalsSkeleton />}>
        <Approvals />
      </Suspense>
    </ClientMessages>
  );
}
