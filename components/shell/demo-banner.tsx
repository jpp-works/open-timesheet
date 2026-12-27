"use client";

import { useState, useTransition } from "react";
import { MonitorPlay } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { SegmentedControl } from "@/components/common/segmented-control";
import { Button } from "@/components/ui/button";
import type { AppLocale } from "@/i18n/routing";
import { leaveDemoAction, switchDemoRoleAction } from "@/server/actions/demo";
import type { DemoRole } from "@/server/demo/copies";
import { startTutorial } from "./tutorial";

const ROLES: DemoRole[] = ["USER", "PM", "ADMIN"];

// Demo mode banner (Phase 11 decisions), above the top bar: the notice, "Ver como" (view as:
// switches person in the visitor's copy) and "Ver tutorial".
export function DemoBanner({ role }: { role: DemoRole }) {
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
      className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b bg-status-tint px-8 py-2 text-sm max-md:px-4"
    >
      <p className="flex items-center gap-2">
        <MonitorPlay aria-hidden className="size-4 shrink-0" strokeWidth={1.5} />
        <span className="font-semibold">{t("title")}</span>
      </p>
      <div className="flex items-center gap-2 max-md:order-1 max-md:w-full">
        <span className="text-muted-foreground" aria-hidden>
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
      </div>
      <Button
        variant="link"
        size="sm"
        className="h-auto px-0 max-md:ml-auto max-md:h-8"
        onClick={() => startTutorial()}
      >
        {t("tutorial")}
      </Button>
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
