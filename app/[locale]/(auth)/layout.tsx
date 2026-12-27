import { getTranslations } from "next-intl/server";
import { ClientMessages, COMMON_CLIENT_MESSAGES } from "@/i18n/client-messages";

// Entry screens (Login, Codigo, NovaPassword and Recuperar .dc.html) and the demo entrance: app
// logo above a centred card.
export default async function AuthLayout({ children }: LayoutProps<"/[locale]">) {
  const t = await getTranslations("App");
  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center gap-8 bg-background px-4 pt-18 pb-12">
      <span className="text-2xl font-semibold tracking-tight">{t("name")}</span>
      <ClientMessages namespaces={[...COMMON_CLIENT_MESSAGES, "Auth", "Demo"]}>
        {children}
      </ClientMessages>
    </div>
  );
}
