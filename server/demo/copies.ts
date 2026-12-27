import { randomBytes } from "node:crypto";
import type { PrismaClient } from "@/generated/prisma/client";
import { seedExampleCompany } from "@/prisma/seed/write";
import { PEOPLE, type PersonKey } from "@/prisma/seed/example-company";
import { deleteCompanyOperations } from "@/server/jobs/delete-company";

// Copies of the demo company, one per visitor (Phase 11 decisions): the same company as the seed,
// for that visit only, deleted 2 hours after last use.

/** Time without use until the copy is deleted. */
export const DEMO_IDLE_MS = 2 * 60 * 60 * 1000;
/**
 * The deadline is only renewed when less than 1 h 55 min is left (at most one write every 5 min).
 */
const DEMO_TOUCH_MS = DEMO_IDLE_MS - 5 * 60 * 1000;
/** Copies at the same time; above that, "the demo is full". */
export const DEMO_MAX_COPIES = 200;

export type DemoRole = "ADMIN" | "PM" | "USER";
export const DEMO_ROLES: readonly DemoRole[] = ["USER", "PM", "ADMIN"];

/** The seed person for each role in the "Ver como" switcher. */
const DEMO_PEOPLE: Record<DemoRole, PersonKey> = { ADMIN: "carlos", PM: "pedro", USER: "ana" };

const expiresAt = (now: Date) => new Date(now.getTime() + DEMO_IDLE_MS);

/** Copies that have not expired yet. */
export function countDemoCopies(db: PrismaClient, now: Date) {
  return db.company.count({ where: { isDemo: true, demoExpiresAt: { gt: now } } });
}

/** New copy; returns the company and the admin account, where the visitor starts. */
export async function createDemoCopy(db: PrismaClient, now: Date) {
  const { companyId, memberIds } = await seedExampleCompany(db, {
    isDemo: true,
    demoExpiresAt: expiresAt(now),
    emailTag: randomBytes(3).toString("hex"),
    analyze: false,
  });
  const admin = await db.member.findUniqueOrThrow({
    where: { id: memberIds.get(DEMO_PEOPLE.ADMIN)! },
    select: { userId: true },
  });
  return { companyId, adminUserId: admin.userId };
}

/**
 * The account for a role in the copy: the seed person (by email), or another active person with
 * that access if the visitor changed or deactivated them in Management.
 */
export async function demoUserFor(
  db: PrismaClient,
  companyId: string,
  role: DemoRole,
): Promise<string | null> {
  const members = await db.member.findMany({
    where: { companyId, access: role, status: "ACTIVE", company: { isDemo: true } },
    orderBy: { createdAt: "asc" },
    select: { userId: true, user: { select: { email: true } } },
  });
  const person = PEOPLE.find((p) => p.key === DEMO_PEOPLE[role])!;
  const local = person.email.split("@")[0];
  const seeded = members.find((m) => m.user.email.startsWith(`${local}+`));
  return (seeded ?? members[0])?.userId ?? null;
}

/** 2 more hours from now, if little is left; an expired copy does not come back. */
export function touchDemoCopy(db: PrismaClient, companyId: string, now: Date) {
  return db.company.updateMany({
    where: {
      id: companyId,
      isDemo: true,
      demoExpiresAt: { gt: now, lt: new Date(now.getTime() + DEMO_TOUCH_MS) },
    },
    data: { demoExpiresAt: expiresAt(now) },
  });
}

/** Deletes the expired copies, with everything in them. Returns how many. */
export async function removeExpiredDemoCopies(db: PrismaClient, now: Date): Promise<number> {
  const expired = await db.company.findMany({
    where: { isDemo: true, demoExpiresAt: { lte: now } },
    select: { id: true },
  });
  for (const { id } of expired) {
    await db.$transaction(await deleteCompanyOperations(db, id));
  }
  return expired.length;
}
