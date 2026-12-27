import { Skeleton } from "@/components/ui/skeleton";

// Project view skeleton (DESIGN.md 9): title, five KPIs, chart, phases and team.
export function ProjectSkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-hidden>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <Skeleton className="h-5 w-36 rounded-sm" />
        <Skeleton className="h-10 w-[320px] max-w-full rounded-lg" />
      </div>
      <div className="flex flex-col gap-1">
        <Skeleton className="h-8 w-72 max-w-full rounded-sm" />
        <Skeleton className="h-5 w-[480px] max-w-full rounded-sm" />
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(190px,1fr))] gap-4 max-md:grid-cols-2 max-md:gap-2">
        {Array.from({ length: 5 }, (_, i) => (
          <Skeleton key={i} className="h-[118px] rounded-lg" />
        ))}
      </div>
      <Skeleton className="h-[320px] rounded-lg" />
      {[3, 4].map((rows) => (
        <div key={rows} className="rounded-lg border bg-card">
          <div className="px-6 py-5 max-md:px-4">
            <Skeleton className="h-6 w-24 rounded-sm" />
          </div>
          {Array.from({ length: rows }, (_, i) => (
            <div key={i} className="border-t px-6 py-4 max-md:px-4">
              <Skeleton className="h-5 w-full rounded-sm" />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
