"use client";

import { useTransition } from "react";
import { useParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { usePathname, useRouter } from "@/i18n/navigation";
import { routing, type AppLocale } from "@/i18n/routing";
import { SegmentedControl } from "./segmented-control";

// PT/EN switcher (Login.dc.html; avatar menu in Main.dc.html). With `save`, first stores the
// language on the person (avatar menu); on the sign-in screen it only changes the address.
export function LocaleSwitcher({
  className,
  size,
  save,
}: {
  className?: string;
  size?: "default" | "sm";
  save?: (locale: AppLocale) => Promise<void>;
}) {
  const t = useTranslations("LocaleSwitcher");
  const locale = useLocale() as AppLocale;
  const pathname = usePathname();
  const router = useRouter();
  const params = useParams();
  const [isPending, startTransition] = useTransition();

  const change = (next: AppLocale) =>
    startTransition(async () => {
      await save?.(next);
      // With the params of the current route (e.g. the project in /dashboard/projetos/[projeto])
      // and what follows the "?" (the open week, the tab, the password reset token): it used to go
      // back to the current week (6 Nov 2026 trial). Read on click, without useSearchParams, so
      // that the entry screens stay static.
      const query = Object.fromEntries(new URLSearchParams(window.location.search));
      router.replace(
        // @ts-expect-error -- the params come from the route itself, so they match the pathname
        { pathname, params, query },
        { locale: next },
      );
    });

  return (
    <SegmentedControl
      label={t("label")}
      value={locale}
      options={routing.locales.map((value) => ({ value, label: t(value) }))}
      onChange={change}
      disabled={isPending}
      size={size}
      className={className}
    />
  );
}
