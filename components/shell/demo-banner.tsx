"use client";

import { useState, useTransition } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { SegmentedControl } from "@/components/common/segmented-control";
import { Button } from "@/components/ui/button";
import type { AppLocale } from "@/i18n/routing";
import { leaveDemoAction, switchDemoRoleAction } from "@/server/actions/demo";
import type { DemoRole } from "@/server/demo/copies";
import { startTutorial } from "./tutorial";

const ROLES: DemoRole[] = ["USER", "PM", "ADMIN"];

// Demo banner, below the top bar like in the other jpp.works apps: the notice, "Ver como" (view as:
// switches person in the visitor's copy) and "Ver tutorial".
export function DemoBanner({
  role,
  end,
}: {
  role: DemoRole;
  /** What the demo without a server adds at the end ("Recomeçar"). */
  end?: React.ReactNode;
}) {
  const t = useTranslations("Demo.banner");
  const locale = useLocale() as AppLocale;
  // The chosen role is marked at once, while the server switches session.
  const [chosen, setChosen] = useState(role);
  const [pending, startTransition] = useTransition();

  const switchTo = (next: DemoRole) => {
    setChosen(next);
    startTransition(async () => {
      const result = await switchDemoRoleAction(locale, next);
      if (!result.ok) {
        setChosen(role);
        toast.error(t("switchFailed"));
      }
    });
  };

  return (
    <div
      role="region"
      aria-label={t("label")}
      className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 border-b bg-status-tint px-(--page-margin) py-2 text-sm max-md:grid max-md:grid-cols-[1fr_auto] max-md:gap-y-1 max-md:text-xs"
    >
      <span className="inline-flex h-5 items-center rounded-full bg-primary px-2 text-xs font-semibold text-primary-foreground max-md:hidden">
        {t("tag")}
      </span>
      <span className="max-md:hidden">{t("text")}</span>
      <span className="md:hidden">{t("shortText")}</span>
      <span className="inline-flex items-center gap-2 max-md:order-1 max-md:col-span-2">
        <span className="text-muted-foreground max-[23rem]:hidden" aria-hidden>
          {t("viewAs")}
        </span>
        <SegmentedControl
          label={t("viewAs")}
          value={chosen}
          options={ROLES.map((value) => ({ value, label: t(`roles.${value}`) }))}
          onChange={switchTo}
          disabled={pending}
          size="sm"
        />
      </span>
      <Button
        variant="link"
        className="h-auto px-0 max-md:h-7 max-md:text-xs"
        onClick={() => startTutorial()}
      >
        {t("tutorial")}
      </Button>
      {end}
    </div>
  );
}

/** "Entrar" (sign in), in place of the avatar: ends the visit and opens the real sign-in. */
export function DemoSignIn() {
  const t = useTranslations("Demo.banner");
  const locale = useLocale() as AppLocale;
  const [pending, startTransition] = useTransition();
  return (
    <Button
      disabled={pending}
      aria-busy={pending}
      onClick={() => startTransition(() => leaveDemoAction(locale))}
    >
      {t("signIn")}
    </Button>
  );
}
