import * as approvals from "@/app/[locale]/(app)/aprovacoes/page";
import * as dashboard from "@/app/[locale]/(app)/dashboard/page";
import * as project from "@/app/[locale]/(app)/dashboard/projetos/[projeto]/page";
import * as management from "@/app/[locale]/(app)/gestao/page";
import * as hours from "@/app/[locale]/(app)/horas/page";
import AppLayout from "@/app/[locale]/(app)/layout";

/** The demo screens: the same files as the app. */
export const PAGES = {
  "/horas": hours,
  "/aprovacoes": approvals,
  "/dashboard": dashboard,
  "/dashboard/projetos/[projeto]": project,
  "/gestao": management,
};

/** The app's top bar and frame around the screen. */
export const Shell = AppLayout as unknown as React.FC<{
  children: React.ReactNode;
}>;
