import { Suspense } from "react";
import { getLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { landingFor } from "@/server/auth/landing";
import { getCtx } from "@/server/auth/session";

// The root has no screen: proxy.ts already routes to the sign-in or to each person's screen. This
// is only a safeguard, in case the request gets here.
async function Landing() {
  const [ctx, locale] = await Promise.all([getCtx(), getLocale()]);
  redirect({ href: ctx ? landingFor(ctx) : "/entrar", locale });
  return null;
}

export default function RootPage() {
  return (
    <Suspense>
      <Landing />
    </Suspense>
  );
}
