import { ROLE_CAPABILITIES, type Capability, type Role } from "./permissions";

// Management tabs per role (docs/SPECIFICATION.md, "Screens" and decisions of 29 Oct 2026): the
// admin sees all four; the PM only Projects and phases (for their own projects).

export const MANAGEMENT_TABS = ["utilizadores", "projetos", "calendario", "definicoes"] as const;
export type ManagementTab = (typeof MANAGEMENT_TABS)[number];

const TAB_CAPABILITY: Record<ManagementTab, Capability> = {
  utilizadores: "members.manage",
  projetos: "phase.team.manage",
  calendario: "calendar.manage",
  definicoes: "settings.manage",
};

export function managementTabsFor(role: Role): ManagementTab[] {
  return MANAGEMENT_TABS.filter((tab) => ROLE_CAPABILITIES[role].has(TAB_CAPABILITY[tab]));
}

/** The requested tab, if the person can see it; otherwise, the first one they can. */
export function resolveManagementTab(
  role: Role,
  requested: string | null | undefined,
): ManagementTab | null {
  const tabs = managementTabsFor(role);
  return tabs.find((tab) => tab === requested) ?? tabs[0] ?? null;
}
