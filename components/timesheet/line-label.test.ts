import { describe, expect, it } from "vitest";
import { lineLabel } from "./line-label";

const t = ((key: string) => key) as Parameters<typeof lineLabel>[1];
const phase = (phaseId: string, phaseName: string) =>
  ({
    kind: "phase",
    phaseId,
    projectCode: "ENS-001",
    projectName: "Moradia Foz",
    phaseName,
  }) as const;

describe("name of a grid line", () => {
  // 6 Nov 2026 trial: both phases gave "Moradia Foz, Ter 6, horas" and a screen reader could not
  // tell them apart.
  it("two phases of the same project have different names", () => {
    const study = lineLabel(phase("p1", "Estudo prévio"), t);
    const licensing = lineLabel(phase("p2", "Licenciamento"), t);
    expect(study.name).toBe("Moradia Foz · Estudo prévio");
    expect(licensing.name).toBe("Moradia Foz · Licenciamento");
    expect(study.title).toBe(licensing.title);
  });

  it("activities and absences keep their own name", () => {
    expect(lineLabel({ kind: "internal", internalActivityId: "a", name: "Formação" }, t).name).toBe(
      "Formação",
    );
    expect(lineLabel({ kind: "absence", absenceTypeId: "b", name: "Doença" }, t).name).toBe(
      "Doença",
    );
  });
});
