import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import en from "./en.json";
import pt from "./pt.json";

function keys(obj: object, prefix = ""): string[] {
  return Object.entries(obj).flatMap(([key, value]) =>
    typeof value === "object" && value !== null
      ? keys(value, `${prefix}${key}.`)
      : [`${prefix}${key}`],
  );
}

describe("translations", () => {
  it("pt.json and en.json have exactly the same keys", () => {
    expect(keys(en).sort()).toEqual(keys(pt).sort());
  });

  it("no text is empty", () => {
    const empty = [pt, en].flatMap((messages) =>
      keys(messages).filter((path) => {
        const value = path
          .split(".")
          .reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], messages);
        return typeof value !== "string" || value.trim() === "";
      }),
    );
    expect(empty).toEqual([]);
  });
});

describe("plurals in Portuguese", () => {
  // Intl's "pt" treats zero as singular ("0 convite pendente"); in pt-PT it is plural. Every
  // message with a plural has the =0 case (6 Nov 2026 trial).
  const t = createTranslator({ locale: "pt", messages: pt });

  it("zero takes the plural and one the singular", () => {
    expect(t("Developer.invites", { count: 0 })).toBe("0 convites pendentes");
    expect(t("Developer.invites", { count: 1 })).toBe("1 convite pendente");
    expect(t("Management.projects.teamCount", { count: 0 })).toBe("0 pessoas");
    expect(t("Dashboard.kpi.exceeded", { count: 1 })).toBe("1 excedido");
    expect(t("Dashboard.kpi.exceeded", { count: 2 })).toBe("2 excedidos");
  });

  it("no message with a plural is missing the zero case", () => {
    const missing = keys(pt).filter((path) => {
      const value = path
        .split(".")
        .reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], pt) as string;
      return /plural,/.test(value) && !/plural, =0/.test(value);
    });
    expect(missing).toEqual([]);
  });
});
