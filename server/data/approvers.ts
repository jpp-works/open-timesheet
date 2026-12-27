import "server-only";
import type { ScopedDb } from "./scoped";

// Who approves what (docs/SPECIFICATION.md, "Who approves what" and Phase 4 decisions). Nobody
// decides on their own work: a PM in their own projects, and anyone with no other PM in the
// project, go to the admins.

/** Active admins of the company (without the person themselves). */
export async function activeAdmins(db: ScopedDb, exceptMemberId?: string) {
  const admins = await db.member.findMany({
    where: {
      access: "ADMIN",
      status: "ACTIVE",
      ...(exceptMemberId && { id: { not: exceptMemberId } }),
    },
    select: { id: true },
  });
  return admins.map((a) => a.id);
}

/** Active PMs of a project who can decide on the work of `memberId`. */
async function projectDeciders(db: ScopedDb, projectId: string, memberId: string) {
  const pms = await db.projectManager.findMany({
    where: { projectId, member: { status: "ACTIVE" } },
    select: { memberId: true },
  });
  const ids = pms.map((p) => p.memberId);
  // The project's own PM (or a project without another PM) goes to the admins.
  if (ids.includes(memberId) || ids.length === 0) return null;
  return ids;
}

/**
 * Who receives a submitted week: the PMs of each project with hours in that week (the admins, when
 * the person is a PM of that project) and the admins for internal activities and absences.
 */
export async function hoursApprovers(
  db: ScopedDb,
  memberId: string,
  { phaseIds, otherLines }: { phaseIds: string[]; otherLines: boolean },
): Promise<string[]> {
  const phases = await db.phase.findMany({
    where: { id: { in: phaseIds } },
    select: { projectId: true },
  });
  const recipients = new Set<string>();
  let admins = otherLines;
  for (const projectId of new Set(phases.map((p) => p.projectId))) {
    const deciders = await projectDeciders(db, projectId, memberId);
    if (deciders) deciders.forEach((id) => recipients.add(id));
    else admins = true;
  }
  if (admins) (await activeAdmins(db, memberId)).forEach((id) => recipients.add(id));
  return [...recipients];
}

/**
 * Who decides an unlock: the PMs of the phase's project (the admins, if it is the PM themselves).
 */
export async function unlockApprovers(db: ScopedDb, memberId: string, phaseId: string) {
  const phase = await db.phase.findFirstOrThrow({
    where: { id: phaseId },
    select: { projectId: true },
  });
  return (
    (await projectDeciders(db, phase.projectId, memberId)) ?? (await activeAdmins(db, memberId))
  );
}
