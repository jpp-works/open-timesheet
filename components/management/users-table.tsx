"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { AppLocale } from "@/i18n/routing";
import { formatDayMonth } from "@/lib/format/dates";
import { formatHours } from "@/lib/format/hours";
import { initials } from "@/lib/format/initials";
import { formatMoney } from "@/lib/format/money";
import { cn } from "@/lib/utils";
import type { IsoDate } from "@/lib/dates";
import type { MemberRow } from "@/server/data/members";
import type { CarryOverView } from "@/server/data/vacation-year";
import { CarryOverSheet } from "./carry-over-sheet";
import { MemberSheet } from "./member-sheet";

// Management › Users (Gestao.dc.html): search by name or email, access and status filters, count,
// and the table with access, base hourly cost, weekly hours, vacation and status. Inactive and
// anonymised people are faded.

type AccessFilter = "all" | MemberRow["access"];
type StateFilter = "active" | "inactive" | "all";

const ACCESS_CHIP: Record<MemberRow["access"], string> = {
  ADMIN: "bg-primary text-primary-foreground",
  PM: "bg-status-tint text-primary",
  USER: "bg-secondary text-secondary-foreground",
};
const STATUS_DOT: Record<MemberRow["status"], string> = {
  ACTIVE: "bg-success",
  INVITED: "bg-warning",
  INACTIVE: "bg-muted-foreground",
  ANONYMIZED: "bg-muted-foreground",
};

const off = (member: MemberRow) => member.status === "INACTIVE" || member.status === "ANONYMIZED";

