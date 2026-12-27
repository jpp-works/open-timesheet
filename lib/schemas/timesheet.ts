import * as z from "zod";
import { isIsoDate } from "@/lib/dates";

// Schemas of the grid forms, used in the browser (React Hook Form) and on the server. The messages
// are translation keys (Timesheet.unlock.errors.*).

/** Request an unlock: days, phase and reason. */
export const unlockRequestSchema = z.object({
  phaseId: z.string().min(1, { error: "phaseRequired" }),
  dates: z.array(z.string().refine(isIsoDate)).min(1, { error: "daysRequired" }).max(7),
  reason: z
    .string()
    .trim()
    .min(1, { error: "reasonRequired" })
    .max(500, { error: "reasonTooLong" }),
});

export type UnlockRequestInput = z.infer<typeof unlockRequestSchema>;
