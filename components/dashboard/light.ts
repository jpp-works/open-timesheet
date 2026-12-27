import type { TrafficLight } from "@/lib/calc";

/** Colour of the traffic-light dot (DESIGN.md 10). Outside the client file, for the pages. */
export const LIGHT_DOT: Record<TrafficLight, string> = {
  green: "bg-success",
  amber: "bg-warning",
  red: "bg-destructive",
};
