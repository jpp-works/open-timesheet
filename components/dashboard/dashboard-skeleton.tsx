import { Skeleton } from "@/components/ui/skeleton";

// Overview skeleton (DESIGN.md 9): the exact shape of the title, the four KPIs and the project
// table, so the page does not jump when the data arrives.
export function DashboardSkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-hidden>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <Skeleton className="h-8 w-40 rounded-sm" />
          <Skeleton className="h-5 w-72 max-w-full rounded-sm" />
        </div>
        <Skeleton className="h-10 w-[320px] max-w-full rounded-lg" />
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-4 max-md:grid-cols-2 max-md:gap-2">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-[132px] rounded-lg" />
        ))}
      </div>
      <div className="rounded-lg border bg-card">
        <div className="flex items-center justify-between px-6 py-5 max-md:px-4">
          <Skeleton className="h-6 w-24 rounded-sm" />
          <Skeleton className="h-9 w-64 rounded-md" />
        </div>
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="flex items-center gap-6 border-t px-6 py-4 max-md:px-4">
            <Skeleton className="h-9 flex-1 rounded-sm" />
            <Skeleton className="h-5 w-[45%] rounded-sm" />
          </div>
        ))}
      </div>
    </div>
  );
}
