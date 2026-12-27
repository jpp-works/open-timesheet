"use client";

import { useState } from "react";
import { Download, LoaderCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { showToast } from "@/components/shell/toaster";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

// "Exportar Excel" (Dashboard.dc.html): downloads from the read-only address /api/export, with the
// view, the PM, the order or the project, and the session language. While waiting, spinner and "A
// exportar…" at the same width (DESIGN.md 9.3).
export function ExportButton({ label, query }: { label: string; query: Record<string, string> }) {
  const t = useTranslations("Dashboard.export");
  const [pending, setPending] = useState(false);
  const href = `/api/export?${new URLSearchParams(query)}`;

  const download = async () => {
    setPending(true);
    try {
      const response = await fetch(href);
      if (!response.ok) throw new Error(String(response.status));
      const name =
        response.headers.get("content-disposition")?.match(/filename="([^"]+)"/)?.[1] ??
        "timesheet.xlsx";
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      showToast("error", t("errorTitle"), t("errorDescription"));
    } finally {
      setPending(false);
    }
  };

  return (
    <Button
      type="button"
      variant="outline"
      className="h-9 px-3.5"
      disabled={pending}
      aria-busy={pending}
      onClick={download}
    >
      <span className="grid">
        <span
          className={cn(
            "col-start-1 row-start-1 inline-flex items-center justify-center gap-2",
            pending && "invisible",
          )}
        >
          <Download aria-hidden className="size-4" strokeWidth={1.5} />
          {label}
        </span>
        <span
          aria-hidden={!pending}
          className={cn(
            "col-start-1 row-start-1 inline-flex items-center justify-center gap-2",
            !pending && "invisible",
          )}
        >
          <LoaderCircle aria-hidden className="size-4 animate-spin" strokeWidth={1.5} />
          {t("exporting")}
        </span>
      </span>
    </Button>
  );
}
