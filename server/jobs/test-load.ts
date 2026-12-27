import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { dailyHoursTenths, weeklyHoursOn, type Schedule } from "@/lib/calc";
import {
  addDays,
  calendarDays,
  eachDay,
  isoDate,
  isWorkday,
  mondayOf,
  weekDays,
  yearOf,
  type IsoDate,
} from "@/lib/dates";

// Performance test load (pnpm jobs:load-test-year): a year of approved hours in a trial company,
// written straight to the database. Adds 19 people without access (no password, .invalid emails)
// and 24 "CT-…" projects; people who already exist get the weeks they do not have yet. All
// deterministic (same company and day → same data). To undo: close the company (deletion removes
// everything).

const CODE_PREFIX = "CT-";
const WEEKS = 52;
/** One overtime line every ~16 working days; sick leave in ~3% of the weeks. */
const OVERTIME_ODDS = 0.06;
const SICK_ODDS = 0.03;
const TRAINING_ODDS = 0.1;

const NEW_PEOPLE: { name: string; jobTitle: string; pm?: boolean; rate: number }[] = [
  { name: "Helena Ribeiro", jobTitle: "Arquiteta coordenadora", pm: true, rate: 29 },
  { name: "Miguel Fernandes", jobTitle: "Arquiteto coordenador", pm: true, rate: 28 },
  { name: "Patrícia Cardoso", jobTitle: "Engenheira coordenadora", pm: true, rate: 27 },
  { name: "Ana Ferreira", jobTitle: "Arquiteta", rate: 22 },
  { name: "Bernardo Sousa", jobTitle: "Arquiteto", rate: 21 },
  { name: "Carla Mendes", jobTitle: "Arquiteta", rate: 20 },
  { name: "Diogo Martins", jobTitle: "Engenheiro civil", rate: 23 },
  { name: "Eva Carvalho", jobTitle: "Desenhadora", rate: 16 },
  { name: "Filipe Gomes", jobTitle: "Arquiteto", rate: 19 },
  { name: "Hugo Pereira", jobTitle: "Desenhador", rate: 15.5 },
  { name: "Joana Teixeira", jobTitle: "Arquiteta", rate: 20 },
  { name: "Leonor Moreira", jobTitle: "Arquiteta estagiária", rate: 14 },
  { name: "Luís Correia", jobTitle: "Engenheiro civil", rate: 24 },
  { name: "Mariana Pinto", jobTitle: "Arquiteta", rate: 21 },
  { name: "Nuno Azevedo", jobTitle: "Desenhador", rate: 16.5 },
  { name: "Ricardo Barbosa", jobTitle: "Arquiteto", rate: 22 },
  { name: "Rita Antunes", jobTitle: "Arquiteta estagiária", rate: 14 },
  { name: "Sara Monteiro", jobTitle: "Engenheira civil", rate: 23 },
  { name: "Vasco Rodrigues", jobTitle: "Arquiteto", rate: 20 },
];

const PROJECTS: [name: string, client: string][] = [
  ["Moradia Aldoar", "Cliente D"],
  ["Habitação coletiva Antas", "Cliente E"],
  ["Loja Santa Catarina", "Cliente F"],
  ["Escola básica Paranhos", "Município do Porto"],
  ["Armazém Leixões", "Cliente G"],
  ["Hotel Cais da Ribeira", "Cliente H"],
  ["Moradia Foz Velha", "Cliente I"],
  ["Clínica Boavista", "Cliente J"],
  ["Reabilitação Miragaia", "Cliente K"],
  ["Escritórios Matosinhos Sul", "Cliente L"],
  ["Pavilhão desportivo Gaia", "Município de Gaia"],
  ["Restaurante Cedofeita", "Cliente M"],
  ["Habitação Campanhã", "Cliente N"],
  ["Biblioteca Ramalde", "Município do Porto"],
  ["Moradia Gondomar", "Cliente O"],
  ["Residência estudantes Asprela", "Cliente P"],
  ["Loja Baixa", "Cliente Q"],
  ["Centro de dia Valongo", "Cliente R"],
  ["Edifício Bonfim", "Cliente S"],
  ["Ampliação fábrica Maia", "Cliente T"],
  ["Moradia Leça", "Cliente U"],
  ["Hostel Flores", "Cliente V"],
  ["Creche Lordelo", "Cliente W"],
  ["Habitação Senhora da Hora", "Cliente X"],
];

