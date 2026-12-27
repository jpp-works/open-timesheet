import type { NavItem } from "@/components/shell/main-nav";
import type { SessionCtx } from "./context";
import { ctxCan } from "./context";
import type { Capability } from "./permissions";

// Top bar tabs per role (docs/SPECIFICATION.md, "Shared components"): none for the user; Hours and
// vacation, Approvals, Dashboard and Management for PM and admin.
const NAV: (NavItem & { capability: Capability })[] = [
  { href: "/horas", label: "hours", capability: "timesheet.own" },
  { href: "/aprovacoes", label: "approvals", capability: "approvals.access" },
  { href: "/dashboard", label: "dashboard", capability: "dashboard.access" },
  { href: "/gestao", label: "management", capability: "management.access" },
];

export function navItemsFor(ctx: SessionCtx): NavItem[] {
  const items = NAV.filter((item) => ctxCan(ctx, item.capability)).map(({ href, label }) => ({
    href,
    label,
  }));
  // With a single screen (user), there are no tabs.
  return items.length > 1 ? items : [];
}
