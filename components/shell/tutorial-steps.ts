// Tutorial steps per role (SPECIFICATION.md, "Guided tutorial"). Each step names the screen and the
// element to highlight (data-tour attribute); the texts are in Tutorial.steps.

import type pt from "@/messages/pt.json";

export type TourRole = "USER" | "PM" | "ADMIN";

/** The steps with text in Tutorial.steps (the name is also the data-tour). */
export type TourKey = keyof (typeof pt)["Tutorial"]["steps"];

export type TourStep = {
  key: TourKey;
  path: "/horas" | "/aprovacoes" | "/dashboard" | "/gestao";
  selector: string;
  /** What to highlight when the element does not exist this week, instead of skipping the step. */
  fallback?: string;
  side?: "top" | "bottom" | "left" | "right";
};

const tour = (key: TourKey, path: TourStep["path"], side?: TourStep["side"]): TourStep => ({
  key,
  path,
  selector: `[data-tour="${key}"]`,
  side,
});

/** User: the 10 steps for the grid, vacation and the bell. */
const USER: TourStep[] = [
  tour("week-nav", "/horas", "bottom"),
  tour("add-line", "/horas", "top"),
  tour("grid", "/horas", "top"),
  // A week with no public holidays or vacation does not have these rows: the grid is highlighted.
  {
    key: "auto-rows",
    path: "/horas",
    selector: "tr[data-auto]",
    fallback: '[data-tour="grid"]',
    side: "top",
  },
  tour("copy-week", "/horas", "top"),
  tour("week-total", "/horas", "top"),
  tour("submit-week", "/horas", "bottom"),
  tour("vacation-calendar", "/horas", "top"),
  tour("submit-vacation", "/horas", "top"),
  tour("bell", "/horas", "bottom"),
];

/**
 * Approvals: the first request; with no requests (new company) the tabs are highlighted, instead of
 * skipping the step and the counter going from 11 to 13 (6 Nov 2026 trial).
 */
const APPROVALS: TourStep = {
  key: "approvals",
  path: "/aprovacoes",
  selector: '[data-tour="approvals"]',
  fallback: '[data-tour="approvals-tabs"]',
  side: "bottom",
};

/** PM: the user's steps, plus tabs, Approvals, Dashboard and traffic light. */
const PM: TourStep[] = [
  ...USER,
  tour("nav", "/horas", "bottom"),
  APPROVALS,
  tour("dashboard-view", "/dashboard", "bottom"),
  tour("traffic-light", "/dashboard", "top"),
];

/** Admin: the PM's steps, with the Company / By PM / Project switcher and Management. */
const ADMIN: TourStep[] = [
  ...USER,
  tour("nav", "/horas", "bottom"),
  APPROVALS,
  {
    key: "dashboard-view-admin",
    path: "/dashboard",
    selector: '[data-tour="dashboard-view"]',
    side: "bottom",
  },
  tour("traffic-light", "/dashboard", "top"),
  tour("management", "/gestao", "bottom"),
];

export function tourSteps(role: TourRole): TourStep[] {
  return role === "ADMIN" ? ADMIN : role === "PM" ? PM : USER;
}
