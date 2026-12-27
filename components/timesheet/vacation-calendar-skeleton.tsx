import { Skeleton } from "@/components/ui/skeleton";

/** The shape of the vacation calendar (header and months) while it loads. */
export function VacationCalendarSkeleton() {
  return (
    <div className="rounded-lg border bg-card" aria-hidden>
      <div className="flex items-center gap-2 px-6 py-5 max-md:px-4">
        <Skeleton className="size-9" />
        <div className="flex flex-col gap-1">
          <Skeleton className="h-[26px] w-32 rounded-sm" />
          <Skeleton className="h-4 w-48 rounded-sm" />
        </div>
        <Skeleton className="size-9" />
      </div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(184px,1fr))] gap-6 px-6 pb-6 max-md:px-4">
        {Array.from({ length: 12 }, (_, i) => (
          <Skeleton key={i} className="h-[190px]" />
        ))}
      </div>
    </div>
  );
}