const PHASE_NAMES = [
  ["Estudo prévio", "Licenciamento", "Projeto de execução"],
  ["Levantamento", "Projeto de execução", "Assistência em obra"],
  ["Estudo prévio", "Projeto de execução"],
];

const day = (date: IsoDate) => new Date(`${date}T00:00:00Z`);
const at = (date: IsoDate, time: string) => new Date(`${date}T${time}:00Z`);
const isoOf = (date: Date) => date.toISOString().slice(0, 10);

/** Seeded pseudo-random generator (mulberry32): the same data on every run. */
function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const emailOf = (name: string) =>
  `${name.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/ /g, ".")}@ensaio.invalid`;

export type TestLoadSummary = {
  company: string;
  from: IsoDate;
  to: IsoDate;
  people: number;
  projects: number;
  phases: number;
  weeks: number;
  entries: number;
  absences: number;
  pendingWeeks: number;
};

type Person = {
  id: string;
  isNew: boolean;
  access: "USER" | "PM" | "ADMIN";
  rateCents: number;
  vacationDays: number;
  schedules: Schedule[];
};

/**
 * Prepares (and with `write`, writes in a transaction) a year of data in the company with this
 * name. `today` decides the window: the 52 full weeks before the current one are approved; the new
 * people's current week is submitted, pending approval.
 */
