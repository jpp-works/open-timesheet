import { randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import type { Prisma, PrismaClient } from "../../generated/prisma/client";
import { addDays, eachDay, isoWeekStart, isWorkday, calendarDays, type IsoDate } from "@/lib/dates";
import {
  COMPANY,
  COMPANY_START,
  OTHER_COMPANIES,
  PEOPLE,
  PROJECTS,
  REFERENCE_DATE,
  VACATIONS,
  type PersonKey,
  type ProjectKey,
} from "./example-company";
import { generateWeeks } from "./history";
import { PHASES, type PhaseKey } from "./plan";

// Writes the sample company to a database. Used by the development seed and by each visitor's demo
// copies (isDemo, server/demo).

const day = (date: IsoDate) => new Date(`${date}T00:00:00Z`);
const at = (date: IsoDate, time: string) => new Date(`${date}T${time}:00Z`);
const cents = (euros: number) => Math.round(euros * 100);
/** Marks the seed accounts (e.g. tutorial already seen). */
const SEEDED_AT = new Date("2026-03-02T09:00:00Z");
const tenths = (hours: number) => Math.round(hours * 10);

export type SeedPasswords = {
  /** Password of people who have already signed in (development). */
  regular: string;
  /** Temporary password of invited people (forces them to set a new one). */
  temporary: string;
};

export type SeedOptions = {
  isDemo?: boolean;
  /** Demo copy: deleted from this moment on. */
  demoExpiresAt?: Date;
  emailDomain?: string;
  /** Emails `ana.ribeiro+<tag>@exemplo.example` (demo copies: each email is unique). */
  emailTag?: string;
  passwords?: SeedPasswords;
  /** ANALYZE at the end (by default); demo copies skip it. */
  analyze?: boolean;
};

/** Hashes computed once per password (scrypt is slow on purpose). */
async function passwordHashes(passwords: SeedPasswords | undefined) {
  if (!passwords) return null;
  const [regular, temporary] = await Promise.all([
    hashPassword(passwords.regular),
    hashPassword(passwords.temporary),
  ]);
  return { regular, temporary };
}

/** Better Auth email and password account (providerId "credential"). */
async function createCredential(db: PrismaClient, userId: string, passwordHash: string) {
  await db.account.create({
    data: {
      id: randomUUID(),
      accountId: userId,
      providerId: "credential",
      userId,
      password: passwordHash,
    },
  });
}

export async function seedExampleCompany(db: PrismaClient, options: SeedOptions = {}) {
  const email = (address: string) => {
    if (options.emailTag)
      return address.replace("@empresa.example", `+${options.emailTag}@exemplo.example`);
    if (options.emailDomain) return address.replace("@empresa.example", `@${options.emailDomain}`);
    return address;
  };

  // ─── Company and settings ───
  const company = await db.company.create({
    data: {
      name: COMPANY.name,
      status: "ACTIVE",
      isDemo: options.isDemo ?? false,
      demoExpiresAt: options.demoExpiresAt ?? null,
      createdAt: at(COMPANY_START, "09:00"),
      settings: { create: { maxDailyHoursTenths: COMPANY.maxDailyHoursTenths } },
    },
  });
  const companyId = company.id;

  await db.scheduleChange.create({
    data: {
      companyId,
      weeklyHoursTenths: COMPANY.weeklyHoursTenths,
      effectiveFrom: day(COMPANY_START),
    },
  });
  await db.calendarDay.createMany({
    data: [
      ...COMPANY.calendar.municipal.map((m) => ({
        companyId,
        type: "MUNICIPAL" as const,
        name: m.name,
        month: m.month,
        day: m.day,
      })),
      ...COMPANY.calendar.companyDays.map((c) => ({
        companyId,
        type: "COMPANY" as const,
        name: c.name,
        date: day(c.date),
      })),
    ],
  });

  const absenceTypeIds = new Map<string, string>();
  for (const type of COMPANY.absenceTypes) {
    const created = await db.absenceType.create({
      data: { companyId, name: type.name, systemKey: "systemKey" in type ? type.systemKey : null },
    });
    absenceTypeIds.set(type.key, created.id);
  }
  const activityIds = new Map<string, string>();
  for (const activity of COMPANY.internalActivities) {
    const created = await db.internalActivity.create({ data: { companyId, name: activity.name } });
    activityIds.set(activity.key, created.id);
  }

  // ─── People ───
  const hashes = await passwordHashes(options.passwords);
  const memberIds = new Map<PersonKey, string>();
  for (const person of PEOPLE) {
    const user = await db.user.create({
      data: {
        id: randomUUID(),
        name: person.name,
        email: email(person.email),
        emailVerified: person.status !== "INVITED",
        mustChangePassword: person.status === "INVITED",
        // The seed does not open the tutorial by itself (they see it through "Ver tutorial").
        tutorialSeenAt: SEEDED_AT,
        createdAt: at(person.status === "INVITED" ? "2026-11-25" : COMPANY_START, "09:00"),
      },
    });
    const member = await db.member.create({
      data: {
        companyId,
        userId: user.id,
        jobTitle: person.jobTitle,
        access: person.access,
        baseRateCents: cents(person.baseRate),
        vacationBaseDays: person.vacationDays,
        status: person.status,
      },
    });
    memberIds.set(person.key, member.id);
    if (hashes) {
      await createCredential(
        db,
        user.id,
        person.status === "INVITED" ? hashes.temporary : hashes.regular,
      );
    }
    if (person.weeklyHours) {
      await db.scheduleChange.create({
        data: {
          companyId,
          memberId: member.id,
          weeklyHoursTenths: tenths(person.weeklyHours),
          effectiveFrom: day("2026-11-23"),
        },
      });
    }
    await db.vacationBalance.create({
      data: {
        companyId,
        memberId: member.id,
        year: 2026,
        baseDays: person.vacationDays,
        carriedOverDays: person.carriedOver ?? 0,
      },
    });
  }
  const member = (key: PersonKey) => memberIds.get(key)!;

  // ─── Projects, PMs, phases and teams ───
  const projectPms = new Map<ProjectKey, PersonKey[]>();
  const projectIds = new Map<ProjectKey, string>();
  for (const project of PROJECTS) {
    const created = await db.project.create({
      data: {
        companyId,
        code: project.code,
        name: project.name,
        client: project.client,
        targetMarginBp: project.marginPct * 100,
        startDate: day(
          isoWeekStart(
            2026,
            Math.min(...PHASES.filter((p) => p.project === project.key).map((p) => p.weeks[0])),
          ),
        ),
      },
    });
    projectIds.set(project.key, created.id);
    projectPms.set(project.key, project.pms);
    await db.projectManager.createMany({
      data: project.pms.map((pm) => ({ companyId, projectId: created.id, memberId: member(pm) })),
    });
  }

  const phaseIds = new Map<PhaseKey, string>();
  const phaseRate = new Map<string, number>();
  for (const phase of PHASES) {
    const created = await db.phase.create({
      data: {
        companyId,
        projectId: projectIds.get(phase.project)!,
        name: phase.name,
        budgetCents: cents(phase.value),
        status: phase.status,
        createdAt: at(isoWeekStart(2026, phase.weeks[0]), "09:00"),
        closedAt:
          phase.status === "CLOSED"
            ? at(addDays(isoWeekStart(2026, phase.weeks[1]), 7), "10:00")
            : null,
      },
    });
    phaseIds.set(phase.key, created.id);
    const team = Object.entries(phase.team) as [PersonKey, number][];
    await db.phaseMember.createMany({
      data: team.map(([who, rate]) => ({
        companyId,
        phaseId: created.id,
        memberId: member(who),
        rateCents: cents(rate),
      })),
    });
    for (const [who, rate] of team) phaseRate.set(`${phase.key}:${who}`, cents(rate));
  }
  const phaseProject = new Map(PHASES.map((p) => [p.key, p.project]));

  // Who approves: the project's PM; the PM's own hours in that project, internal activities and the
  // admin's hours go to the admin (Carlos).
  const approverOf = (who: PersonKey, phase: PhaseKey | null): PersonKey => {
    if (!phase || who === "carlos") return "carlos";
    const pms = projectPms.get(phaseProject.get(phase)!)!;
    return pms.includes(who) ? "carlos" : pms[0]!;
  };
  const baseRate = new Map(PEOPLE.map((p) => [p.key, cents(p.baseRate)]));

  // ─── Weeks, lines and hours ───
  const weekRows: Prisma.TimesheetWeekCreateManyInput[] = [];
  const lineRows: Prisma.TimesheetLineCreateManyInput[] = [];
  const entryRows: Prisma.TimeEntryCreateManyInput[] = [];

  for (const week of generateWeeks()) {
    const weekId = randomUUID();
    const approved = week.status === "APPROVED";
    weekRows.push({
      id: weekId,
      companyId,
      memberId: member(week.who),
      weekStart: day(week.monday),
      submittedAt: new Date(week.submittedAt),
    });
    week.lines.forEach((line, position) => {
      const lineId = randomUUID();
      const phase = "phase" in line.target ? line.target.phase : null;
      lineRows.push({
        id: lineId,
        companyId,
        weekId,
        position,
        phaseId: phase ? phaseIds.get(phase)! : null,
        internalActivityId: phase ? null : activityIds.get("nonBillable")!,
      });
      for (const [date, hours] of Object.entries(line.days)) {
        entryRows.push({
          companyId,
          lineId,
          memberId: member(week.who),
          phaseId: phase ? phaseIds.get(phase)! : null,
          date: day(date),
          hoursTenths: tenths(hours),
          status: week.status,
          submittedAt: new Date(week.submittedAt),
          ...(approved && {
            decidedById: member(approverOf(week.who, phase)),
            decidedAt: at(addDays(week.monday, 7), "10:00"),
            approvedRateCents: phase
              ? phaseRate.get(`${phase}:${week.who}`)!
              : baseRate.get(week.who)!,
          }),
        });
      }
    });
  }
  await db.timesheetWeek.createMany({ data: weekRows });
  await db.timesheetLine.createMany({ data: lineRows });
  await db.timeEntry.createMany({ data: entryRows });

  // ─── Vacation ───
  const blocked = new Set(calendarDays(2026, COMPANY.calendar).map((d) => d.date));
  for (const vacation of VACATIONS) {
    const approved = vacation.status === "APPROVED";
    const request = await db.absenceRequest.create({
      data: {
        companyId,
        memberId: member(vacation.who),
        absenceTypeId: absenceTypeIds.get("vacation")!,
        startDate: day(vacation.from),
        endDate: day(vacation.to),
        status: vacation.status,
        submittedAt: approved
          ? at(addDays(vacation.from, -30), "10:00")
          : at("2026-12-02", "11:00"),
        ...(approved && {
          decidedById: member("carlos"),
          decidedAt: at(addDays(vacation.from, -28), "10:00"),
        }),
      },
    });
    await db.absence.createMany({
      data: eachDay(vacation.from, vacation.to)
        .filter((d) => isWorkday(d, blocked))
        .map((d) => ({
          companyId,
          memberId: member(vacation.who),
          absenceTypeId: absenceTypeIds.get("vacation")!,
          requestId: request.id,
          date: day(d),
          hoursTenths: 80,
          status: vacation.status,
        })),
    });
  }

  // João's day off on 24 Dec: an absence line in a future week, requested on its own.
  const joaoWeek52 = await db.timesheetWeek.create({
    data: { companyId, memberId: member("joao"), weekStart: day(isoWeekStart(2026, 52)) },
  });
  const dayOffLine = await db.timesheetLine.create({
    data: {
      companyId,
      weekId: joaoWeek52.id,
      absenceTypeId: absenceTypeIds.get("dayOff")!,
      position: 0,
    },
  });
  const dayOff = await db.absenceRequest.create({
    data: {
      companyId,
      memberId: member("joao"),
      absenceTypeId: absenceTypeIds.get("dayOff")!,
      lineId: dayOffLine.id,
      startDate: day("2026-12-24"),
      endDate: day("2026-12-24"),
      submittedAt: at("2026-12-03", "10:30"),
    },
  });
  await db.absence.create({
    data: {
      companyId,
      memberId: member("joao"),
      absenceTypeId: absenceTypeIds.get("dayOff")!,
      requestId: dayOff.id,
      lineId: dayOffLine.id,
      date: day("2026-12-24"),
      hoursTenths: 80,
      status: "SUBMITTED",
    },
  });

  // ─── Unlocks ───
  const unlockJoao = await db.unlockRequest.create({
    data: {
      companyId,
      memberId: member("joao"),
      phaseId: phaseIds.get("freixo.execution")!,
      startDate: day("2026-11-25"),
      endDate: day("2026-11-26"),
      reason: "Registei as horas na fase errada. Eram da Assistência em obra.",
      submittedAt: at("2026-12-03", "08:00"),
    },
  });
  const unlockAna = await db.unlockRequest.create({
    data: {
      companyId,
      memberId: member("ana"),
      phaseId: phaseIds.get("freixo.execution")!,
      startDate: day("2026-11-18"),
      endDate: day("2026-11-19"),
      reason: "Faltou registar as horas da reunião de coordenação.",
      status: "APPROVED",
      submittedAt: at("2026-11-19", "16:00"),
      decidedById: member("pedro"),
      decidedAt: at("2026-11-20", "09:30"),
      // Week 47 was submitted again on that day: the days closed.
      closedAt: at("2026-11-20", "17:00"),
    },
  });

  // ─── Notifications ───
  const weekIdOf = async (who: PersonKey, week: number) =>
    (
      await db.timesheetWeek.findUniqueOrThrow({
        where: {
          memberId_weekStart: { memberId: member(who), weekStart: day(isoWeekStart(2026, week)) },
        },
      })
    ).id;
  const vacationRequest = await db.absenceRequest.findFirstOrThrow({
    where: { companyId, memberId: member("ana"), status: "SUBMITTED" },
  });
  const ana4Dec = await db.absenceRequest.findFirstOrThrow({
    where: { companyId, memberId: member("ana"), startDate: day("2026-12-04") },
  });
  const notify = (
    recipient: PersonKey,
    type:
      | "HOURS_SUBMITTED"
      | "HOURS_APPROVED"
      | "HOURS_REJECTED"
      | "UNLOCK_REQUESTED"
      | "UNLOCK_DECIDED"
      | "ABSENCE_REQUESTED"
      | "ABSENCE_DECIDED",
    entityType: string,
    entityId: string,
    { by, ...data }: { by: PersonKey } & Record<string, unknown>,
    createdAt: Date,
    read: boolean,
  ) => ({
    companyId,
    recipientId: member(recipient),
    type,
    entityType,
    entityId,
    // Whoever did the action is stored by id: the name is read when shown (and follows
    // anonymisation).
    data: { by: member(by), ...data },
    createdAt,
    readAt: read ? createdAt : null,
  });

  const [ana47, marta48, ana49, joao49, pedro49] = await Promise.all([
    weekIdOf("ana", 47),
    weekIdOf("marta", 48),
    weekIdOf("ana", 49),
    weekIdOf("joao", 49),
    weekIdOf("pedro", 49),
  ]);

  await db.notification.createMany({
    data: [
      // For Ana (Main.dc.html): 1 unread.
      notify(
        "ana",
        "HOURS_REJECTED",
        "TimesheetWeek",
        ana47,
        {
          by: "pedro",
          week: 47,
          lines: 1,
          note: "As horas de dia 18 no Edifício Boavista 1280 pertencem à fase Licenciamento, não a Estudo prévio.",
        },
        at("2026-11-25", "11:00"),
        false,
      ),
      notify(
        "ana",
        "ABSENCE_DECIDED",
        "AbsenceRequest",
        ana4Dec.id,
        { by: "carlos", decision: "APPROVED", from: "2026-12-04", to: "2026-12-04" },
        at("2026-12-02", "16:00"),
        true,
      ),
      notify(
        "ana",
        "HOURS_APPROVED",
        "TimesheetWeek",
        ana47,
        { by: "pedro", week: 47 },
        at("2026-11-26", "10:00"),
        true,
      ),
      notify(
        "ana",
        "UNLOCK_DECIDED",
        "UnlockRequest",
        unlockAna.id,
        { by: "pedro", decision: "APPROVED", from: "2026-11-18", to: "2026-11-19" },
        at("2026-11-20", "09:30"),
        true,
      ),
      // Pending requests for whoever approves (they stay until resolved).
      notify(
        "pedro",
        "HOURS_SUBMITTED",
        "TimesheetWeek",
        marta48,
        { by: "marta", week: 48 },
        at("2026-11-27", "17:00"),
        true,
      ),
      notify(
        "pedro",
        "HOURS_SUBMITTED",
        "TimesheetWeek",
        ana49,
        { by: "ana", week: 49 },
        at("2026-12-02", "18:00"),
        false,
      ),
      notify(
        "pedro",
        "HOURS_SUBMITTED",
        "TimesheetWeek",
        joao49,
        { by: "joao", week: 49 },
        at("2026-12-03", "09:00"),
        false,
      ),
      notify(
        "pedro",
        "UNLOCK_REQUESTED",
        "UnlockRequest",
        unlockJoao.id,
        { by: "joao", from: "2026-11-25", to: "2026-11-26" },
        at("2026-12-03", "08:00"),
        false,
      ),
      notify(
        "sofia",
        "HOURS_SUBMITTED",
        "TimesheetWeek",
        ana49,
        { by: "ana", week: 49 },
        at("2026-12-02", "18:00"),
        false,
      ),
      notify(
        "carlos",
        "HOURS_SUBMITTED",
        "TimesheetWeek",
        pedro49,
        { by: "pedro", week: 49 },
        at("2026-12-02", "18:30"),
        false,
      ),
      notify(
        "carlos",
        "HOURS_SUBMITTED",
        "TimesheetWeek",
        marta48,
        { by: "marta", week: 48 },
        at("2026-11-27", "17:00"),
        true,
      ),
      notify(
        "carlos",
        "ABSENCE_REQUESTED",
        "AbsenceRequest",
        vacationRequest.id,
        { by: "ana", from: "2026-12-28", to: "2026-12-31" },
        at("2026-12-02", "11:00"),
        false,
      ),
      notify(
        "carlos",
        "ABSENCE_REQUESTED",
        "AbsenceRequest",
        dayOff.id,
        { by: "joao", from: "2026-12-24", to: "2026-12-24" },
        at("2026-12-03", "10:30"),
        false,
      ),
    ],
  });

  // Carlos's last sign-in (Developer.dc.html: "Hoje, 10:42").
  await db.member.update({
    where: { id: memberIds.get("carlos")! },
    data: { lastSeenAt: at(REFERENCE_DATE, "10:42") },
  });

  // PostgreSQL statistics updated after the load: without them, the first queries with chained
  // filters could take over a minute.
  if (options.analyze !== false) await db.$executeRawUnsafe("ANALYZE");
  return { companyId, memberIds, phaseIds, projectIds };
}

/** The other companies in the developer panel (development only). */
export async function seedOtherCompanies(db: PrismaClient, passwords?: SeedPasswords) {
  const hashes = await passwordHashes(passwords);
  for (const other of OTHER_COMPANIES) {
    const company = await db.company.create({
      data: {
        name: other.name,
        status: other.status,
        createdAt: at(other.createdAt, "09:00"),
        ...("suspendedAt" in other && { suspendedAt: new Date(`${other.suspendedAt}:00Z`) }),
        settings: { create: {} },
      },
    });
    await db.scheduleChange.create({
      data: { companyId: company.id, weeklyHoursTenths: 400, effectiveFrom: day(other.createdAt) },
    });
    const domain = other.email.split("@")[1]!;
    const people = [
      { name: other.admin, email: other.email, access: "ADMIN" as const },
      ...Array.from({ length: Math.max(0, other.activeUsers - 1) }, (_, i) => ({
        name: `Colaborador ${i + 1}`,
        email: `colaborador${i + 1}@${domain}`,
        access: "USER" as const,
      })),
    ];
    for (const person of people) {
      const user = await db.user.create({
        data: {
          id: randomUUID(),
          name: person.name,
          email: person.email,
          emailVerified: other.status !== "SETUP",
          mustChangePassword: other.status === "SETUP",
          // The seed does not open the tutorial by itself (they see it through "Ver tutorial").
          tutorialSeenAt: SEEDED_AT,
        },
      });
      if (hashes) {
        await createCredential(
          db,
          user.id,
          other.status === "SETUP" ? hashes.temporary : hashes.regular,
        );
      }
      await db.member.create({
        data: {
          companyId: company.id,
          userId: user.id,
          jobTitle: person.access === "ADMIN" ? "Administrador" : "Colaborador",
          access: person.access,
          baseRateCents: 3000,
          vacationBaseDays: 22,
          status: other.status === "SETUP" ? "INVITED" : "ACTIVE",
          // The company's last activity in the developer panel (Developer.dc.html).
          ...(person.access === "ADMIN" &&
            "lastSeenAt" in other && { lastSeenAt: new Date(`${other.lastSeenAt}:00Z`) }),
        },
      });
    }
  }
}

/** Developer account (no company), for the platform panel. */
export async function seedDeveloper(db: PrismaClient, email: string, password: string) {
  const user = await db.user.create({
    data: {
      id: randomUUID(),
      name: "Developer",
      email,
      emailVerified: true,
      isDeveloper: true,
      mustChangePassword: false,
      // The seed does not open the tutorial by itself (they see it through "Ver tutorial").
      tutorialSeenAt: SEEDED_AT,
    },
  });
  await createCredential(db, user.id, await hashPassword(password));
  return user;
}

/**
 * Adds what is missing to an already seeded database, without deleting or changing anything: a
 * password for people who do not have an email and password account yet, and the developer account.
 */
export async function ensureDevAccounts(
  db: PrismaClient,
  passwords: SeedPasswords,
  developerEmail: string,
) {
  const hashes = (await passwordHashes(passwords))!;
  const users = await db.user.findMany({
    where: { accounts: { none: { providerId: "credential" } } },
  });
  for (const user of users) {
    await createCredential(
      db,
      user.id,
      user.mustChangePassword ? hashes.temporary : hashes.regular,
    );
  }
  const developer = await db.user.findUnique({ where: { email: developerEmail } });
  if (!developer) await seedDeveloper(db, developerEmail, passwords.regular);
  return { credentials: users.length, developerCreated: !developer };
}
