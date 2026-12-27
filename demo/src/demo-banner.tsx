"use client";

import { RotateCcw } from "lucide-react";
import { useLocale } from "next-intl";
import { LocaleSwitcher } from "@/components/common/locale-switcher";
import { Button } from "@/components/ui/button";
import type { AppLocale } from "@/i18n/routing";
import { hrefFor } from "./paths";
import { TEXTS } from "./texts";

// The "Ver como" banner is the app's own.
export { DemoBanner } from "@/components/shell/demo-banner";

/**
 * In place of "Entrar" (there is no sign-in any more; decided on 23 Dec 2026): the language, which
 * used to be on the sign-in screen and in the avatar menu, and "Recomeçar" (start over), which
 * reopens the page with the sample data as at the start.
 */
export function DemoSignIn() {
  const locale = useLocale() as AppLocale;
  return (
    <>
      <LocaleSwitcher size="sm" />
      <Button
        variant="outline"
        title={TEXTS[locale].restart}
        onClick={() => window.location.assign(hrefFor("/demo", locale))}
      >
        <RotateCcw aria-hidden className="size-4" strokeWidth={1.5} />
        {/* On phones only the icon (the text stays for screen readers). */}
        <span className="max-sm:sr-only">{TEXTS[locale].restart}</span>
      </Button>
    </>
  );
}
