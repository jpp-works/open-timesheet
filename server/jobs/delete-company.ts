import type { PrismaClient } from "@/generated/prisma/client";

/**
 * The operations that delete a company with all its data, the people's accounts (and sessions) and
 * the audit log, to run in a transaction. Tables are deleted from the dependent ones to the ones
 * they depend on (the keys are Restrict).
 */
export async function deleteCompanyOperations(db: PrismaClient, companyId: string) {
  const where = { companyId };
  const members = await db.member.findMany({ where, select: { userId: true } });
  return [
    db.timeEntry.deleteMany({ where }),
    db.absence.deleteMany({ where }),
    db.unlockRequest.deleteMany({ where }),
    db.vacationUnlockRequest.deleteMany({ where }),
    db.absenceRequest.deleteMany({ where }),
    db.timesheetLine.deleteMany({ where }),
    db.timesheetWeek.deleteMany({ where }),
    db.notification.deleteMany({ where }),
    db.vacationBalance.deleteMany({ where }),
    db.phaseMember.deleteMany({ where }),
    db.projectManager.deleteMany({ where }),
    db.phase.deleteMany({ where }),
    db.project.deleteMany({ where }),
    db.internalActivity.deleteMany({ where }),
    db.absenceType.deleteMany({ where }),
    db.calendarDay.deleteMany({ where }),
    db.scheduleChange.deleteMany({ where }),
    db.companySettings.deleteMany({ where }),
    db.auditLog.deleteMany({ where }),
    db.member.deleteMany({ where }),
    // Sessions, credentials and codes go with the account (onDelete: Cascade).
    db.user.deleteMany({ where: { id: { in: members.map((m) => m.userId) } } }),
    db.company.delete({ where: { id: companyId } }),
  ];
}
