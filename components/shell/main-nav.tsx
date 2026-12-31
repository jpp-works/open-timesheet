"use client";

import { ChartColumn, Clock, SlidersHorizontal, SquareCheckBig } from "lucide-react";
import { useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";
import type { AppPathname } from "@/i18n/routing";
import { cn } from "@/lib/utils";

export type NavItem = {
  href: AppPathname;
  label: "hours" | "approvals" | "dashboard" | "management";
};

const ICON = {
  hours: Clock,
  approvals: SquareCheckBig,
  dashboard: ChartColumn,
  management: SlidersHorizontal,
} as const;

// Top bar tabs: 36 px pills; the active one in primary-tint with primary text, the others in
// muted-foreground. They preload when they appear (Next's Link). On a phone the same list sits at the
// bottom of the screen, with an icon above each name.
export function MainNav({
  items,
  counts = {},
}: {
  items: NavItem[];
  /** Counter next to a tab (Approvals: requests to handle). */
  counts?: Partial<Record<AppPathname, number>>;
}) {
  const t = useTranslations("Shell");
  const pathname = usePathname();

  return (
    <nav
      aria-label={t("navLabel")}
      data-tab-bar
      data-tour="nav"
      className="flex flex-wrap gap-1.5 max-lg:gap-1 max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:grid max-md:auto-cols-fr max-md:grid-flow-col max-md:gap-0 max-md:border-t max-md:bg-card max-md:px-2 max-md:pt-1.5 max-md:pb-[calc(6px+env(safe-area-inset-bottom))]"
    >
      {items.map((item) => {
        const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
        const Icon = ICON[item.label];
        const count = counts[item.href] ?? 0;
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "relative inline-flex h-9 items-center rounded-full px-3.5 text-sm whitespace-nowrap md:max-lg:px-2.5 transition-colors duration-(--duration-fast) ease-out outline-none focus-visible:ring-3 focus-visible:ring-ring/30",
              "max-md:h-12 max-md:flex-col max-md:justify-center max-md:gap-0.5 max-md:rounded-md max-md:bg-transparent max-md:px-0 max-md:text-[11px] max-md:leading-4",
              active
                ? "bg-primary-tint font-bold text-primary"
                : "font-medium text-muted-foreground hover:bg-accent hover:text-foreground",
            )}
          >
            <span
              aria-hidden
              className={cn(
                "inline-flex h-7 w-14 items-center justify-center rounded-full md:hidden",
                active && "bg-primary-tint",
              )}
            >
              <Icon className="size-[18px]" strokeWidth={1.75} />
            </span>
            <span className="max-md:max-w-full max-md:truncate">{t(`nav.${item.label}`)}</span>
            {count > 0 && (
              <span className="ml-2 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-xs font-medium text-primary-foreground tabular-nums max-md:absolute max-md:top-0 max-md:left-1/2 max-md:h-4 max-md:min-w-4 max-md:px-1 max-md:text-[10px]">
                <span aria-hidden>{count}</span>
                <span className="sr-only">{t("navCount", { count })}</span>
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
