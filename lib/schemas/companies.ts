import * as z from "zod";

// Developer panel › New company, in the browser and on the server. The messages are translation
// keys (Developer.create.errors.*).

export const newCompanySchema = z.object({
  companyName: z
    .string()
    .trim()
    .min(1, { error: "companyNameRequired" })
    .max(80, { error: "companyNameRequired" }),
  adminName: z
    .string()
    .trim()
    .min(1, { error: "adminNameRequired" })
    .max(80, { error: "adminNameRequired" }),
  adminEmail: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.email({ error: "emailInvalid" })),
});

export type NewCompany = z.infer<typeof newCompanySchema>;
