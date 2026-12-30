import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import type { ManagementTab } from "@/server/auth/management";

// Management tabs (Gestao.dc.html): group in secondary with the active one in card. They are links
// (?separador=projetos): each tab loads only its own data and has an address.
export async function ManagementTabs({
  tabs,
  active,
}: {
  tabs: ManagementTab[];
  active: ManagementTab;
}) {
  const t = await getTranslations("Management");
  return (
    <nav
      data-tour="management"
      aria-label={t("tabsLabel")}
      className="inline-flex flex-wrap gap-1 rounded-3xl bg-secondary p-1"
    >
      {tabs.map((tab) => (
        <Link
          key={tab}
          href={{ pathname: "/gestao", query: { separador: tab } }}
          aria-current={tab === active ? "page" : undefined}
          className={cn(
            "inline-flex h-[34px] max-md:h-10 items-center rounded-full px-3 text-sm outline-none transition-colors duration-(--duration-fast) focus-visible:ring-3 focus-visible:ring-ring/30",
            tab === active ? "bg-card font-semibold" : "font-medium hover:bg-card/60",
          )}
        >
          {t(`tabs.${tab}`)}
        </Link>
      ))}
    </nav>
  );
}
