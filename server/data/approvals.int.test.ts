import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { seedExampleCompany, seedOtherCompanies } from "@/prisma/seed/write";
import { resetTestDb, testDb } from "@/tests/integration/db";
import {
  countApprovals,
  loadAbsenceApprovals,
  loadHourApprovals,
  loadUnlockApprovals,
  type Approver,
} from "./approvals";
import { scopeToCompany, type ScopedDb } from "./scoped";

// Approvals with the seed, in the views of Aprovacoes.dc.html: Pedro (PM) and Carlos (admin).

let db: ScopedDb;
let otherDb: ScopedDb;
let member: Map<string, string>;
const who = (key: string, role: Approver["role"]): Approver => ({
  memberId: member.get(key)!,
  role,
});
const pedro = () => who("pedro", "PM");
const carlos = () => who("carlos", "ADMIN");

beforeAll(async () => {
  await resetTestDb();
  const seeded = await seedExampleCompany(testDb);
  await seedOtherCompanies(testDb);
  db = scopeToCompany(testDb, seeded.companyId);
  member = seeded.memberIds as Map<string, string>;
  const other = await testDb.company.findFirstOrThrow({
    where: { id: { not: seeded.companyId } },
  });
  otherDb = scopeToCompany(testDb, other.id);
}, 120_000);

afterAll(async () => {
  await testDb.$disconnect();
});

const summary = (weeks: Awaited<ReturnType<typeof loadHourApprovals>>) =>
  weeks.map((w) => [w.name, w.monday, w.lines.map((l) => l.title)]);

describe("hours", () => {
  it("PM: only the lines of their projects, from the oldest week to the most recent", async () => {
    const weeks = await loadHourApprovals(db, pedro());
    expect(summary(weeks)).toEqual([
      ["Marta Silva", "2026-11-23", ["Ponte pedonal do Freixo", "Edifício Boavista 1280"]],
      ["Ana Ribeiro", "2026-11-30", ["Ponte pedonal do Freixo", "Edifício Boavista 1280"]],
      ["João Teixeira", "2026-11-30", ["Ponte pedonal do Freixo"]],
    ]);
    // As in the prototype: days from Monday to Friday, with no entry on public holidays and
    // vacation days.
    const ana = weeks[1];
    expect(ana.days).toEqual([
      "2026-11-30",
      "2026-12-01",
      "2026-12-02",
      "2026-12-03",
      "2026-12-04",
    ]);
    expect(ana.lines[0].cells.map((c) => c.tenths)).toEqual([40, null, 60, 30, null]);
    expect(ana.lines[0]).toMatchObject({
      sub: "Projeto de execução",
      totalTenths: 130,
      status: "SUBMITTED",
    });
    expect(ana.pmHours).toBe(false);
  });

  it("another PM sees only their own lines in those weeks", async () => {
    const weeks = await loadHourApprovals(db, who("sofia", "PM"));
    expect(summary(weeks)).toEqual([
      ["Ana Ribeiro", "2026-11-30", ["Contenção periférica, Rua do Breiner"]],
    ]);
  });

  it("admin: every line and the PMs' hours on their own projects", async () => {
    const weeks = await loadHourApprovals(db, carlos());
    expect(summary(weeks)).toEqual([
      ["Marta Silva", "2026-11-23", ["Ponte pedonal do Freixo", "Edifício Boavista 1280"]],
      [
        "Ana Ribeiro",
        "2026-11-30",
        [
          "Ponte pedonal do Freixo",
          "Edifício Boavista 1280",
          "Contenção periférica, Rua do Breiner",
        ],
      ],
      ["Pedro Matos", "2026-11-30", ["Ponte pedonal do Freixo", "Muro de suporte, Variante Norte"]],
      ["João Teixeira", "2026-11-30", ["Ponte pedonal do Freixo"]],
    ]);
    expect(weeks[2].pmHours).toBe(true);
  });

  it("a user approves nothing; nobody sees their own hours", async () => {
    expect(await loadHourApprovals(db, who("ana", "USER"))).toEqual([]);
    const pedroWeeks = await loadHourApprovals(db, pedro());
    expect(pedroWeeks.map((w) => w.name)).not.toContain("Pedro Matos");
  });
});

