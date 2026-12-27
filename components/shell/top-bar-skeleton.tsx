import { Skeleton } from "@/components/ui/skeleton";
import { AppBrand, TopBar } from "./top-bar";

/**
 * While the session loads: the bar already has its final shape (app logo visible, blocks in place
 * of the tabs and the avatar), so nothing jumps when the data arrives.
 */
export function TopBarSkeleton({ appName }: { appName: string }) {
  return (
    <TopBar
      start={
        <>
          <AppBrand name={appName} />
          <Skeleton className="h-5 w-40 rounded-sm" />
        </>
      }
      end={
        <>
          <Skeleton className="size-10" />
          <Skeleton className="size-8 rounded-full" />
        </>
      }
    />
  );
}
