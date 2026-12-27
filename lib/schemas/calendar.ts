import * as z from "zod";
import { isIsoDate } from "@/lib/dates";

// Schemas for Management › Calendar and absences, in the browser and on the server. The messages
// are translation keys (Management.calendar.errors.*).

export const calendarDaySchema = z
  .object({
    date: z.string().refine(isIsoDate, { error: "dateInvalid" }),
    name: z.string().trim().min(1, { error: "nameRequired" }).max(80, { error: "nameTooLong" }),
    type: z.enum(["MUNICIPAL", "COMPANY"]),
  })
  // A municipal holiday repeats every year: 29 February will not do.
  .refine((d) => !(d.type === "MUNICIPAL" && d.date.slice(5) === "02-29"), {
    error: "dateInvalid",
    path: ["date"],
  });

export const catalogNameSchema = z.object({
  name: z.string().trim().min(1, { error: "nameRequired" }).max(80, { error: "nameTooLong" }),
});

export type CalendarDayInput = z.infer<typeof calendarDaySchema>;
