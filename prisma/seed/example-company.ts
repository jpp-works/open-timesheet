// Fixed data of the sample company (the same as in the prototypes). Reference date: Thursday, 3 Dec
// 2026.

export const REFERENCE_DATE = "2026-12-03";
/** The company started using the app in March (the history does not fit in less; option A). */
export const COMPANY_START = "2026-03-02";

export const COMPANY = {
  name: "Engenharia Exemplo, Lda.",
  weeklyHoursTenths: 400,
  maxDailyHoursTenths: 100,
  calendar: {
    municipal: [{ month: 6, day: 24, name: "São João" }],
    companyDays: [
      { date: "2026-01-02", name: "Ponte de Ano Novo" },
      { date: "2026-02-17", name: "Carnaval" },
    ],
  },
  absenceTypes: [
    { key: "vacation", name: "Férias", systemKey: "VACATION" },
    { key: "dayOff", name: "Dia cedido" },
    { key: "sick", name: "Doença" },
    { key: "bereavement", name: "Luto" },
    { key: "parental", name: "Parentalidade" },
    { key: "externalTraining", name: "Formação externa" },
  ],
  internalActivities: [
    { key: "training", name: "Formação" },
    { key: "nonBillable", name: "Horas não faturadas" },
  ],
} as const;

export type PersonKey =
  "ana" | "joao" | "marta" | "pedro" | "sofia" | "rui" | "carlos" | "ines" | "tiago";

export const PEOPLE: {
  key: PersonKey;
  name: string;
  email: string;
  jobTitle: string;
  access: "USER" | "PM" | "ADMIN";
  baseRate: number;
  weeklyHours?: number;
  vacationDays: number;
  carriedOver?: number;
  status: "ACTIVE" | "INVITED" | "INACTIVE";
}[] = [
  {
    key: "ana",
    name: "Ana Ribeiro",
    email: "ana.ribeiro@empresa.example",
    jobTitle: "Engenheira de estruturas",
    access: "USER",
    baseRate: 38,
    vacationDays: 25,
    carriedOver: 3,
    status: "ACTIVE",
  },
  {
    key: "joao",
    name: "João Teixeira",
    email: "joao.teixeira@empresa.example",
    jobTitle: "Engenheiro júnior",
    access: "USER",
    baseRate: 22,
    vacationDays: 22,
    status: "ACTIVE",
  },
  {
    key: "marta",
    name: "Marta Silva",
    email: "marta.silva@empresa.example",
    jobTitle: "Desenhadora",
    access: "USER",
    baseRate: 20,
    vacationDays: 22,
    status: "ACTIVE",
  },
  {
    key: "pedro",
    name: "Pedro Matos",
    email: "pedro.matos@empresa.example",
    jobTitle: "Engenheiro sénior",
    access: "PM",
    baseRate: 45,
    vacationDays: 25,
    status: "ACTIVE",
  },
  {
    key: "sofia",
    name: "Sofia Almeida",
    email: "sofia.almeida@empresa.example",
    jobTitle: "Engenheira sénior",
    access: "PM",
    baseRate: 44,
    vacationDays: 25,
    status: "ACTIVE",
  },
  {
    key: "rui",
    name: "Rui Costa",
    email: "rui.costa@empresa.example",
    jobTitle: "Engenheiro civil",
    access: "PM",
    baseRate: 36,
    vacationDays: 22,
    status: "ACTIVE",
  },
  {
    key: "carlos",
    name: "Carlos Mendes",
    email: "carlos.mendes@empresa.example",
    jobTitle: "Diretor técnico",
    access: "ADMIN",
    baseRate: 55,
    vacationDays: 25,
    status: "ACTIVE",
  },
  {
    key: "ines",
    name: "Inês Lopes",
    email: "ines.lopes@empresa.example",
    jobTitle: "Engenheira geotécnica",
    access: "USER",
    baseRate: 30,
    weeklyHours: 20,
    vacationDays: 22,
    status: "INVITED",
  },
  {
    key: "tiago",
    name: "Tiago Faria",
    email: "tiago.faria@empresa.example",
    jobTitle: "Desenhador",
    access: "USER",
    baseRate: 19,
    vacationDays: 22,
    status: "INACTIVE",
  },
];

