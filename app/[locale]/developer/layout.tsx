import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { ClientMessages, SHELL_CLIENT_MESSAGES } from "@/i18n/client-messages";
import { DeveloperTopBar } from "@/components/shell/developer-top-bar";
import { TopBarSkeleton } from "@/components/shell/top-bar-skeleton";

// Platform panel (developer): simplified bar and the content.
export default async function DeveloperLayout({ children }: LayoutProps<"/[locale]/developer">) {
  const app = await getTranslations("App");
  return (
    <ClientMessages namespaces={SHELL_CLIENT_MESSAGES}>
      <div className="min-h-screen bg-background">
        <Suspense fallback={<TopBarSkeleton appName={app("name")} />}>
          <DeveloperTopBar />
        </Suspense>
        <main className="mx-auto flex w-full max-w-[1120px] flex-col gap-6 px-8 py-8">
          {children}
        </main>
      </div>
    </ClientMessages>
  );
}
