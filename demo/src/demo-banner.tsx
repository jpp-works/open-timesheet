"use client";

import { RotateCcw } from "lucide-react";
import { useLocale } from "next-intl";
import { LocaleSwitcher } from "@/components/common/locale-switcher";
import { DemoBanner as AppDemoBanner } from "@/components/shell/demo-banner";
import { Button } from "@/components/ui/button";
import type { AppLocale } from "@/i18n/routing";
import type { DemoRole } from "@/server/demo/copies";
import { hrefFor } from "./paths";
import { TEXTS } from "./texts";

/** "Recomeçar" (start over): reopens the page with the sample data as at the start. */
const restart = (locale: AppLocale) => window.location.assign(hrefFor("/demo", locale));

/** The app's own banner, with "Recomeçar" at the end (on a phone it is in the top bar). */
export function DemoBanner({ role }: { role: DemoRole }) {
  const locale = useLocale() as AppLocale;
  return (
    <AppDemoBanner
      role={role}
      end={
        <Button
          variant="link"
          className="h-auto px-0 max-md:hidden"
          onClick={() => restart(locale)}
        >
          {TEXTS[locale].restart}
        </Button>
      }
    />
  );
}

/**
 * In place of "Entrar" (there is no sign-in any more; decided on 23 Dec 2026): the language, which
 * used to be on the sign-in screen and in the avatar menu, and, on a phone, "Recomeçar".
 */
export function DemoSignIn() {
  const locale = useLocale() as AppLocale;
  return (
    <>
      <LocaleSwitcher size="sm" />
      <Button
        variant="ghost"
        size="icon-lg"
        className="size-10 md:hidden"
        aria-label={TEXTS[locale].restart}
        onClick={() => restart(locale)}
      >
        <RotateCcw strokeWidth={1.5} className="size-5" aria-hidden />
      </Button>
    </>
  );
}
