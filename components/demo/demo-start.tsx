"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useLocale, useTranslations } from "next-intl";
import { AuthCard, AuthTitle, FormError, SubmitButton } from "@/components/auth/auth-card";
import { Skeleton } from "@/components/ui/skeleton";
import { startDemoAction, type DemoResult } from "@/server/actions/demo";

// /demo (Phase 11 decisions): creates the visitor's copy as soon as the screen opens and goes on to
// the dashboard. Without JavaScript (bots) no copy is created.
export function DemoStart() {
  const t = useTranslations("Demo.start");
  const locale = useLocale();
  const [error, setError] = useState<DemoResult["error"] | null>(null);
  const [pending, startTransition] = useTransition();
  const started = useRef(false);

  const start = () => {
    setError(null);
    startTransition(async () => {
      const result = await startDemoAction(locale);
      if (!result.ok) setError(result.error);
    });
  };

  useEffect(() => {
    // Only once (React strict mode runs effects twice in development).
    if (started.current) return;
    started.current = true;
    start();
  });

  return (
    <AuthCard aria-busy={pending}>
      <AuthTitle>{t("title")}</AuthTitle>
      {error ? (
        <>
          <FormError>{t(error === "demoFull" ? "full" : error)}</FormError>
          <SubmitButton type="button" pending={pending} pendingLabel={t("title")} onClick={start}>
            {t("retry")}
          </SubmitButton>
        </>
      ) : (
        <div aria-hidden className="flex flex-col gap-2">
          <Skeleton className="h-3 w-full" />
          <Skeleton className="h-3 w-2/3" />
        </div>
      )}
    </AuthCard>
  );
}
