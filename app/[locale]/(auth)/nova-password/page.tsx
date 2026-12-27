import { Suspense } from "react";
import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { AuthCardSkeleton } from "@/components/auth/auth-card-skeleton";
import { PasswordForm } from "@/components/auth/password-form";
import { redirect } from "@/i18n/navigation";
import { landingFor } from "@/server/auth/landing";
import { getCtx } from "@/server/auth/session";
import { setFirstPasswordAction } from "@/server/actions/auth";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Auth.newPassword");
  return { title: t("title") };
}

/**
 * First access (NovaPassword.dc.html): only for people who signed in with the temporary password.
 */
async function FirstPasswordStep() {
  const [ctx, locale, t] = await Promise.all([
    getCtx(),
    getLocale(),
    getTranslations("Auth.newPassword"),
  ]);
  if (!ctx) redirect({ href: "/entrar", locale });
  if (!ctx!.mustChangePassword) redirect({ href: landingFor(ctx!), locale });
  return (
    <PasswordForm
      title={t("title")}
      description={t("description")}
      action={setFirstPasswordAction}
      username={ctx!.email}
    />
  );
}

export default function FirstPasswordPage() {
  return (
    <Suspense fallback={<AuthCardSkeleton fields={2} />}>
      <FirstPasswordStep />
    </Suspense>
  );
}
