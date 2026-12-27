import { describe, expect, it } from "vitest";
import type { DaysToExhaust } from "./forecast";
import { sortProjects, type OrderableProject } from "./order";
import type { TrafficLight } from "./traffic-light";

const project = (
  code: string,
  light: TrafficLight,
  consumption: number,
  days: DaysToExhaust,
  extra: Partial<OrderableProject> = {},
): OrderableProject => ({
  code,
  name: code,
  pmNames: [],
  figures: { light, consumption, daysToExhaust: days, valueCents: 0 },
  ...extra,
});

const exhausted: DaysToExhaust = { kind: "exhausted" };
const noPace: DaysToExhaust = { kind: "noPace" };
const inDays = (days: number): DaysToExhaust => ({ kind: "days", days });

const list = [
  project("A", "green", 0.59, inDays(36)),
  project("B", "red", 1.08, exhausted),
  project("C", "amber", 0.97, inDays(3)),
  project("D", "green", 0.1, noPace),
  project("E", "red", 1.12, exhausted),
];
const codes = (order: Parameters<typeof sortProjects>[1]) =>
  sortProjects(list, order).map((p) => p.code);

describe("sortProjects", () => {
  it("most critical: colour, then whichever runs out first, then usage", () => {
    expect(codes("critical")).toEqual(["E", "B", "C", "A", "D"]);
  });

  it("days until it runs out: used up first, no pace last", () => {
    expect(codes("days")).toEqual(["E", "B", "C", "A", "D"]);
  });

  it("budget used, from highest to lowest", () => {
    expect(codes("consumption")).toEqual(["E", "B", "C", "A", "D"]);
  });

  it("value, PM and name", () => {
    const named = [
      project("1", "green", 0, noPace, { name: "Óbidos", pmNames: ["Sofia"] }),
      project("2", "green", 0, noPace, { name: "Braga", pmNames: ["Pedro"] }),
    ];
    named[0]!.figures.valueCents = 100;
    expect(sortProjects(named, "value").map((p) => p.code)).toEqual(["1", "2"]);
    expect(sortProjects(named, "pm").map((p) => p.code)).toEqual(["2", "1"]);
    expect(sortProjects(named, "name").map((p) => p.code)).toEqual(["2", "1"]);
  });
});