describe("unlocks", () => {
  it("João's request (Freixo, 25 and 26 Nov) goes to Pedro and to the admin", async () => {
    const expected = {
      name: "João Teixeira",
      from: "2026-11-25",
      to: "2026-11-26",
      monday: "2026-11-23",
      projectName: "Ponte pedonal do Freixo",
      reason: "Registei as horas na fase errada. Eram da Assistência em obra.",
    };
    expect(await loadUnlockApprovals(db, pedro())).toMatchObject([expected]);
    expect(await loadUnlockApprovals(db, carlos())).toMatchObject([expected]);
    expect(await loadUnlockApprovals(db, who("sofia", "PM"))).toEqual([]);
  });
});

describe("vacation and absences", () => {
  it("admin only: Ana's vacation with balance and overlaps, and João's day off in lieu", async () => {
    expect(await loadAbsenceApprovals(db, pedro())).toEqual([]);
    expect(await loadAbsenceApprovals(db, carlos())).toMatchObject([
      {
        name: "Ana Ribeiro",
        vacation: true,
        from: "2026-12-28",
        to: "2026-12-31",
        days: 4,
        balanceAfter: 6,
        overlap: ["Marta Silva", "Rui Costa"],
      },
      { name: "João Teixeira", vacation: false, typeName: "Dia cedido", days: 1, overlap: [] },
    ]);
  });
});

describe("counters and isolation", () => {
  it("per tab and in total", async () => {
    expect(await countApprovals(db, pedro())).toEqual({
      hours: 3,
      unlocks: 1,
      absences: 0,
      total: 4,
    });
    expect(await countApprovals(db, carlos())).toEqual({
      hours: 4,
      unlocks: 1,
      absences: 2,
      total: 7,
    });
  });

  it("another company sees nothing", async () => {
    expect(await loadHourApprovals(otherDb, carlos())).toEqual([]);
    expect(await loadUnlockApprovals(otherDb, carlos())).toEqual([]);
    expect(await loadAbsenceApprovals(otherDb, carlos())).toEqual([]);
  });
});

describe("two PMs on the same project (audit point 15)", () => {
  // Sofia also becomes a PM of Freixo, and Pedro requests an unlock in Freixo. Everything is undone
  // at the end, so the other tests in the file do not see it.
  let companyId: string;
  let projectId: string;
  let unlockId: string;

  beforeAll(async () => {
    const pedroRow = await testDb.member.findUniqueOrThrow({ where: { id: member.get("pedro")! } });
    companyId = pedroRow.companyId;
    const freixo = await testDb.project.findFirstOrThrow({
      where: { companyId, name: "Ponte pedonal do Freixo" },
      include: { phases: { take: 1 } },
    });
    projectId = freixo.id;
    await testDb.projectManager.create({
      data: { companyId, projectId, memberId: member.get("sofia")! },
    });
    const unlock = await testDb.unlockRequest.create({
      data: {
        companyId,
        memberId: member.get("pedro")!,
        phaseId: freixo.phases[0].id,
        startDate: new Date("2026-11-30"),
        endDate: new Date("2026-11-30"),
        reason: "Ensaio: dois PM no mesmo projeto.",
      },
    });
    unlockId = unlock.id;
  });

  afterAll(async () => {
    await testDb.unlockRequest.delete({ where: { id: unlockId } });
    await testDb.projectManager.delete({
      where: { projectId_memberId: { projectId, memberId: member.get("sofia")! } },
    });
  });

  it("a PM's week on the project appears to the admin, not to the other PM", async () => {
    const sofia = summary(await loadHourApprovals(db, who("sofia", "PM")));
    // Sofia now decides the team's hours in Freixo...
    expect(sofia).toContainEqual(["João Teixeira", "2026-11-30", ["Ponte pedonal do Freixo"]]);
    // ...but not Pedro's, who is also a PM of Freixo.
    expect(sofia.map(([name]) => name)).not.toContain("Pedro Matos");
    const admin = summary(await loadHourApprovals(db, carlos()));
    expect(admin).toContainEqual([
      "Pedro Matos",
      "2026-11-30",
      ["Ponte pedonal do Freixo", "Muro de suporte, Variante Norte"],
    ]);
  });

  it("a PM's unlock on the project goes to the admin, not to the other PM", async () => {
    const names = async (approver: Approver) =>
      (await loadUnlockApprovals(db, approver)).map((u) => u.name);
    expect(await names(who("sofia", "PM"))).toEqual(["João Teixeira"]);
    expect(await names(carlos())).toContain("Pedro Matos");
    expect(await names(pedro())).not.toContain("Pedro Matos");
  });
});
