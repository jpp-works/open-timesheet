// Client company logo (up to 32 px high, DESIGN.md 10). Until the admin uploads one (Phase 6),
// shows the company name in discreet text (decided on 30 Oct 2026).
// Between lg and xl the bar is tighter: a long name ends in "…" (the whole name is in the title).
export function CompanyMark({ name, logoUrl }: { name: string; logoUrl?: string | null }) {
  if (logoUrl) {
    // eslint-disable-next-line @next/next/no-img-element -- file from the bucket, any size
    return (
      <img
        src={logoUrl}
        alt={name}
        className="h-8 w-auto max-w-40 object-contain lg:max-xl:max-w-28"
      />
    );
  }
  return (
    <span
      className="max-w-56 truncate text-sm text-muted-foreground lg:max-xl:max-w-28"
      title={name}
      data-testid="session-company"
    >
      {name}
    </span>
  );
}
