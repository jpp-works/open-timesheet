import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { seedExampleCompany, seedOtherCompanies } from "@/prisma/seed/write";
import { resetTestDb, testDb } from "@/tests/integration/db";

// Management › Projects and phases, with the seed and the session mocked.

const session = vi.hoisted(() => ({ ctx: null as unknown }));
vi.mock("@/server/auth/session", () => ({
  getCtx: async () => session.ctx,
  getActionCtx: async () => session.ctx,
}));
vi.mock("@/server/data/db", async () => {
  const { scopeToCompany } = await import("@/server/data/scoped");
  const { testDb } = await import("@/tests/integration/db");
  return { prisma: testDb, forCompany: (id: string) => scopeToCompany(testDb, id) };
});

const { createProjectAction, saveProjectAction, setPhaseStatusAction } = await import("./projects");
const { loadProjectDetail, loadProjectList } = await import("@/server/data/projects");
const { scopeToCompany } = await import("@/server/data/scoped");

let companyId: string;
let member: Map<string, string>;
let project: Map<string, string>;
const db = () => scopeToCompany(testDb, companyId);
const as = (who: string, role: "PM" | "ADMIN") => {
  session.ctx = { kind: "member", memberId: member.get(who), companyId, userId: "u", role };
};

/** A project's form as the screen sends it, built from the detail. */
async function draftOf(key: string) {
  const detail = (await loadProjectDetail(db(), project.get(key)!))!;
  return {
    detail,
    changes: {
      projectId: detail.id,
      targetMarginPct: String(detail.targetMarginBp / 100),
      pmIds: detail.pms.map((p) => p.memberId),
      phases: detail.phases.map((ph) => ({
        id: ph.id,
        name: ph.name,
        budget: String(ph.budgetCents / 100),
        team: ph.team.map((m) => ({ memberId: m.memberId, rate: String(m.rateCents / 100) })),
      })),
    },
  };
}

beforeAll(async () => {
  await resetTestDb();
  const seeded = await seedExampleCompany(testDb);
  await seedOtherCompanies(testDb);
  companyId = seeded.companyId;
  member = seeded.memberIds as Map<string, string>;
  project = seeded.projectIds as Map<string, string>;
}, 120_000);

beforeEach(() => as("carlos", "ADMIN"));

afterAll(async () => {
  await testDb.$disconnect();
});

describe("list and detail", () => {
  it("the admin sees the 8 projects; the PM only their own", async () => {
    expect(await loadProjectList(db())).toHaveLength(8);
    const pedro = await loadProjectList(db(), { managedBy: member.get("pedro") });
    expect(pedro.map((p) => p.code).sort()).toEqual(["2026-011", "2026-014", "2026-021"]);
    expect(pedro.find((p) => p.code === "2026-014")).toMatchObject({
      name: "Ponte pedonal do Freixo",
      pmNames: ["Pedro Matos"],
      activePhases: 2,
    });
  });

  it("Freixo: phases with value, status, team and weeks pending approval", async () => {
    const { detail } = await draftOf("freixo");
    expect(detail.phases.map((ph) => [ph.name, ph.status, ph.pendingWeeks])).toEqual([
      ["Estudo prévio", "CLOSED", 0],
      ["Projeto de execução", "ACTIVE", 4],
      ["Assistência em obra", "ACTIVE", 0],
    ]);
    expect(detail.phases[1].team.map((m) => m.name)).toContain("Ana Ribeiro");
  });
});

