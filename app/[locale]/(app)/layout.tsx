import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { ClientMessages, SHELL_CLIENT_MESSAGES } from "@/i18n/client-messages";
import { MemberTopBar } from "@/components/shell/member-top-bar";
import { TopBarSkeleton } from "@/components/shell/top-bar-skeleton";

// Company area (user, PM, admin): shared top bar and the screen of each tab. The bar and the
// content load in separate areas (DESIGN.md 9.3).
export default async function AppLayout({ children }: LayoutProps<"/[locale]">) {
  const app = await getTranslations("App");
  return (
    <ClientMessages namespaces={SHELL_CLIENT_MESSAGES}>
      <div className="min-h-screen bg-background">
        <Suspense fallback={<TopBarSkeleton appName={app("name")} />}>
          <MemberTopBar />
        </Suspense>
        <main className="mx-auto flex w-full max-w-[1120px] flex-col gap-6 px-(--page-margin) py-8 max-md:gap-4 max-md:pt-5 max-md:pb-[calc(var(--tab-bar)+24px)]">
          {children}
        </main>
      </div>
    </ClientMessages>
  );
}
