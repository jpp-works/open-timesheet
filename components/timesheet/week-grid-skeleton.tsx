import { Skeleton } from "@/components/ui/skeleton";

/** The shape of the grid (header, 3 rows and totals) while the week loads. */
export function WeekGridSkeleton() {
  return (
    <div className="rounded-lg border bg-card" aria-hidden>
      <div className="flex items-center justify-between gap-4 px-6 py-5 max-md:px-4">
        <div className="flex items-center gap-2">
          <Skeleton className="size-9" />
          <div className="flex flex-col gap-1">
            <Skeleton className="h-[26px] w-28 rounded-sm" />
            <Skeleton className="h-4 w-40 rounded-sm" />
          </div>
          <Skeleton className="size-9" />
        </div>
        <Skeleton className="h-10 w-40" />
      </div>
      <div className="flex flex-col gap-4 px-6 pb-6 max-md:px-4">
        <Skeleton className="h-9 w-full" />
        {Array.from({ length: 3 }, (_, i) => (
          <Skeleton key={i} className="h-11 w-full" />
        ))}
        <Skeleton className="h-6 w-full" />
      </div>
    </div>
  );
}
