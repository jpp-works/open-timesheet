// Permissions per role, in one place (docs/ARCHITECTURE.md, rule 2; decided on 29 Oct 2026). To add
// a role (e.g. "finance"), a new entry in ROLE_CAPABILITIES is enough.
//
// Some capabilities are scoped to a project: the admin has them in all; the PM only in the projects
// where they are PM. Without scope, `can` answers "has this capability somewhere" (useful for
// showing a tab); actions always have a scope.
//
// Who decides whose work (approving hours, unlocks) also lives here, and Approvals asks `can` about
// it.

export type Role = "USER" | "PM" | "ADMIN" | "DEVELOPER";

export const CAPABILITIES = [
  // The team member themselves
  "timesheet.own", // record and submit hours, absence lines, request unlocks
  "vacation.request", // request vacation
  // Approvals
  "approvals.access",
  "hours.approve", // scope: project; never their own hours
  "unlock.decide", // scope: project; never their own requests
  "absence.decide", // vacation and absences (admin)
  "internal.approve", // internal activities and hours without a project (admin)
  // Projects and costs
  "finance.view", // scope: project — hourly costs, proposals, margins
  "phase.team.manage", // scope: project — team, hourly cost, closing and reopening phases
  "project.manage", // create projects and phases, margin, PMs (admin)
  "export.excel", // scope: project
  // Dashboard
  "dashboard.access",
  "dashboard.company",
  "dashboard.byPm",
  "dashboard.myProjects",
  // Management
  "management.access", // Management tab (the PM only sees Projects and phases)
  "members.manage",
  "calendar.manage",
  "settings.manage",
  // Platform
  "platform.companies",
] as const;

export type Capability = (typeof CAPABILITIES)[number];

/** Capabilities that, for the PM, depend on being the project's PM. */
const PROJECT_SCOPED = new Set<Capability>([
  "hours.approve",
  "unlock.decide",
  "finance.view",
  "phase.team.manage",
  "export.excel",
]);

/** Capabilities over another person's work: nobody decides on their own. */
const NOT_ON_OWN_WORK = new Set<Capability>([
  "hours.approve",
  "unlock.decide",
  "absence.decide",
  "internal.approve",
]);

/**
 * Decisions about someone's work in a project. A PM's hours in their own projects are decided by
 * the admin, never by another PM of that project (docs/SPECIFICATION.md, "Who approves what").
 */
const ON_PROJECT_WORK = new Set<Capability>(["hours.approve", "unlock.decide"]);

const MEMBER_BASE: Capability[] = ["timesheet.own", "vacation.request"];

const PM: Capability[] = [
  ...MEMBER_BASE,
  "approvals.access",
  "hours.approve",
  "unlock.decide",
  "finance.view",
  "phase.team.manage",
  "export.excel",
  "dashboard.access",
  "dashboard.myProjects",
  "management.access",
];

export const ROLE_CAPABILITIES: Record<Role, ReadonlySet<Capability>> = {
  USER: new Set(MEMBER_BASE),
  PM: new Set(PM),
  ADMIN: new Set([
    ...PM,
    "absence.decide",
    "internal.approve",
    "project.manage",
    "dashboard.company",
    "dashboard.byPm",
    "members.manage",
    "calendar.manage",
    "settings.manage",
  ]),
  DEVELOPER: new Set(["platform.companies"]),
};

/** The minimum the permissions need to know about who is in the session. */
export type PermissionSubject = {
  role: Role;
  /** Team member (empty for the developer). */
  memberId: string | null;
  /** Projects where they are PM. */
  managedProjectIds: ReadonlySet<string>;
};

export type PermissionScope = {
  projectId?: string;
  /** Owner of the work in question (hours, unlock request, vacation). */
  ownerMemberId?: string;
  /** The owner of the work is also a PM of this project. */
  ownerManagesProject?: boolean;
};

/** The role has the capability somewhere (without a project scope or an owner). */
export const roleHas = (role: Role, capability: Capability) =>
  ROLE_CAPABILITIES[role].has(capability);

export function can(
  subject: PermissionSubject,
  capability: Capability,
  scope: PermissionScope = {},
) {
  if (!ROLE_CAPABILITIES[subject.role].has(capability)) return false;

  if (
    NOT_ON_OWN_WORK.has(capability) &&
    scope.ownerMemberId &&
    scope.ownerMemberId === subject.memberId
  ) {
    return false;
  }

  if (ON_PROJECT_WORK.has(capability) && scope.projectId !== undefined) {
    // Deciding in a project without saying whose work it is would be deciding blindly: refuses.
    if (scope.ownerMemberId === undefined || scope.ownerManagesProject === undefined) return false;
    if (subject.role === "PM" && scope.ownerManagesProject) return false;
  }

  if (PROJECT_SCOPED.has(capability) && subject.role === "PM" && scope.projectId !== undefined) {
    return subject.managedProjectIds.has(scope.projectId);
  }

  return true;
}

export class PermissionError extends Error {
  constructor(public readonly capability: Capability) {
    super(`No permission: ${capability}`);
    this.name = "PermissionError";
  }
}

export function assertCan(
  subject: PermissionSubject,
  capability: Capability,
  scope?: PermissionScope,
) {
  if (!can(subject, capability, scope)) throw new PermissionError(capability);
}
