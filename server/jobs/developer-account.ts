import { randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import type { PrismaClient } from "@/generated/prisma/client";
import { temporaryPassword } from "@/server/auth/temporary-password";

// Developer account (Phase 8 decisions): created or updated from the .env (pnpm developer:create),
// with a temporary password shown once in the terminal that must be changed on first access. Does
// not depend on sending emails.

export type DeveloperAccountResult =
  { ok: true; created: boolean; temporaryPassword: string } | { ok: false; error: "memberEmail" };

export async function upsertDeveloperAccount(
  db: PrismaClient,
  { email, name }: { email: string; name: string },
): Promise<DeveloperAccountResult> {
  const normalized = email.trim().toLowerCase();
  const existing = await db.user.findUnique({
    where: { email: normalized },
    include: { member: { select: { id: true } } },
  });
  // An email belonging to someone in a company does not become a developer (one person, one
  // account).
  if (existing && (existing.member || !existing.isDeveloper)) {
    return { ok: false, error: "memberEmail" };
  }

  const password = temporaryPassword();
  const hash = await hashPassword(password);
  const userId = existing?.id ?? randomUUID();
  await db.$transaction(async (tx) => {
    if (existing) {
      await tx.user.update({
        where: { id: userId },
        data: { name, mustChangePassword: true, emailVerified: true },
      });
      await tx.account.deleteMany({ where: { userId, providerId: "credential" } });
      // The new password ends the open sessions.
      await tx.session.deleteMany({ where: { userId } });
    } else {
      await tx.user.create({
        data: {
          id: userId,
          name,
          email: normalized,
          emailVerified: true,
          isDeveloper: true,
          mustChangePassword: true,
        },
      });
    }
    await tx.account.create({
      data: {
        id: randomUUID(),
        accountId: userId,
        providerId: "credential",
        userId,
        password: hash,
      },
    });
    await tx.auditLog.create({
      data: {
        companyId: null,
        actorUserId: userId,
        entityType: "User",
        entityId: userId,
        action: existing ? "developer.passwordReset" : "developer.created",
      },
    });
  });
  return { ok: true, created: !existing, temporaryPassword: password };
}
