import type { LineTarget } from "@/server/data/timesheet";

type Translate = (key: "internal" | "absence") => string;

/**
 * Name and subtitle of a line: "Ponte pedonal do Freixo" / "2026-014 · Projeto de execução"; and
 * the full name for screen readers ("Ponte pedonal do Freixo · Projeto de execução").
 */
export function lineLabel(target: LineTarget, t: Translate) {
  if (target.kind === "phase") {
    return {
      key: `phase:${target.phaseId}`,
      title: target.projectName,
      sub: `${target.projectCode} · ${target.phaseName}`,
      // Name for screen readers: with the phase, to tell apart two phases of the same project in
      // the same week (6 Nov 2026 trial).
      name: `${target.projectName} · ${target.phaseName}`,
    };
  }
  return target.kind === "internal"
    ? {
        key: `internal:${target.internalActivityId}`,
        title: target.name,
        sub: t("internal"),
        name: target.name,
      }
    : {
        key: `absence:${target.absenceTypeId}`,
        title: target.name,
        sub: t("absence"),
        name: target.name,
      };
}