export function UsersTable({
  members,
  today,
  companyWeeklyTenths,
  carryOver,
}: {
  members: MemberRow[];
  today: IsoDate;
  companyWeeklyTenths: number;
  /** Previous year's close (null: nobody to carry over). */
  carryOver: CarryOverView | null;
}) {
  const t = useTranslations("Management.users");
  const m = useTranslations("Management.member");
  // Open panel: "new" for a new user, or the id of the person being edited.
  const [editing, setEditing] = useState<string | null>(null);
  const [carrying, setCarrying] = useState(false);
  const locale = useLocale() as AppLocale;
  const [query, setQuery] = useState("");
  const [access, setAccess] = useState<AccessFilter>("all");
  const [state, setState] = useState<StateFilter>("active");

  const q = query.trim().toLocaleLowerCase();
  const rows = members.filter(
    (m) =>
      (!q || m.name.toLocaleLowerCase().includes(q) || m.email.toLocaleLowerCase().includes(q)) &&
      (access === "all" || m.access === access) &&
      (state === "all" || (state === "inactive" ? off(m) : !off(m))),
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="users-q" className="sr-only">
            {t("search")}
          </label>
          <Input
            id="users-q"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("searchPlaceholder")}
            className="w-[260px] max-w-full max-md:w-full"
          />
          <Select value={access} onValueChange={(v) => setAccess(v as AccessFilter)}>
            <SelectTrigger aria-label={t("access")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("allAccess")}</SelectItem>
              {(["USER", "PM", "ADMIN"] as const).map((value) => (
                <SelectItem key={value} value={value}>
                  {t(`accessLabels.${value}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={state} onValueChange={(v) => setState(v as StateFilter)}>
            <SelectTrigger aria-label={t("state")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(["active", "inactive", "all"] as const).map((value) => (
                <SelectItem key={value} value={value}>
                  {t(`states.${value}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <span className="pl-1 text-xs text-muted-foreground" data-testid="users-count">
            {t("count", {
              total: members.length,
              active: members.filter((m) => m.status === "ACTIVE").length,
              invites: members.filter((m) => m.status === "INVITED").length,
            })}
          </span>
        </div>
        {/* ml-auto: when they do not fit on the filter row, the buttons stay on the right. */}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {carryOver && (
            <Button
              type="button"
              variant="outline"
              className="h-9 px-3.5"
              onClick={() => setCarrying(true)}
            >
              {t("carryOver", { year: carryOver.year })}
            </Button>
          )}
          <Button type="button" className="h-9 px-3.5" onClick={() => setEditing("new")}>
            {m("newUser")}
          </Button>
        </div>
      </div>

      <div className="relative overflow-x-auto rounded-lg border bg-card">
        <table data-stack className="w-full min-w-[800px] border-collapse text-sm">
          <thead>
            <tr className="text-xs text-muted-foreground">
              <th scope="col" className="pt-3 pr-3 pb-2.5 pl-5 text-left font-medium">
                {t("columns.name")}
              </th>
              <th scope="col" className="p-3 text-left font-medium">
                {t("columns.access")}
              </th>
              <th scope="col" className="p-3 text-right font-medium">
                {t("columns.base")}
              </th>
              <th scope="col" className="p-3 text-right font-medium">
                {t("columns.week")}
              </th>
              <th scope="col" className="p-3 text-right font-medium">
                {t("columns.vacation")}
              </th>
              <th scope="col" className="p-3 text-left font-medium">
                {t("columns.status")}
              </th>
              <th scope="col" className="w-20 py-3 pr-5 pl-3">
                <span className="sr-only">{t("columns.actions")}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((member) => (
              <tr key={member.id} className={cn("border-t", off(member) && "opacity-60")}>
                <th scope="row" className="py-2.5 pr-3 pl-5 text-left font-normal">
                  <div className="flex items-center gap-3">
                    <span
                      aria-hidden
                      className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-secondary text-xs font-semibold text-secondary-foreground"
                    >
                      {initials(member.name)}
                    </span>
                    <div className="min-w-0">
                      <div className="font-medium">{member.name}</div>
                      <div className="text-xs text-muted-foreground">
                        {member.jobTitle} · {member.email}
                      </div>
                    </div>
                  </div>
                </th>
                <td data-label={t("columns.access")} className="px-3 py-2.5">
                  <span
                    className={cn(
                      "inline-flex h-[22px] items-center rounded-sm px-2 text-xs font-medium whitespace-nowrap",
                      ACCESS_CHIP[member.access],
                    )}
                  >
                    {t(`accessLabels.${member.access}`)}
                  </span>
                </td>
                <td
                  data-label={t("columns.base")}
                  className="px-3 py-2.5 text-right font-mono font-medium tabular-nums"
                >
                  {t("perHour", { value: formatMoney(member.baseRateCents, locale) })}
                </td>
                <td data-label={t("columns.week")} className="px-3 py-2.5 text-right">
                  <span className="font-mono font-medium tabular-nums">
                    {t("hours", { value: formatHours(member.weeklyTenths, locale) })}
                  </span>
                  {member.partTime && (
                    <div className="text-xs text-muted-foreground">{t("partTime")}</div>
                  )}
                  {/* Change already scheduled (6 Nov 2026 trial: it was not visible anywhere). */}
                  {member.nextWeekly && (
                    <div className="text-xs whitespace-nowrap text-muted-foreground">
                      {t("nextWeekly", {
                        hours: formatHours(member.nextWeekly.weeklyTenths, locale),
                        date: formatDayMonth(member.nextWeekly.from, locale),
                      })}
                    </div>
                  )}
                </td>
                <td
                  data-label={t("columns.vacation")}
                  className="px-3 py-2.5 text-right font-mono font-medium tabular-nums"
                >
                  {t("days", { count: member.vacationBaseDays })}
                </td>
                <td data-label={t("columns.status")} className="px-3 py-2.5">
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      aria-hidden
                      className={cn("size-2 rounded-full", STATUS_DOT[member.status])}
                    />
                    {t(`statuses.${member.status}`)}
                  </span>
                </td>
                <td className="py-2.5 pr-5 pl-3 text-right">
                  <Button
                    type="button"
                    variant="outline"
                    className="h-8 px-3 text-xs"
                    disabled={member.status === "ANONYMIZED"}
                    aria-label={m("editLabel", { name: member.name })}
                    onClick={() => setEditing(member.id)}
                  >
                    {m("edit")}
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && (
          <div className="px-6 py-10 text-center text-muted-foreground">{t("empty")}</div>
        )}
      </div>
      <p className="text-xs text-muted-foreground">{t("rolesNote")}</p>
      <MemberSheet
        open={editing !== null}
        onOpenChange={(open) => !open && setEditing(null)}
        member={members.find((member) => member.id === editing) ?? null}
        today={today}
        companyWeeklyTenths={companyWeeklyTenths}
        anonymizedCount={members.filter((member) => member.status === "ANONYMIZED").length}
      />
      {carryOver && <CarryOverSheet open={carrying} onOpenChange={setCarrying} view={carryOver} />}
    </div>
  );
}
