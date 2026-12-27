import "server-only";
import type { CompanyStatus } from "@/generated/prisma/client";
import { prisma } from "./db";

// Developer panel (Developer.dc.html; Phase 8 decisions): the platform's companies, without hours,
// costs or projects. It is the only read outside the scope of a company, so only code that has
// already confirmed the developer uses it.

export type CompanyRow = {
  id: string;
  name: string;
  status: CompanyStatus;
  isDemo: boolean;
  createdAt: Date;
  suspendedAt: Date | null;
  deletionScheduledAt: Date | null;
  /** The first admin (the oldest). */
  admin: { name: string; email: string } | null;
  activeUsers: number;
  invites: number;
  /** The most recent sign-in of anyone in the company. */
  lastSeenAt: Date | null;
};

export async function loadCompanies(): Promise<CompanyRow[]> {
  const companies = await prisma.company.findMany({
    // Visitors' demo copies are temporary and do not appear (Phase 11).
    where: { isDemo: false },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      name: true,
      status: true,
      isDemo: true,
      createdAt: true,
      suspendedAt: true,
      deletionScheduledAt: true,
      members: {
        orderBy: { createdAt: "asc" },
        select: {
          access: true,
          status: true,
          lastSeenAt: true,
          user: { select: { name: true, email: true } },
        },
      },
    },
  });
  return companies.map(({ members, ...company }) => {
    const admin = members.find((m) => m.access === "ADMIN");
    const seen = members
      .map((m) => m.lastSeenAt)
      .filter((d): d is Date => d !== null)
      .sort((a, b) => b.getTime() - a.getTime());
    return {
      ...company,
      admin: admin ? { name: admin.user.name, email: admin.user.email } : null,
      activeUsers: members.filter((m) => m.status === "ACTIVE").length,
      invites: members.filter((m) => m.status === "INVITED").length,
      lastSeenAt: seen[0] ?? null,
    };
  });
}
