import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import en from "@/messages/en.json";
import pt from "@/messages/pt.json";
import type { NotificationView } from "@/server/data/notifications";
import { notificationItems } from "./notification-items";

// Bell texts for the vacation unlock.

const NOW = new Date("2026-12-03T14:00:00Z");
const view = (fields: Partial<NotificationView>): NotificationView => ({
  id: "n1",
  type: "VACATION_UNLOCK_REQUESTED",
  createdAt: new Date("2026-12-03T10:00:00Z"),
  unread: true,
  by: "Marta Silva",
  from: "2026-12-28",
  to: "2026-12-29",
  monday: "2026-12-28",
  ...fields,
});
const items = (views: NotificationView[], locale: "pt" | "en" = "pt") =>
  notificationItems(
    views,
    createTranslator({
      locale,
      messages: locale === "pt" ? pt : en,
      namespace: "Shell.notifications",
    }),
    locale,
    NOW,
  );

describe("bell texts: vacation unlock", () => {
  it("the request opens Approvals; the decisions open the grid on that day's week", () => {
    const [request, approved, rejected, direct] = items([
      view({}),
      view({ type: "VACATION_UNLOCK_DECIDED", by: "Carlos Mendes", decision: "APPROVED" }),
      view({
        type: "VACATION_UNLOCK_DECIDED",
        by: "Carlos Mendes",
        decision: "REJECTED",
        note: "Fecho de ano",
      }),
      view({
        type: "VACATION_UNLOCKED",
        by: "Carlos Mendes",
        from: "2026-12-23",
        to: "2026-12-23",
        monday: "2026-12-21",
        note: "Dia da empresa",
      }),
    ]);
    expect(request.title).toMatch(/^Marta Silva pediu o desbloqueio de férias: 28/);
    expect(request.href).toEqual({ pathname: "/aprovacoes" });
    expect(approved.title).toMatch(/^Desbloqueio de férias de 28 .* aprovado por Carlos Mendes$/);
    expect(rejected.title).toMatch(/recusado por Carlos Mendes$/);
    expect(rejected.note).toBe("Fecho de ano");
    expect(direct.title).toMatch(/^Férias de 23 .* desbloqueadas por Carlos Mendes$/);
    expect(direct.note).toBe("Dia da empresa");
    expect(direct.href).toEqual({ pathname: "/horas", query: { semana: "2026-W52" } });
  });

  it("translates into English", () => {
    const [request, direct] = items(
      [view({}), view({ type: "VACATION_UNLOCKED", by: "Carlos Mendes" })],
      "en",
    );
    expect(request.title).toMatch(/^Marta Silva requested to unlock time off: /);
    expect(direct.title).toMatch(/ unlocked by Carlos Mendes$/);
  });
});
