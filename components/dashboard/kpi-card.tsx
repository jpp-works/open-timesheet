import type { ReactNode } from "react";
import { CountUp } from "./data-motion";

// Dashboard KPI card (Dashboard.dc.html): label, large number and note. The prototypes' 28 px and
// 24 px are matched to the DESIGN.md scale: `display` in the overview and `h1` in the project view,
// in mono.
export function KpiCard({
  label,
  value,
  note,
  testId,
  size = "display",
}: {
  label: string;
  /** Already formatted text; the number counts up or enters with a cross-fade (DESIGN.md 9.5). */
  value: string | number;
  note?: ReactNode;
  testId?: string;
  size?: "display" | "h1";
}) {
  return (
    <div
      className="flex flex-col gap-2 rounded-lg border bg-card p-5 max-md:gap-1 max-md:p-3.5"
      data-testid={testId}
      role="group"
      aria-label={label}
    >
      <span className="text-muted-foreground max-md:text-sm">{label}</span>
      <span
        className={
          size === "display"
            ? "font-mono text-[32px] leading-[38px] font-semibold tabular-nums max-md:text-xl"
            : "font-mono text-2xl font-semibold tabular-nums max-md:text-xl"
        }
      >
        <CountUp key={String(value)} text={String(value)} />
      </span>
      {note && <span className="text-xs text-muted-foreground">{note}</span>}
    </div>
  );
}