describe("closing and reopening phases", () => {
  it("does not close with hours pending approval; closes and reopens without them", async () => {
    const { detail } = await draftOf("freixo");
    expect(await setPhaseStatusAction({ phaseId: detail.phases[1].id, status: "CLOSED" })).toEqual({
      ok: false,
      error: "pendingHours",
      pendingWeeks: 4,
    });
    const site = detail.phases[2].id;
    expect(await setPhaseStatusAction({ phaseId: site, status: "CLOSED" })).toEqual({ ok: true });
    expect(await testDb.phase.findUniqueOrThrow({ where: { id: site } })).toMatchObject({
      status: "CLOSED",
    });
    expect(await setPhaseStatusAction({ phaseId: site, status: "ACTIVE" })).toEqual({ ok: true });
    expect(
      await testDb.auditLog.count({
        where: { entityId: site, action: { in: ["phase.closed", "phase.reopened"] } },
      }),
    ).toBe(2);
  });

  it("rejected hours, or hours being corrected in a submitted week, also prevent closing", async () => {
    const { detail } = await draftOf("freixo");
    const site = detail.phases[2].id;
    const entry = await testDb.timeEntry.findFirstOrThrow({
      where: { phaseId: site, status: "APPROVED" },
    });
    try {
      for (const status of ["REJECTED", "DRAFT"] as const) {
        const decisionNote = status === "REJECTED" ? "Rever" : null;
        await testDb.timeEntry.update({ where: { id: entry.id }, data: { status, decisionNote } });
        expect(await setPhaseStatusAction({ phaseId: site, status: "CLOSED" })).toEqual({
          ok: false,
          error: "pendingHours",
          pendingWeeks: 1,
        });
      }
    } finally {
      await testDb.timeEntry.update({
        where: { id: entry.id },
        data: { status: "APPROVED", decisionNote: null },
      });
    }
  });
});

describe("saving changes", () => {
  it("admin: margin, PMs, new phase with team and hourly cost", async () => {
    const { changes } = await draftOf("freixo");
    const ana = member.get("ana")!;
    const result = await saveProjectAction({
      ...changes,
      targetMarginPct: "30",
      pmIds: [...changes.pmIds, member.get("sofia")!],
      phases: [
        ...changes.phases.map((ph, i) =>
          i === 1
            ? {
                ...ph,
                team: ph.team.map((m) => (m.memberId === ana ? { ...m, rate: "40,5" } : m)),
              }
            : ph,
        ),
        { name: "Fase adicional 01", budget: "5000", team: [{ memberId: ana, rate: "38" }] },
      ],
    });
    expect(result).toEqual({ ok: true });

    const { detail } = await draftOf("freixo");
    expect(detail.targetMarginBp).toBe(3000);
    expect(detail.pms.map((p) => p.name)).toEqual(["Pedro Matos", "Sofia Almeida"]);
    expect(detail.phases[1].team.find((m) => m.memberId === ana)?.rateCents).toBe(4050);
    expect(detail.phases[3]).toMatchObject({
      name: "Fase adicional 01",
      budgetCents: 500_000,
      status: "ACTIVE",
      team: [{ memberId: ana, rateCents: 3800 }],
    });
    const actions = (
      await testDb.auditLog.findMany({ where: { companyId }, select: { action: true } })
    ).map((a) => a.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        "project.marginChanged",
        "project.pmsChanged",
        "phase.teamChanged",
        "phase.created",
      ]),
    );
  });

  it("people with undecided hours in the phase do not leave the team", async () => {
    const { detail, changes } = await draftOf("freixo");
    const phase = detail.phases.find((ph) => ph.name === "Projeto de execução")!;
    const open = await testDb.timeEntry.findFirstOrThrow({
      where: { phaseId: phase.id, status: "SUBMITTED" },
    });
    const leaving = phase.team.find((m) => m.memberId === open.memberId)!;
    const edited = changes.phases.find((ph) => ph.id === phase.id)!;
    edited.team = edited.team.filter((m) => m.memberId !== leaving.memberId);

    expect(await saveProjectAction(changes)).toEqual({
      ok: false,
      error: "teamHasHours",
      person: leaving.name,
    });
    const after = (await loadProjectDetail(db(), detail.id))!;
    expect(after.phases.find((ph) => ph.id === phase.id)!.team.map((m) => m.memberId)).toContain(
      leaving.memberId,
    );
  });

  it("at least one PM, with PM or admin access", async () => {
    const { changes } = await draftOf("breiner");
    expect(await saveProjectAction({ ...changes, pmIds: [] })).toEqual({
      ok: false,
      error: "pmRequired",
    });
    expect(await saveProjectAction({ ...changes, pmIds: [member.get("ana")!] })).toEqual({
      ok: false,
      error: "pmNotAllowed",
    });
  });

  it("the PM only changes the team and hourly cost of their own projects", async () => {
    as("pedro", "PM");
    const { changes } = await draftOf("boavista");
    const team = changes.phases[0].team;
    // Anyone with no undecided hours in the phase leaves the team.
    const open = await testDb.timeEntry.findMany({
      where: { phaseId: changes.phases[0].id, status: { not: "APPROVED" } },
      select: { memberId: true },
    });
    const free = team.find((m) => !open.some((e) => e.memberId === m.memberId))!;
    expect(
      await saveProjectAction({
        ...changes,
        phases: [
          { ...changes.phases[0], team: team.filter((m) => m !== free) },
          ...changes.phases.slice(1),
        ],
      }),
    ).toEqual({ ok: true });
    expect(await saveProjectAction({ ...changes, targetMarginPct: "10" })).toEqual({
      ok: false,
      error: "forbidden",
    });
    const breiner = await draftOf("breiner");
    expect(await saveProjectAction(breiner.changes)).toEqual({ ok: false, error: "notFound" });
    expect(
      await setPhaseStatusAction({ phaseId: breiner.detail.phases[0].id, status: "CLOSED" }),
    ).toEqual({ ok: false, error: "notFound" });
  });
});

