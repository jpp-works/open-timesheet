import { getLocale, getTranslations } from "next-intl/server";
import { AppLogo } from "@/components/common/app-logo";
import { logoUrl } from "@/lib/logo";
import { cn } from "@/lib/utils";
import { requireMember } from "@/server/auth/guards";
import { navItemsFor } from "@/server/auth/navigation";
import { countApprovals } from "@/server/data/approvals";
import { forCompany } from "@/server/data/db";
import { countUnreadNotifications, loadNotifications } from "@/server/data/notifications";
import { appNow } from "@/server/today";
import { AvatarMenu } from "./avatar-menu";
import { CompanyMark } from "./company-mark";
import { DemoBanner, DemoSignIn } from "./demo-banner";
import { MainNav } from "./main-nav";
import { notificationItems } from "./notification-items";
import { NotificationsBell } from "./notifications-bell";
import { Tutorial } from "./tutorial";
import { TopBar } from "./top-bar";

/** Top bar of the company area (user, PM, admin). */
export async function MemberTopBar() {
  const [ctx, t, app, locale] = await Promise.all([
    requireMember(),
    getTranslations("Shell.notifications"),
    getTranslations("App"),
    getLocale(),
  ]);
  const items = navItemsFor(ctx);
  const db = forCompany(ctx.companyId);
  const [member, notifications, unreadCount, approvals] = await Promise.all([
    db.member.findUniqueOrThrow({
      where: { id: ctx.memberId },
      select: { notificationEmails: true, user: { select: { tutorialSeenAt: true } } },
    }),
    loadNotifications(db, ctx.memberId),
    countUnreadNotifications(db, ctx.memberId),
    // Approvals tab counter (requests for this person to handle).
    countApprovals(db, { memberId: ctx.memberId, role: ctx.role }),
  ]);

  return (
    <>
      <TopBar
        start={
          <>
            <div className="flex items-center gap-4">
              <AppLogo name={app("name")} />
              {/* Where it fits: with tabs in the bar, there is no room between md and lg. */}
              <div className={cn("contents max-sm:hidden", items.length > 0 && "md:max-lg:hidden")}>
                <CompanyMark
                  name={ctx.companyName}
                  logoUrl={logoUrl(ctx.companyLogoKey)}
                  withTabs={items.length > 0}
                />
              </div>
            </div>
            {items.length > 0 && (
              <MainNav items={items} counts={{ "/aprovacoes": approvals.total }} />
            )}
          </>
        }
        end={
          <>
            <NotificationsBell
              items={notificationItems(notifications, t, locale, appNow())}
              unreadCount={unreadCount}
            />
            {/* In the demo, "Entrar" in place of the avatar (the visitor has no account). */}
            {ctx.isDemo ? (
              <DemoSignIn />
            ) : (
              <AvatarMenu
                name={ctx.name}
                email={ctx.email}
                notificationEmails={member.notificationEmails}
                tutorial
              />
            )}
            {/* Opens by itself on first access; after that, through "Ver tutorial". In the
                demo, the accounts are shared by the visit, so only through "Ver tutorial". */}
            <Tutorial
              role={ctx.role}
              autoStart={!ctx.isDemo && member.user.tutorialSeenAt === null}
            />
          </>
        }
      />
      {ctx.isDemo && <DemoBanner role={ctx.role} />}
    </>
  );
}
