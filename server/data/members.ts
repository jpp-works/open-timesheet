import "server-only";
import type { AccessRole, MemberStatus } from "@/generated/prisma/client";
import { nextWeeklyChange, ownWeeklyOn, weeklyHoursOn, type Schedule } from "@/lib/calc";
import type { IsoDate } from "@/lib/dates";
import type { ScopedDb } from "./scoped";

// The company's people for Management › Users (Gestao.dc.html).

const toIso = (date: Date): IsoDate => date.toISOString().slice(0, 10);

export type MemberRow = {
  id: string;
  name: string;
  email: string;
  jobTitle: string;
  access: AccessRole;
  status: MemberStatus;
  baseRateCents: number;
  vacationBaseDays: number;
  /** Weekly hours in force today (the person's, if they have their own working time). */
  weeklyTenths: number;
  /** Has their own working time, below the company's. */
  partTime: boolean;
  /** Own working time in force today (null: follows the company's). */
  ownWeeklyTenths: number | null;
  /** Next scheduled change of the weekly hours (null: none). */
  nextWeekly: { weeklyTenths: number; from: IsoDate } | null;
  /** Days carried over from the previous year (today's year balance). */
  carriedOverDays: number;
  /** Projects they are PM of. */
  pmProjects: number;
  /** Phases they work in, with the hourly cost of each. */
  phases: {
    projectCode: string;
    projectName: string;
    phaseName: string;
    active: boolean;
    rateCents: number;
  }[];
};

export async function loadMembers(
  db: ScopedDb,
  today: IsoDate,
): Promise<{ members: MemberRow[]; companyWeeklyTenths: number }> {
  const year = Number(today.slice(0, 4));
  const [members, schedules] = await Promise.all([
    db.member.findMany({
      include: {
        user: { select: { name: true, email: true } },
        vacationBalances: { where: { year }, select: { carriedOverDays: true } },
        _count: { select: { managedProjects: true } },
        phaseMemberships: {
          include: { phase: { include: { project: true } } },
          orderBy: { addedAt: "asc" },
        },
      },
    }),
    db.scheduleChange.findMany(),
  ]);
  const toSchedule = (s: (typeof schedules)[number]): Schedule => ({
    weeklyHoursTenths: s.weeklyHoursTenths,
    effectiveFrom: toIso(s.effectiveFrom),
  });
  const company = schedules.filter((s) => s.memberId === null).map(toSchedule);
  const companyWeeklyTenths = weeklyHoursOn(today, company);

  const rows = members.map((member): MemberRow => {
    const own = schedules.filter((s) => s.memberId === member.id).map(toSchedule);
    const weeklyTenths = weeklyHoursOn(today, company, own);
    return {
      id: member.id,
      name: member.user.name,
      email: member.user.email,
      jobTitle: member.jobTitle,
      access: member.access,
      status: member.status,
      baseRateCents: member.baseRateCents,
      vacationBaseDays: member.vacationBaseDays,
      weeklyTenths,
      partTime: weeklyTenths < companyWeeklyTenths,
      ownWeeklyTenths: ownWeeklyOn(today, own),
      nextWeekly: nextWeeklyChange(today, company, own),
      carriedOverDays: member.vacationBalances[0]?.carriedOverDays ?? 0,
      pmProjects: member._count.managedProjects,
      phases: member.phaseMemberships.map((pm) => ({
        projectCode: pm.phase.project.code,
        projectName: pm.phase.project.name,
        phaseName: pm.phase.name,
        active: pm.phase.status === "ACTIVE",
        rateCents: pm.rateCents,
      })),
    };
  });
  rows.sort((a, b) => a.name.localeCompare(b.name, "pt"));
  return { members: rows, companyWeeklyTenths };
}
