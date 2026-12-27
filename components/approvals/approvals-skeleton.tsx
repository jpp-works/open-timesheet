import { Skeleton } from "@/components/ui/skeleton";

/** The shape of Approvals (title, tabs and two cards) while they load. */
export function ApprovalsSkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-hidden>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <Skeleton className="h-8 w-44 rounded-sm" />
          <Skeleton className="h-5 w-80 max-w-full rounded-sm" />
        </div>
        <Skeleton className="h-[42px] w-72 rounded-lg" />
      </div>
      {Array.from({ length: 2 }, (_, i) => (
        <Skeleton key={i} className="h-56 w-full rounded-lg" />
      ))}
    </div>
  );
}