export async function loadTestYear(
  db: PrismaClient,
  companyName: string,
  today: IsoDate,
  { write }: { write: boolean },
): Promise<TestLoadSummary> {
  const companies = await db.company.findMany({
    where: { name: companyName, isDemo: false },
    include: { settings: true },
  });
  if (companies.length !== 1) {
    throw new Error(`Expected 1 company "${companyName}", found ${companies.length}.`);
  }
  const company = companies[0]!;
  const companyId = company.id;
  const where = { companyId };
  if (await db.project.findFirst({ where: { companyId, code: { startsWith: CODE_PREFIX } } })) {
    throw new Error(
      `The load was already done in this company (there are ${CODE_PREFIX}… projects).`,
    );
  }

  const [members, schedules, absenceTypes, activities, calendar, existingWeeks, existingAbsences] =
    await Promise.all([
      db.member.findMany({ where: { companyId, status: { in: ["ACTIVE", "INACTIVE"] } } }),
      db.scheduleChange.findMany({ where }),
      db.absenceType.findMany({ where: { companyId, archivedAt: null } }),
      db.internalActivity.findMany({ where: { companyId, archivedAt: null } }),
      db.calendarDay.findMany({ where: { companyId, archivedAt: null } }),
      db.timesheetWeek.findMany({ where, select: { memberId: true, weekStart: true } }),
      db.absence.findMany({ where, select: { memberId: true, date: true } }),
    ]);
  const admin = members.find((m) => m.access === "ADMIN" && m.status === "ACTIVE");
  const vacationType = absenceTypes.find((t) => t.systemKey === "VACATION");
  const sickType = absenceTypes.find((t) => /^doen/i.test(t.name));
  if (!admin || !vacationType || activities.length === 0) {
    throw new Error(
      "The company needs an active admin, the Férias (vacation) type and an internal activity.",
    );
  }
  const managementActivity =
    activities.find((a) => /gest/i.test(a.name)) ?? activities[activities.length - 1]!;
  const trainingActivity = activities.find((a) => /forma/i.test(a.name)) ?? managementActivity;

  // ─── Window ───
  const pendingMonday = mondayOf(today);
  const firstMonday = addDays(pendingMonday, -7 * WEEKS);
  const mondayAt = (w: number) => addDays(firstMonday, 7 * w);
  const mondays = Array.from({ length: WEEKS + 1 }, (_, i) => mondayAt(i));
  const years = [...new Set([yearOf(firstMonday), yearOf(pendingMonday)])];
  const companyCalendar = {
    municipal: calendar
      .filter((c) => c.type === "MUNICIPAL" && c.month && c.day)
      .map((c) => ({ month: c.month!, day: c.day!, name: c.name })),
    companyDays: calendar
      .filter((c) => c.type === "COMPANY" && c.date)
      .map((c) => ({ date: isoOf(c.date!), name: c.name })),
  };
  const blocked = new Set(
    years.flatMap((y) => calendarDays(y, companyCalendar)).map((d) => d.date),
  );

  // The company working time has to cover the start of the window (the company may be more recent).
  const companySchedules: Schedule[] = schedules
    .filter((s) => s.memberId === null)
    .map((s) => ({ weeklyHoursTenths: s.weeklyHoursTenths, effectiveFrom: isoOf(s.effectiveFrom) }))
    .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
  const earliest = companySchedules[0];
  if (!earliest) throw new Error("The company has no working time.");
  const scheduleRow: Prisma.ScheduleChangeCreateManyInput[] = [];
  if (earliest.effectiveFrom > firstMonday) {
    scheduleRow.push({
      companyId,
      weeklyHoursTenths: earliest.weeklyHoursTenths,
      effectiveFrom: day(firstMonday),
    });
    companySchedules.unshift({ ...earliest, effectiveFrom: firstMonday });
  }

  // ─── People ───
  const rnd = random(0x7e57);
  const people: Person[] = members.map((m) => ({
    id: m.id,
    isNew: false,
    access: m.access,
    rateCents: m.baseRateCents,
    vacationDays: m.vacationBaseDays,
    schedules: schedules
      .filter((s) => s.memberId === m.id)
      .map((s) => ({
        weeklyHoursTenths: s.weeklyHoursTenths,
        effectiveFrom: isoOf(s.effectiveFrom),
      })),
  }));
  const userRows: Prisma.UserCreateManyInput[] = [];
  const memberRows: Prisma.MemberCreateManyInput[] = [];
  const createdAt = at(firstMonday, "09:00");
  for (const p of NEW_PEOPLE) {
    const userId = randomUUID();
    const id = randomUUID();
    const rateCents = Math.round(p.rate * 100);
    // No credential: nobody signs in with these accounts; .invalid never receives emails.
    userRows.push({
      id: userId,
      name: p.name,
      email: emailOf(p.name),
      emailVerified: true,
      mustChangePassword: false,
      tutorialSeenAt: createdAt,
      createdAt,
    });
    memberRows.push({
      id,
      companyId,
      userId,
      jobTitle: p.jobTitle,
      access: p.pm ? "PM" : "USER",
      baseRateCents: rateCents,
      vacationBaseDays: 22,
      notificationEmails: false,
      status: "ACTIVE",
      createdAt,
    });
    people.push({
      id,
      isNew: true,
      access: p.pm ? "PM" : "USER",
      rateCents,
      vacationDays: 22,
      schedules: [],
    });
  }
  const balanceKeys = new Set(
    (await db.vacationBalance.findMany({ where, select: { memberId: true, year: true } })).map(
      (b) => `${b.memberId}:${b.year}`,
    ),
  );
  const balanceRows: Prisma.VacationBalanceCreateManyInput[] = people.flatMap((p) =>
    years
      .filter((year) => !balanceKeys.has(`${p.id}:${year}`))
      .map((year) => ({ companyId, memberId: p.id, year, baseDays: p.vacationDays })),
  );

  // ─── Projects, phases and teams ───
  const pms = people.filter((p) => p.access === "PM");
  const workers = people.filter((p) => p.access !== "ADMIN");
  const load = new Map(people.map((p) => [p.id, new Array<number>(WEEKS + 1).fill(0)]));
  type PlannedPhase = {
    id: string;
    projectId: string;
    name: string;
    from: number;
    to: number;
    closed: boolean;
  };
  const projectRows: Prisma.ProjectCreateManyInput[] = [];
  const managerRows: Prisma.ProjectManagerCreateManyInput[] = [];
  const phases: PlannedPhase[] = [];
  const team = new Map<string, Person[]>(); // projectId → team
  const pmOf = new Map<string, string>(); // projectId → PM
  const marginOf = new Map<string, number>();
  const projectStart = new Map<string, number>();

  PROJECTS.forEach(([name, client], i) => {
    const projectId = randomUUID();
    const start = Math.max(0, Math.floor((i * 46) / PROJECTS.length) - 2);
    const length = 14 + Math.floor(rnd() * 22);
    const names = PHASE_NAMES[i % PHASE_NAMES.length]!;
    const pm = pms[i % pms.length]!;
    // The team: the least busy people in those weeks (the PM is often included).
    const span = (p: Person) =>
      load
        .get(p.id)!
        .slice(start, start + length)
        .reduce((a, b) => a + b, 0) +
      rnd() * 3;
    const size = 3 + Math.floor(rnd() * 3);
    const chosen = workers
      .filter((p) => p.id !== pm.id)
      .sort((a, b) => span(a) - span(b))
      .slice(0, size);
    if (rnd() < 0.7) chosen.unshift(pm);
    if (rnd() < 0.2) chosen.push(people.find((p) => p.id === admin.id)!);
    for (const p of chosen) {
      for (let w = start; w < Math.min(start + length, WEEKS + 1); w++) load.get(p.id)![w]! += 1;
    }
    team.set(projectId, chosen);
    pmOf.set(projectId, pm.id);
    const marginBp = (15 + Math.floor(rnd() * 4) * 5) * 100;
    marginOf.set(projectId, marginBp);
    projectStart.set(projectId, start);

    let from = start;
    names.forEach((phaseName, k) => {
      const to =
        k === names.length - 1
          ? start + length - 1
          : start + Math.round(((k + 1) * length) / names.length) - 1;
      phases.push({
        id: randomUUID(),
        projectId,
        name: phaseName,
        from,
        to,
        closed: to < WEEKS - 1,
      });
      from = to + 1;
    });
    const closed = start + length - 1 < WEEKS - 1;
    projectRows.push({
      id: projectId,
      companyId,
      code: `${CODE_PREFIX}${String(i + 1).padStart(2, "0")}`,
      name,
      client,
      targetMarginBp: marginBp,
      status: closed ? "CLOSED" : "ACTIVE",
      startDate: day(mondayAt(start)),
      endDate: closed ? day(addDays(mondayAt(start + length - 1), 4)) : null,
      createdAt: at(mondayAt(start), "09:00"),
    });
    managerRows.push({
      companyId,
      projectId,
      memberId: pm.id,
      createdAt: at(mondayAt(start), "09:00"),
    });
  });
  const projectOf = new Map(phases.map((ph) => [ph.id, ph.projectId]));

  // ─── Planned vacation: Christmas, one week in spring, two in summer ───
  const taken = new Set(existingAbsences.map((a) => `${a.memberId}:${isoOf(a.date)}`));
  const hasWeek = new Set(existingWeeks.map((w) => `${w.memberId}:${isoOf(w.weekStart)}`));
  const vacation = new Map<string, Set<IsoDate>>();
  const vacationBlocks: { memberId: string; days: IsoDate[] }[] = [];
  people.forEach((p, i) => {
    const blocks: [IsoDate, IsoDate][] = [];
    for (const year of years) {
      blocks.push(
        i % 2 === 0
          ? [isoDate(year, 12, 22), isoDate(year, 12, 26)]
          : [isoDate(year, 12, 29), isoDate(year + 1, 1, 2)],
      );
      const spring = addDays(mondayOf(isoDate(year, 3, 2)), 7 * (i % 10));
      blocks.push([spring, addDays(spring, 4)]);
      const summer = addDays(mondayOf(isoDate(year, 7, 6)), 7 * (i % 7));
      blocks.push([summer, addDays(summer, 11)]);
    }
    const days = new Set<IsoDate>();
    for (const [from, to] of blocks) {
      const kept = eachDay(from, to).filter(
        (d) =>
          d >= firstMonday &&
          d < pendingMonday &&
          isWorkday(d, blocked) &&
          !taken.has(`${p.id}:${d}`) &&
          !hasWeek.has(`${p.id}:${mondayOf(d)}`),
      );
      if (kept.length === 0) continue;
      kept.forEach((d) => days.add(d));
      vacationBlocks.push({ memberId: p.id, days: kept });
    }
    vacation.set(p.id, days);
  });

  // ─── Weeks ───
  const weekRows: Prisma.TimesheetWeekCreateManyInput[] = [];
  const lineRows: Prisma.TimesheetLineCreateManyInput[] = [];
  const entryRows: Prisma.TimeEntryCreateManyInput[] = [];
  const requestRows: Prisma.AbsenceRequestCreateManyInput[] = [];
  const absenceRows: Prisma.AbsenceCreateManyInput[] = [];
  const maxDaily = company.settings?.maxDailyHoursTenths ?? 100;
  const phaseCost = new Map<string, number>();
  let pendingWeeks = 0;

  const approverOf = (who: Person, phaseId: string | null) => {
    if (!phaseId || who.access === "ADMIN") return admin.id;
    const pm = pmOf.get(projectOf.get(phaseId)!)!;
    return pm === who.id ? admin.id : pm;
  };

  for (const vacationBlock of vacationBlocks) {
    const first = vacationBlock.days[0]!;
    const last = vacationBlock.days[vacationBlock.days.length - 1]!;
    const requestId = randomUUID();
    const p = people.find((x) => x.id === vacationBlock.memberId)!;
    requestRows.push({
      id: requestId,
      companyId,
      memberId: p.id,
      absenceTypeId: vacationType.id,
      startDate: day(first),
      endDate: day(last),
      status: "APPROVED",
      submittedAt: at(addDays(first, -30), "10:00"),
      decidedById: admin.id,
      decidedAt: at(addDays(first, -28), "10:00"),
    });
    for (const d of vacationBlock.days) {
      absenceRows.push({
        companyId,
        memberId: p.id,
        absenceTypeId: vacationType.id,
        requestId,
        date: day(d),
        hoursTenths: dailyHoursTenths(weeklyHoursOn(mondayOf(d), companySchedules, p.schedules)),
        status: "APPROVED",
      });
    }
  }

  people.forEach((p, personIndex) => {
    mondays.forEach((monday, w) => {
      const pending = w === WEEKS;
      if (hasWeek.has(`${p.id}:${monday}`) || (pending && !p.isNew)) return;
      const daily = dailyHoursTenths(weeklyHoursOn(monday, companySchedules, p.schedules));
      const workdays = weekDays(monday).filter(
        (d) => isWorkday(d, blocked) && !vacation.get(p.id)!.has(d) && !taken.has(`${p.id}:${d}`),
      );
      if (workdays.length === 0) return;

      const weekId = randomUUID();
      const friday = addDays(monday, 4);
      const submittedAt = at(friday, "17:00");
      const decidedAt = at(addDays(monday, 7), "10:00");
      let position = 0;

      // Sick leave: one or two consecutive days, in a grid absence line.
      let sickDays: IsoDate[] = [];
      if (sickType && !pending && rnd() < SICK_ODDS) {
        const start = Math.floor(rnd() * workdays.length);
        sickDays = workdays.slice(start, start + 1 + Math.floor(rnd() * 2));
      }
      const working = workdays.filter((d) => !sickDays.includes(d));

      const phaseIds = phases
        .filter((ph) => ph.from <= w && w <= ph.to && team.get(ph.projectId)!.includes(p))
        .map((ph) => ph.id);
      const rotate = (w + personIndex) % Math.max(1, phaseIds.length);
      const weekPhases = [...phaseIds.slice(rotate), ...phaseIds.slice(0, rotate)].slice(0, 3);
      const trainingDay = rnd() < TRAINING_ODDS && working.length > 1 ? working[0] : null;

      const lineIds = new Map<string, string>();
      const lineFor = (key: string, target: Partial<Prisma.TimesheetLineCreateManyInput>) => {
        let id = lineIds.get(key);
        if (!id) {
          id = randomUUID();
          lineIds.set(key, id);
          lineRows.push({ id, companyId, weekId, position: position++, ...target });
        }
        return id;
      };
      const status = pending ? "SUBMITTED" : "APPROVED";
      const addEntry = (
        date: IsoDate,
        phaseId: string | null,
        lineId: string,
        hoursTenths: number,
        isOvertime: boolean,
      ) => {
        const rate = p.rateCents;
        entryRows.push({
          companyId,
          lineId,
          memberId: p.id,
          phaseId,
          date: day(date),
          hoursTenths,
          isOvertime,
          status,
          submittedAt,
          ...(!pending && {
            decidedById: approverOf(p, phaseId),
            decidedAt,
            approvedRateCents: rate,
          }),
        });
        if (phaseId && !pending) {
          phaseCost.set(phaseId, (phaseCost.get(phaseId) ?? 0) + (hoursTenths * rate) / 10);
        }
      };

      working.forEach((date, d) => {
        if (date === trainingDay || weekPhases.length === 0) {
          const activity = date === trainingDay ? trainingActivity : managementActivity;
          addEntry(
            date,
            null,
            lineFor(activity.id, { internalActivityId: activity.id }),
            daily,
            false,
          );
          return;
        }
        // Half hours shared among the lines, starting on a different line each day.
        const units = new Array<number>(weekPhases.length).fill(
          Math.floor(daily / 5 / weekPhases.length),
        );
        for (let r = 0; r < (daily / 5) % weekPhases.length; r++)
          units[(d + r) % units.length]! += 1;
        const overtime =
          rnd() < OVERTIME_ODDS
            ? Math.min(2 + Math.floor(rnd() * 2) * 2, (maxDaily - daily) / 5)
            : 0;
        units[d % units.length]! += Math.max(0, overtime);
        weekPhases.forEach((phaseId, k) => {
          if (units[k]! === 0) return;
          addEntry(date, phaseId, lineFor(phaseId, { phaseId }), units[k]! * 5, overtime > 0);
        });
      });

      if (sickDays.length > 0 && sickType) {
        const lineId = lineFor(sickType.id, { absenceTypeId: sickType.id });
        const requestId = randomUUID();
        requestRows.push({
          id: requestId,
          companyId,
          memberId: p.id,
          absenceTypeId: sickType.id,
          lineId,
          startDate: day(sickDays[0]!),
          endDate: day(sickDays[sickDays.length - 1]!),
          status: "APPROVED",
          submittedAt,
          decidedById: admin.id,
          decidedAt,
        });
        for (const date of sickDays) {
          absenceRows.push({
            companyId,
            memberId: p.id,
            absenceTypeId: sickType.id,
            requestId,
            lineId,
            date: day(date),
            hoursTenths: daily,
            status: "APPROVED",
          });
        }
      }

      weekRows.push({ id: weekId, companyId, memberId: p.id, weekStart: day(monday), submittedAt });
      if (pending) pendingWeeks++;
    });
  });

  // ─── Phase values: from the cost, to give varied usage ───
  const phaseRows: Prisma.PhaseCreateManyInput[] = phases.map((ph) => {
    const projectId = ph.projectId;
    const margin = marginOf.get(projectId)! / 10_000;
    const cost = phaseCost.get(ph.id) ?? 0;
    const consumption = ph.closed ? 0.8 + rnd() * 0.4 : 0.35 + rnd() * 0.75;
    const value = cost > 0 ? cost / ((1 - margin) * consumption) : (5_000 + rnd() * 10_000) * 100;
    return {
      id: ph.id,
      companyId,
      projectId,
      name: ph.name,
      budgetCents: Math.ceil(value / 25_000) * 25_000,
      status: ph.closed ? "CLOSED" : "ACTIVE",
      // Future phases already exist from the start of the project (as in the app).
      createdAt: at(mondayAt(projectStart.get(projectId)!), "09:00"),
      closedAt: ph.closed ? at(mondayAt(ph.to + 1), "10:00") : null,
    };
  });
  const phaseMemberRows: Prisma.PhaseMemberCreateManyInput[] = phases.flatMap((ph) =>
    team.get(ph.projectId)!.map((p) => ({
      companyId,
      phaseId: ph.id,
      memberId: p.id,
      rateCents: p.rateCents,
      addedAt: at(mondayAt(projectStart.get(ph.projectId)!), "09:00"),
    })),
  );

  const summary: TestLoadSummary = {
    company: company.name,
    from: firstMonday,
    to: addDays(pendingMonday, 6),
    people: NEW_PEOPLE.length,
    projects: projectRows.length,
    phases: phaseRows.length,
    weeks: weekRows.length,
    entries: entryRows.length,
    absences: absenceRows.length,
    pendingWeeks,
  };
  if (!write) return summary;

  const chunks = <T>(rows: T[]) =>
    Array.from({ length: Math.ceil(rows.length / 5_000) }, (_, i) =>
      rows.slice(i * 5_000, (i + 1) * 5_000),
    );
  await db.$transaction(
    async (tx) => {
      await tx.user.createMany({ data: userRows });
      await tx.member.createMany({ data: memberRows });
      await tx.vacationBalance.createMany({ data: balanceRows });
      if (scheduleRow.length > 0) await tx.scheduleChange.createMany({ data: scheduleRow });
      await tx.project.createMany({ data: projectRows });
      await tx.projectManager.createMany({ data: managerRows });
      await tx.phase.createMany({ data: phaseRows });
      await tx.phaseMember.createMany({ data: phaseMemberRows });
      for (const rows of chunks(weekRows)) await tx.timesheetWeek.createMany({ data: rows });
      for (const rows of chunks(lineRows)) await tx.timesheetLine.createMany({ data: rows });
      for (const rows of chunks(requestRows)) await tx.absenceRequest.createMany({ data: rows });
      for (const rows of chunks(absenceRows)) await tx.absence.createMany({ data: rows });
      for (const rows of chunks(entryRows)) await tx.timeEntry.createMany({ data: rows });
      await tx.auditLog.create({
        data: {
          companyId,
          entityType: "Company",
          entityId: companyId,
          action: "testDataLoaded",
          after: summary,
        },
      });
    },
    { timeout: 600_000, maxWait: 30_000 },
  );
  return summary;
}
