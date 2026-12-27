import type { Breadcrumb, ErrorEvent } from "@sentry/nextjs";
import { describe, expect, it } from "vitest";
import { scrubBreadcrumb, scrubEvent as scrubAny, scrubUrl } from "./sentry-scrub";

// The test events are written by hand, with only the fields that matter.
const scrubEvent = (event: object) => scrubAny(event as unknown as ErrorEvent);

// The password recovery token never goes to Sentry: it travels in the path of the email link and in
// the screen's ?token=.

const TOKEN = "Ab3dEf6hIj9kLm2nOp5qRs8t";

describe("token kept out of Sentry", () => {
  it("the password recovery token does not go to Sentry", () => {
    expect(
      scrubUrl(`https://elevensteps.works/api/auth/reset-password/${TOKEN}?callbackURL=%2Fpt`),
    ).toBe("https://elevensteps.works/api/auth/reset-password/[token]");
    expect(scrubUrl(`/pt/repor-password?token=${TOKEN}`)).toBe("/pt/repor-password");

    const event = scrubEvent({
      message: `Falhou /api/auth/reset-password/${TOKEN}`,
      transaction: `GET /api/auth/reset-password/${TOKEN}`,
      request: {
        url: `https://elevensteps.works/pt/repor-password?token=${TOKEN}`,
        query_string: `token=${TOKEN}`,
      },
      contexts: {
        nextjs: { request_path: `/api/auth/reset-password/${TOKEN}`, router_kind: "App Router" },
      },
      exception: {
        values: [{ type: "Error", value: `Falhou GET /pt/repor-password?token=${TOKEN}` }],
      },
      breadcrumbs: [
        {
          category: "navigation",
          data: { from: `/pt/repor-password?token=${TOKEN}`, to: "/pt/entrar" },
        },
        { category: "fetch", data: { url: `/api/auth/reset-password/${TOKEN}` } },
      ],
    });
    expect(JSON.stringify(event)).not.toContain(TOKEN);
    expect(event.request).not.toHaveProperty("query_string");

    const crumb = scrubBreadcrumb({
      category: "fetch",
      data: { url: `/pt/horas?token=${TOKEN}` },
    } as Breadcrumb);
    expect(JSON.stringify(crumb)).not.toContain(TOKEN);
  });

  it("a question mark in a sentence is not cut", () => {
    expect(scrubEvent({ message: "Tem a certeza? Sim." }).message).toBe("Tem a certeza? Sim.");
  });

  it("the rest of the error stays the same", () => {
    const event = scrubEvent({
      message: "Não foi possível gravar",
      transaction: "POST /pt/horas",
      level: "error",
      exception: { values: [{ type: "TypeError", value: "x is undefined" }] },
      request: { url: "https://elevensteps.works/pt/horas?semana=2026-W48" },
    });
    expect(event).toEqual({
      message: "Não foi possível gravar",
      transaction: "POST /pt/horas",
      level: "error",
      exception: { values: [{ type: "TypeError", value: "x is undefined" }] },
      request: { url: "https://elevensteps.works/pt/horas" },
    });
  });
});
