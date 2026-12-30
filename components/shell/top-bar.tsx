import { cn } from "@/lib/utils";

// Shared top bar (Main.dc.html and Aprovacoes.dc.html): 64 px, card background, bottom outline.
// Brand and tabs on the left; bell and avatar on the right. Built once and used in every area;
// never moves when switching screens (DESIGN.md 9.2).
export function TopBar({
  start,
  end,
  className,
}: {
  start: React.ReactNode;
  end?: React.ReactNode;
  className?: string;
}) {
  return (
    <header
      className={cn(
        "relative z-20 flex min-h-16 flex-wrap items-center justify-between gap-4 border-b bg-card px-(--page-margin) py-3 max-md:min-h-14 max-md:gap-x-2 max-md:py-2",
        className,
      )}
    >
      {/* On phones the tabs leave this line: they sit at the bottom of the screen (MainNav). */}
      <div className="flex min-w-0 flex-wrap items-center gap-x-6 gap-y-2 max-lg:gap-x-4">
        {start}
      </div>
      {/* ml-auto: when narrow, the bar breaks into two lines and the bell and avatar stay on
          the right. */}
      {end && <div className="ml-auto flex items-center gap-2">{end}</div>}
    </header>
  );
}
