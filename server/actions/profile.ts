"use server";

import * as z from "zod";
import { routing, type AppLocale } from "@/i18n/routing";
import { getActionCtx } from "@/server/auth/session";
import { forCompany, prisma } from "@/server/data/db";

// The person's own preferences (avatar menu). Without a session they do nothing.

const localeSchema = z.enum(routing.locales);

/** Language stored on the person: the app and the emails start using it. */
export async function setLocaleAction(locale: AppLocale): Promise<void> {
  const ctx = await getActionCtx();
  const parsed = localeSchema.safeParse(locale);
  if (!ctx || !parsed.success) return;
  await prisma.user.update({ where: { id: ctx.userId }, data: { locale: parsed.data } });
}

/** Warning emails for new notifications (the in-app notifications always stay). */
export async function setNotificationEmailsAction(on: boolean): Promise<{ ok: boolean }> {
  const ctx = await getActionCtx();
  if (!ctx || ctx.kind !== "member" || typeof on !== "boolean") return { ok: false };
  await forCompany(ctx.companyId).member.update({
    where: { id: ctx.memberId },
    data: { notificationEmails: on },
  });
  return { ok: true };
}

/**
 * The tutorial was seen or skipped: it does not open by itself again (it stays in "Ver tutorial").
 */
export async function markTutorialSeenAction(): Promise<void> {
  const ctx = await getActionCtx();
  if (!ctx || ctx.kind !== "member") return;
  await prisma.user.update({ where: { id: ctx.userId }, data: { tutorialSeenAt: new Date() } });
}
