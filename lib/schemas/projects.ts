import * as z from "zod";
import { parseEuros } from "./members";

// Schemas for Management › Projects and phases, in the browser and on the server. The messages are
// translation keys (Management.projects.errors.*).

const euros = (error: string) => z.string().refine((v) => parseEuros(v) !== null, { error });

export const teamMemberSchema = z.object({
  memberId: z.string().min(1),
  rate: euros("rateInvalid"),
});

export const phaseDraftSchema = z.object({
  /** No id: a new phase, created on save. */
  id: z.string().min(1).optional(),
  name: z.string().trim().min(1, { error: "phaseNameRequired" }).max(120),
  budget: euros("budgetInvalid"),
  team: z.array(teamMemberSchema),
});

export const marginSchema = z
  .string()
  .trim()
  .regex(/^\d{1,2}$/, { error: "marginInvalid" })
  .refine((v) => Number(v) <= 90, { error: "marginInvalid" });

/** What "Guardar alterações" (save changes) sends: the project as it ends up. */
export const projectChangesSchema = z.object({
  projectId: z.string().min(1),
  targetMarginPct: marginSchema,
  pmIds: z.array(z.string().min(1)).min(1, { error: "pmRequired" }),
  phases: z.array(phaseDraftSchema),
});

/**
 * "Novo projeto" (new project): all in one step, with the PM and the first phase (with its team).
 */
export const newProjectSchema = z.object({
  code: z.string().trim().min(1, { error: "codeRequired" }).max(30, { error: "codeRequired" }),
  name: z.string().trim().min(1, { error: "nameRequired" }).max(120),
  client: z.string().trim().min(1, { error: "clientRequired" }).max(120),
  targetMarginPct: marginSchema,
  pmId: z.string().min(1, { error: "pmRequired" }),
  phase: phaseDraftSchema.omit({ id: true }),
});

/** Suggested code: the next one of the year in the YYYY-NNN format (e.g. 2026-024). */
export function nextProjectCode(codes: string[], year: number): string {
  const numbers = codes
    .map((code) => code.match(/^(\d{4})-(\d{3})$/))
    .filter((m) => m !== null && Number(m[1]) === year)
    .map((m) => Number(m![2]));
  const next = Math.max(0, ...numbers) + 1;
  return `${year}-${String(next).padStart(3, "0")}`;
}

export type ProjectChanges = z.infer<typeof projectChangesSchema>;
export type NewProject = z.infer<typeof newProjectSchema>;
export type PhaseDraft = z.infer<typeof phaseDraftSchema>;
