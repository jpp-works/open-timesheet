import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { SignInForm } from "@/components/auth/sign-in-form";
import { LocaleSwitcher } from "@/components/common/locale-switcher";
import { Link } from "@/i18n/navigation";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Auth.signIn");
  return { title: t("title") };
}

export default async function SignInPage() {
  const t = await getTranslations("Auth.signIn");
  return (
    <>
      {/* PT/EN switcher in the corner, as in the prototype; the root has already picked one
          from the browser language. */}
      <LocaleSwitcher className="absolute top-6 right-6" />
      <SignInForm />
      {/* Outside the card: the demo is not part of signing in (requested on 8 Nov 2026). */}
      <Link
        href="/demo"
        prefetch={false}
        className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
      >
        {t("demo")}
      </Link>
    </>
  );
}
