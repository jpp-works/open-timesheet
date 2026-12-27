import type { PrismaClient } from "@/generated/prisma/client";
import type { IsoDate } from "@/lib/dates";
import { deleteCompanyOperations } from "./delete-company";

// Scheduled job (Phase 8 decisions): deletes the closed companies whose deletion date has come,
// with all their data, the people's accounts (and sessions) and the audit log. Runs once a day
// (pnpm jobs:purge). Demo copies are deleted separately (server/demo).

export type PurgedCompany = { id: string; name: string };

export async function purgeDueCompanies(
  db: PrismaClient,
  today: IsoDate,
  removeFiles: (prefix: string) => Promise<void> = async () => {},
): Promise<PurgedCompany[]> {
  const due = await db.company.findMany({
    where: {
      status: "CLOSING",
      isDemo: false,
      deletionScheduledAt: { lte: new Date(`${today}T00:00:00Z`) },
    },
    select: { id: true, name: true },
  });

  for (const company of due) {
    await db.$transaction([
      ...(await deleteCompanyOperations(db, company.id)),
      // Only one platform record remains, without people's data.
      db.auditLog.create({
        data: {
          companyId: null,
          entityType: "Company",
          entityId: company.id,
          action: "company.purged",
          before: { name: company.name },
        },
      }),
    ]);
    // The files (logos) last: if they fail, the database no longer has the company.
    await removeFiles(`companies/${company.id}`);
  }
  return due;
}
