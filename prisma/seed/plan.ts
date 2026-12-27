import type { PersonKey, ProjectKey } from "./example-company";

// Plan of the approved hours per phase (option A, decided on 29 Oct 2026): Freixo is exact, as in
// the prototypes (r = €405/day); in the other projects V and C are kept (to the nearest possible
// euro) and the pace is what the team manages in 40 h weeks.
//
// For each person in a phase: `total` = approved hours up to W48 and `recent` = hours in W45, W46,
// W47 and W48 (the 4 weeks of the pace r on 3 Dec 2026). The rest (total − recent) is spread over
// the weeks of the window up to W44, according to working days.

export type PhaseKey =
  | "freixo.study"
  | "freixo.execution"
  | "freixo.site"
  | "boavista.licensing"
  | "breiner.execution"
  | "breiner.site"
  | "maia.execution"
  | "muro.design"
  | "gaia.design"
  | "leca.supervision"
  | "valongo.study";

export type Allocation = { total: number; recent: [number, number, number, number] };

export type PhasePlan = {
  key: PhaseKey;
  project: ProjectKey;
  name: string;
  value: number;
  status: "ACTIVE" | "CLOSED";
  /** ISO weeks of 2026 with approved hours. */
  weeks: [number, number];
  /** Phase team and hourly cost applied (Gestao.dc.html, PROJECTS constant). */
  team: Partial<Record<PersonKey, number>>;
  hours: Partial<Record<PersonKey, Allocation>>;
};

const none: [number, number, number, number] = [0, 0, 0, 0];

export const PHASES: PhasePlan[] = [
  {
    key: "freixo.study",
    project: "freixo",
    name: "Estudo prévio",
    value: 8_000,
    status: "CLOSED",
    weeks: [35, 38],
    team: { ana: 38, pedro: 45, joao: 22, marta: 20 },
    hours: {
      ana: { total: 62, recent: none },
      pedro: { total: 40, recent: none },
      joao: { total: 54, recent: none },
      marta: { total: 28, recent: none },
    },
  },
  {
    key: "freixo.execution",
    project: "freixo",
    name: "Projeto de execução",
    value: 32_000,
    status: "ACTIVE",
    weeks: [39, 48],
    team: { ana: 38, pedro: 45, joao: 22, marta: 20 },
    hours: {
      // Ana W48 = 18 h, as in Main.dc.html (3/4/5/4/2).
      ana: { total: 150, recent: [14, 14, 14, 18] },
      pedro: { total: 36, recent: [4, 4, 4, 4] },
      joao: { total: 156, recent: [20, 20, 20, 20] },
      // Marta's W48 is pending approval (Aprovacoes.dc.html).
      marta: { total: 139, recent: [30.5, 30.5, 31, 0] },
    },
  },
  {
    key: "freixo.site",
    project: "freixo",
    name: "Assistência em obra",
    value: 8_000,
    status: "ACTIVE",
    weeks: [43, 48],
    team: { ana: 38, pedro: 45, joao: 22 },
    hours: {
      ana: { total: 28, recent: [7, 7, 6, 0] },
      pedro: { total: 20, recent: [4, 4, 4, 4.5] },
    },
  },
  {
    key: "boavista.licensing",
    project: "boavista",
    name: "Licenciamento",
    value: 36_500,
    status: "ACTIVE",
    weeks: [20, 48],
    team: { ana: 38, pedro: 45, marta: 20 },
    hours: {
      ana: { total: 245, recent: [10, 10, 10, 19] },
      pedro: { total: 70, recent: [3, 3, 3, 3] },
      marta: { total: 367, recent: [9, 9, 9, 0] },
    },
  },
  {
    key: "breiner.execution",
    project: "breiner",
    name: "Projeto de execução",
    value: 18_000,
    status: "ACTIVE",
    weeks: [14, 48],
    team: { sofia: 44, joao: 22, ines: 30 },
    hours: {
      sofia: { total: 172, recent: [20, 20, 20, 20] },
      joao: { total: 266, recent: [6, 6, 6, 6] },
    },
  },
  {
    key: "breiner.site",
    project: "breiner",
    name: "Assistência em obra",
    value: 4_000,
    status: "ACTIVE",
    weeks: [30, 48],
    team: { sofia: 44, ana: 38 },
    hours: {
      sofia: { total: 88, recent: [6, 6, 6, 6] },
      // Ana W48 = 3 h, as in Main.dc.html (1/1/0/0/1).
      ana: { total: 16, recent: [1, 1, 1, 3] },
    },
  },
  {
    key: "maia.execution",
    project: "maia",
    name: "Projeto de execução",
    value: 18_200,
    status: "ACTIVE",
    weeks: [30, 48],
    team: { ana: 35, joao: 22 },
    hours: {
      ana: { total: 91, recent: [4, 4, 4, 0] },
      joao: { total: 132.5, recent: [6, 6, 6, 6] },
    },
  },
  {
    key: "muro.design",
    project: "muro",
    name: "Projeto",
    value: 12_800,
    status: "ACTIVE",
    weeks: [22, 48],
    team: { pedro: 45, rui: 36 },
    hours: {
      pedro: { total: 53, recent: [4, 4, 4, 4] },
      rui: { total: 192, recent: [10, 10, 10, 10] },
    },
  },
  {
    key: "gaia.design",
    project: "gaia",
    name: "Projeto",
    value: 6_500,
    status: "ACTIVE",
    weeks: [38, 48],
    team: { ana: 38, joao: 25, marta: 20 },
    hours: {
      ana: { total: 20, recent: [2, 2, 2, 0] },
      joao: { total: 40, recent: [3, 3, 3, 3] },
      marta: { total: 27, recent: none },
    },
  },
  {
    key: "leca.supervision",
    project: "leca",
    name: "Fiscalização",
    value: 15_000,
    status: "ACTIVE",
    weeks: [12, 48],
    team: { rui: 36, ines: 30 },
    hours: {
      rui: { total: 261, recent: [16, 16, 16, 16] },
    },
  },
  {
    key: "valongo.study",
    project: "valongo",
    name: "Estudo geotécnico",
    value: 9_400,
    status: "ACTIVE",
    weeks: [18, 48],
    team: { rui: 36, ines: 30, joao: 22 },
    hours: {
      rui: { total: 151.5, recent: [8, 8, 8, 8] },
      joao: { total: 111.5, recent: [5, 5, 5, 5] },
    },
  },
];