describe("new project", () => {
  const input = () => ({
    code: "2026-024",
    name: "Escola básica de Lordelo",
    client: "Câmara Municipal do Porto",
    targetMarginPct: "25",
    pmId: member.get("pedro")!,
    phase: {
      name: "Estudo prévio",
      budget: "18000",
      team: [
        { memberId: member.get("ana")!, rate: "38" },
        { memberId: member.get("rui")!, rate: "30,5" },
      ],
    },
  });

  it("creates project, PM, first phase and team in a single step, with an audit log entry", async () => {
    const result = await createProjectAction(input());
    expect(result).toMatchObject({ ok: true });
    const projectId = (result as { projectId: string }).projectId;
    const detail = (await loadProjectDetail(db(), projectId))!;
    expect(detail).toMatchObject({
      code: "2026-024",
      name: "Escola básica de Lordelo",
      client: "Câmara Municipal do Porto",
      targetMarginBp: 2500,
      pms: [{ name: "Pedro Matos" }],
    });
    expect(detail.phases).toHaveLength(1);
    expect(detail.phases[0]).toMatchObject({ name: "Estudo prévio", budgetCents: 1_800_000 });
    expect(detail.phases[0].team.map((m) => m.rateCents).sort()).toEqual([3050, 3800]);
    expect(
      await testDb.auditLog.count({ where: { entityId: projectId, action: "project.created" } }),
    ).toBe(1);
    // The PM now sees it in their list.
    const pedro = await loadProjectList(db(), { managedBy: member.get("pedro") });
    expect(pedro.map((p) => p.code)).toContain("2026-024");
  });

  it("unique code, PM with PM or admin access, only the admin creates", async () => {
    expect(await createProjectAction(input())).toEqual({ ok: false, error: "codeTaken" });
    expect(
      await createProjectAction({ ...input(), code: "2026-025", pmId: member.get("ana")! }),
    ).toEqual({ ok: false, error: "pmNotAllowed" });
    expect(await createProjectAction({ ...input(), code: "2026-025", name: " " })).toEqual({
      ok: false,
      error: "invalidInput",
    });
    as("pedro", "PM");
    expect(await createProjectAction({ ...input(), code: "2026-025" })).toEqual({
      ok: false,
      error: "forbidden",
    });
    expect(await testDb.project.count({ where: { companyId, code: "2026-025" } })).toBe(0);
  });
});
