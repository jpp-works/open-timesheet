import { cn } from "@/lib/utils";

// Logo of the jpp.works apps: a `primary` square with a drawing (here, a timesheet with a tick) and
// the name in lower case. "auth": sign-in screens (32 px, name at 24 px). "bar": top bar (28 px).

export function AppLogo({ name, size = "bar" }: { name: string; size?: "auth" | "bar" }) {
  const auth = size === "auth";
  return (
    <span className="inline-flex shrink-0 items-center gap-3">
      <span
        aria-hidden
        className={cn(
          "inline-flex shrink-0 items-center justify-center rounded-logo bg-primary text-primary-foreground",
          auth ? "size-8" : "size-7",
        )}
      >
        <svg
          width={auth ? 20 : 18}
          height={auth ? 20 : 18}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <rect x="3.5" y="3.5" width="17" height="17" rx="2.5" />
          <path d="M3.5 9h17M8.5 14.5l2.5 2.5 4.5-4.5" />
        </svg>
      </span>
      {/* Lower case only to the eye: the name in emails and in the page title stays "Timesheet". */}
      <span
        className={cn(
          "font-semibold tracking-[-0.01em] lowercase",
          auth ? "text-2xl" : "text-base",
        )}
      >
        {name}
      </span>
    </span>
  );
}
