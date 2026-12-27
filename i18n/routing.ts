import { defineRouting } from "next-intl/routing";

export const routing = defineRouting({
  locales: ["pt", "en"],
  defaultLocale: "pt",
  localePrefix: "always",
  // URLs translated per language. The key is the folder in app/[locale]; each phase adds its own.
  pathnames: {
    "/": "/",
    "/entrar": { pt: "/entrar", en: "/sign-in" },
    "/codigo": { pt: "/codigo", en: "/code" },
    "/nova-password": { pt: "/nova-password", en: "/new-password" },
    "/recuperar": { pt: "/recuperar", en: "/recover" },
    "/repor-password": { pt: "/repor-password", en: "/reset-password" },
    "/horas": { pt: "/horas", en: "/hours" },
    "/aprovacoes": { pt: "/aprovacoes", en: "/approvals" },
    "/dashboard": "/dashboard",
    "/dashboard/projetos/[projeto]": {
      pt: "/dashboard/projetos/[projeto]",
      en: "/dashboard/projects/[projeto]",
    },
    "/gestao": { pt: "/gestao", en: "/management" },
    "/developer": "/developer",
    "/demo": "/demo",
  },
});

export type AppLocale = (typeof routing.locales)[number];
/** Addresses without params: the ones used as plain text (redirects, navigation). */
export type AppPathname = Exclude<keyof typeof routing.pathnames, `${string}[${string}]${string}`>;
