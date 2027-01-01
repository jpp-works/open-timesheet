import { cn } from "@/lib/utils";

// Client company logo (up to 32 px high, DESIGN.md 10). Until the admin uploads one (Phase 6),
// shows the company name in discreet text (decided on 30 Oct 2026).
// With tabs in the bar there is less room between lg and xl: a long name ends in "…" (the whole
// name is in the title).
export function CompanyMark({
  name,
  logoUrl,
  withTabs,
}: {
  name: string;
  logoUrl?: string | null;
  withTabs: boolean;
}) {
  const narrow = withTabs && "lg:max-xl:max-w-28";
  if (logoUrl) {
    const className = cn("h-8 w-auto max-w-40 object-contain", narrow);
    // eslint-disable-next-line @next/next/no-img-element -- file from the bucket, any size
    return <img src={logoUrl} alt={name} className={className} />;
  }
  return (
    <span
      className={cn("max-w-56 truncate text-sm text-muted-foreground", narrow)}
      title={name}
      data-testid="session-company"
    >
      {name}
    </span>
  );
}
