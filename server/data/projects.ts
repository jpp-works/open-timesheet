import "server-only";
import type { AccessRole, PhaseStatus } from "@/generated/prisma/client";
import type { ScopedDb } from "./scoped";

// Management › Projects and phases (Gestao.dc.html). The admin sees every project; the PM only
// those where they are PM (`managedBy`).

export type ProjectScope = { managedBy?: string };

export type ProjectSummary = {
  id: string;
  code: string;
  name: string;
  client: string;
  pmNames: string[];
  activePhases: number;
};

export type TeamMember = {
  memberId: string;
  name: string;
  jobTitle: string;
  baseRateCents: number;
  rateCents: number;
};

export type PhaseDetail = {
  id: string;
  name: string;
  budgetCents: number;
  status: PhaseStatus;
  createdAt: Date;
  /** Weeks with hours in this phase still pending approval (they prevent closing the phase). */
  pendingWeeks: number;
  team: TeamMember[];
};

export type ProjectDetail = {
  id: string;
  code: string;
  name: string;
  client: string;
  targetMarginBp: number;
  pms: { memberId: string; name: string }[];
  phases: PhaseDetail[];
};

/** People who can be put in a team or as PM (active or invited). */
export type Person = {
  memberId: string;
  name: string;
  jobTitle: string;
  access: AccessRole;
  baseRateCents: number;
};

const managed = (scope: ProjectScope) =>
  scope.managedBy ? { managers: { some: { memberId: scope.managedBy } } } : {};

export async function loadProjectList(
  db: ScopedDb,
  scope: ProjectScope = {},
): Promise<ProjectSummary[]> {
  const projects = await db.project.findMany({
    where: managed(scope),
    orderBy: { code: "desc" },
    include: {
      managers: { include: { member: { include: { user: { select: { name: true } } } } } },
      phases: { select: { status: true } },
    },
  });
  return projects.map((p) => ({
    id: p.id,
    code: p.code,
    name: p.name,
    client: p.client,
    pmNames: p.managers.map((m) => m.member.user.name).sort((a, b) => a.localeCompare(b, "pt")),
    activePhases: p.phases.filter((ph) => ph.status === "ACTIVE").length,
  }));
}

export async function loadProjectDetail(
  db: ScopedDb,
  projectId: string,
  scope: ProjectScope = {},
): Promise<ProjectDetail | null> {
  const project = await db.project.findFirst({
    where: { id: projectId, ...managed(scope) },
    include: {
      managers: { include: { member: { include: { user: { select: { name: true } } } } } },
      phases: {
        orderBy: { createdAt: "asc" },
        include: {
          team: {
            orderBy: { addedAt: "asc" },
            include: { member: { include: { user: { select: { name: true } } } } },
          },
        },
      },
    },
  });
  if (!project) return null;

  // Weeks with undecided hours, per phase: submitted, rejected, or in draft in an already submitted
  // week (correction of a rejection or an unlock). Drafts of weeks not submitted do not count: on
  // submission, the closed phase is refused.
  const pending = await db.timeEntry.findMany({
    where: {
      phaseId: { in: project.phases.map((ph) => ph.id) },
      OR: [
        { status: { in: ["SUBMITTED", "REJECTED"] } },
        { status: "DRAFT", line: { week: { submittedAt: { not: null } } } },
      ],
    },
    select: { phaseId: true, line: { select: { weekId: true } } },
  });
  const weeksByPhase = new Map<string, Set<string>>();
  for (const entry of pending) {
    if (!weeksByPhase.has(entry.phaseId!)) weeksByPhase.set(entry.phaseId!, new Set());
    weeksByPhase.get(entry.phaseId!)!.add(entry.line.weekId);
  }

  return {
    id: project.id,
    code: project.code,
    name: project.name,
    client: project.client,
    targetMarginBp: project.targetMarginBp,
    pms: project.managers
      .map((m) => ({ memberId: m.memberId, name: m.member.user.name }))
      .sort((a, b) => a.name.localeCompare(b.name, "pt")),
    phases: project.phases.map((phase) => ({
      id: phase.id,
      name: phase.name,
      budgetCents: phase.budgetCents,
      status: phase.status,
      createdAt: phase.createdAt,
      pendingWeeks: weeksByPhase.get(phase.id)?.size ?? 0,
      team: phase.team.map((pm) => ({
        memberId: pm.memberId,
        name: pm.member.user.name,
        jobTitle: pm.member.jobTitle,
        baseRateCents: pm.member.baseRateCents,
        rateCents: pm.rateCents,
      })),
    })),
  };
}

export async function loadPeople(db: ScopedDb): Promise<Person[]> {
  const members = await db.member.findMany({
    where: { status: { in: ["ACTIVE", "INVITED"] } },
    include: { user: { select: { name: true } } },
  });
  return members
    .map((m) => ({
      memberId: m.id,
      name: m.user.name,
      jobTitle: m.jobTitle,
      access: m.access,
      baseRateCents: m.baseRateCents,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "pt"));
}