/** Approved and requested vacation (Main.dc.html, Aprovacoes.dc.html). */
export const VACATIONS: {
  who: PersonKey;
  from: string;
  to: string;
  status: "APPROVED" | "SUBMITTED";
}[] = [
  { who: "ana", from: "2026-03-30", to: "2026-04-02", status: "APPROVED" },
  { who: "ana", from: "2026-07-27", to: "2026-07-29", status: "APPROVED" },
  { who: "ana", from: "2026-08-03", to: "2026-08-14", status: "APPROVED" },
  { who: "ana", from: "2026-12-04", to: "2026-12-04", status: "APPROVED" },
  { who: "ana", from: "2026-12-28", to: "2026-12-31", status: "SUBMITTED" },
  { who: "rui", from: "2026-08-10", to: "2026-08-21", status: "APPROVED" },
  { who: "rui", from: "2026-12-21", to: "2026-12-31", status: "APPROVED" },
  { who: "marta", from: "2026-07-20", to: "2026-07-31", status: "APPROVED" },
  { who: "marta", from: "2026-12-28", to: "2026-12-31", status: "APPROVED" },
];

export type ProjectKey =
  "freixo" | "boavista" | "breiner" | "maia" | "muro" | "gaia" | "leca" | "valongo";

export const PROJECTS: {
  key: ProjectKey;
  code: string;
  name: string;
  client: string;
  marginPct: number;
  pms: PersonKey[];
}[] = [
  {
    key: "freixo",
    code: "2026-014",
    name: "Ponte pedonal do Freixo",
    client: "Construções Lima & Filhos",
    marginPct: 25,
    pms: ["pedro"],
  },
  {
    key: "boavista",
    code: "2026-021",
    name: "Edifício Boavista 1280",
    client: "Imobiliária Boavista Norte",
    marginPct: 30,
    pms: ["pedro"],
  },
  {
    key: "breiner",
    code: "2026-009",
    name: "Contenção periférica, Rua do Breiner",
    client: "Douro Habitação",
    marginPct: 25,
    pms: ["sofia"],
  },
  {
    key: "maia",
    code: "2026-017",
    name: "Pavilhão industrial da Maia",
    client: "Atlântica Promoções",
    marginPct: 20,
    pms: ["sofia"],
  },
  {
    key: "muro",
    code: "2026-011",
    name: "Muro de suporte, Variante Norte",
    client: "Vale Verde Engenharia",
    marginPct: 25,
    pms: ["pedro"],
  },
  {
    key: "gaia",
    code: "2026-023",
    name: "Moradia unifamiliar em Gaia",
    client: "Cliente particular",
    marginPct: 30,
    pms: ["sofia"],
  },
  {
    key: "leca",
    code: "2026-019",
    name: "Fiscalização da Escola Básica de Leça",
    client: "Construções Lima & Filhos",
    marginPct: 20,
    pms: ["rui"],
  },
  {
    key: "valongo",
    code: "2026-006",
    name: "Estudo geotécnico, Parque Logístico de Valongo",
    client: "Atlântica Promoções",
    marginPct: 25,
    pms: ["rui"],
  },
];

/** The three extra companies in the developer panel (Developer.dc.html; development only). */
export const OTHER_COMPANIES = [
  {
    name: "Geocontenção Norte, Lda.",
    admin: "Marta Ferreira",
    email: "marta.ferreira@geonorte.example",
    status: "ACTIVE",
    activeUsers: 12,
    createdAt: "2026-11-18",
    lastSeenAt: "2026-12-02T18:05",
  },
  {
    name: "Atelier Estrutura+",
    admin: "Rui Lopes",
    email: "rui@estruturamais.pt",
    status: "SETUP",
    activeUsers: 0,
    createdAt: "2026-12-01",
  },
  {
    name: "Hidrotécnica do Vouga",
    admin: "Paula Reis",
    email: "paula.reis@hidrovouga.pt",
    status: "SUSPENDED",
    activeUsers: 5,
    createdAt: "2026-11-05",
    lastSeenAt: "2026-11-27T17:30",
    suspendedAt: "2026-11-28T09:00",
  },
] as const;
