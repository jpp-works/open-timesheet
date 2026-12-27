import "server-only";
import { after } from "next/server";
import { getPathname } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { prisma } from "@/server/data/db";
import { sendEmail } from "@/server/email/send";
import { notificationsEmail } from "@/server/email/templates";

// Notification warning emails (Phase 9 decisions): when someone gets a new notification, a short
// email says how many they have unread, without details. At most one per person every 15 minutes;
// only to people with the emails turned on and active; never in the demo. Sent after the action
// responds (after), so as not to delay it.

const THROTTLE_MS = 15 * 60 * 1000;

/** Schedules the warning for people who have just received notifications. */
export function warnByEmail(recipientIds: readonly string[]) {
  const ids = [...new Set(recipientIds)];
  if (ids.length === 0) return;
  after(async () => {
    try {
      await sendNotificationWarnings(ids);
    } catch (error) {
      // A warning that fails must not affect the action that has already responded.
      console.error("[email] notification warning failed", error);
    }
  });
}

/** Sends the due warnings; returns who received them. */
export async function sendNotificationWarnings(
  memberIds: readonly string[],
  now: Date = new Date(),
): Promise<string[]> {
  const members = await prisma.member.findMany({
    where: {
      id: { in: [...memberIds] },
      status: "ACTIVE",
      notificationEmails: true,
      company: { isDemo: false, status: "ACTIVE" },
    },
    include: { user: { select: { email: true, locale: true } } },
  });
  const warned: string[] = [];
  for (const member of members) {
    // Reserves the send atomically: two requests at the same time do not send two emails.
    const reserved = await prisma.member.updateMany({
      where: {
        id: member.id,
        OR: [
          { lastNotificationEmailAt: null },
          { lastNotificationEmailAt: { lt: new Date(now.getTime() - THROTTLE_MS) } },
        ],
      },
      data: { lastNotificationEmailAt: now },
    });
    if (reserved.count === 0) continue;
    const unread = await prisma.notification.count({
      where: { companyId: member.companyId, recipientId: member.id, readAt: null },
    });
    if (unread === 0) continue;
    const locale: AppLocale = member.user.locale === "en" ? "en" : "pt";
    await sendEmail(
      await notificationsEmail(member.user.email, locale, {
        count: unread,
        url: `${process.env.BETTER_AUTH_URL ?? ""}${getPathname({ href: "/horas", locale })}`,
      }),
    );
    warned.push(member.id);
  }
  return warned;
}
