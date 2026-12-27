"use client";

import { useEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";
import type { AppPathname } from "@/i18n/routing";
import { cn } from "@/lib/utils";

export type NavItem = {
  href: AppPathname;
  label: "hours" | "approvals" | "dashboard" | "management";
};

// Top bar tabs (Aprovacoes.dc.html): the active one with a status-tint background and primary text;
// the others in muted-foreground. They preload when they appear (Next's Link).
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
  const nav = useRef<HTMLElement>(null);

  // On phones the tabs scroll on a single line: the open screen's tab is always in view. On the
  // side where there are more, the line fades out (data-more, in globals.css).
  const markMore = () => {
    const el = nav.current;
    if (!el) return;
    el.toggleAttribute("data-more-start", el.scrollLeft > 4);
    el.toggleAttribute("data-more-end", el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  };
  useEffect(() => {
    const active = nav.current?.querySelector<HTMLElement>("[aria-current=page]");
    if (active) nav.current!.scrollLeft = active.offsetLeft - nav.current!.offsetLeft - 32;
    markMore();
  }, [pathname]);

  return (
    <nav
      ref={nav}
      onScroll={markMore}
      aria-label={t("navLabel")}
      className="flex flex-wrap gap-1 max-md:order-1 max-md:-mx-1.5 max-md:w-[calc(100%+0.75rem)] max-md:gap-0.5 max-md:flex-nowrap max-md:overflow-x-auto max-md:[scrollbar-width:none]"
      data-tour="nav"
    >
      {items.map((item) => {
        const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "inline-flex h-9 shrink-0 items-center rounded-md px-3 text-sm whitespace-nowrap max-md:h-10 max-md:px-1.5 transition-colors duration-(--duration-fast) ease-out",
              active
                ? "bg-status-tint font-semibold text-primary"
                : "font-medium text-muted-foreground hover:bg-accent hover:text-foreground",
            )}
          >
            {t(`nav.${item.label}`)}
            {(counts[item.href] ?? 0) > 0 && (
              <span className="ml-2 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-xs font-medium text-primary-foreground tabular-nums">
                <span aria-hidden>{counts[item.href]}</span>
                <span className="sr-only">{t("navCount", { count: counts[item.href]! })}</span>
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