/** ISO weeks of 2026 with approved hours (March to W48) and the 4 of the pace. */
export const FIRST_WEEK = 10;
export const LAST_APPROVED_WEEK = 48;
export const PACE_WEEKS = [45, 46, 47, 48] as const;

/** Fixed days from the prototypes: week → person → phase → hours Monday to Friday. */
export type DayHours = [number, number, number, number, number];

/** Ana, W48 approved (Main.dc.html). */
export const ANA_WEEK_48: Partial<Record<PhaseKey, DayHours>> = {
  "freixo.execution": [3, 4, 5, 4, 2],
  "boavista.licensing": [4, 3, 3, 4, 5],
  "breiner.site": [1, 1, 0, 0, 1],
};

/** Weeks submitted and pending approval (Aprovacoes.dc.html), with when they were submitted. */
export const PENDING_WEEKS: {
  who: PersonKey;
  week: number;
  submittedAt: string;
  lines: Partial<Record<PhaseKey, DayHours>>;
}[] = [
  {
    who: "marta",
    week: 48,
    submittedAt: "2026-11-27T17:00:00Z",
    lines: { "freixo.execution": [6, 4, 8, 5, 3], "boavista.licensing": [2, 4, 0, 3, 5] },
  },
  {
    // Tuesday 1 Dec is a public holiday and Friday 4 Dec is approved vacation.
    who: "ana",
    week: 49,
    submittedAt: "2026-12-02T18:00:00Z",
    lines: {
      "freixo.execution": [4, 0, 6, 3, 0],
      "boavista.licensing": [3, 0, 2, 4.5, 0],
      "breiner.site": [1, 0, 0, 0.5, 0],
    },
  },
  {
    // 40 h with the public holiday (2 h more on Wednesday than in the prototype, so that the week
    // is complete).
    who: "joao",
    week: 49,
    submittedAt: "2026-12-03T09:00:00Z",
    lines: { "freixo.execution": [8, 0, 8, 8, 8] },
  },
  {
    who: "pedro",
    week: 49,
    submittedAt: "2026-12-02T18:30:00Z",
    lines: { "freixo.execution": [3, 0, 4, 2, 5], "muro.design": [5, 0, 4, 6, 3] },
  },
];
