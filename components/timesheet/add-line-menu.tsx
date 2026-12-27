"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { LineTarget } from "@/server/data/timesheet";
import { lineLabel } from "./line-label";

export type LineOptions = { phases: LineTarget[]; internal: LineTarget[]; absences: LineTarget[] };

// "Adicionar projeto" (add project; Main.dc.html): three groups, each option with its name and the
// code or type below. Opens above the button; Esc closes.
export function AddLineMenu({
  options,
  disabled,
  onAdd,
}: {
  options: LineOptions;
  disabled: boolean;
  onAdd: (target: LineTarget) => void;
}) {
  const t = useTranslations("Timesheet");
  const [open, setOpen] = useState(false);
  const groups = (["phases", "internal", "absences"] as const)
    .map((key) => ({ key, items: options[key] }))
    .filter((group) => group.items.length > 0);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        data-tour="add-line"
        disabled={disabled}
        className="inline-flex h-9 items-center gap-1.5 max-md:h-10 rounded-md px-2.5 text-sm font-medium text-primary outline-none transition-colors duration-(--duration-fast) hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/30 disabled:text-muted-foreground disabled:opacity-60"
      >
        <Plus aria-hidden className="size-4" strokeWidth={1.5} />
        {t("addProject")}
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="start"
        className="max-h-[360px] w-[340px] max-w-(--radix-popover-content-available-width) gap-0.5 overflow-y-auto"
        aria-label={t("addProject")}
      >
        {groups.length === 0 && <p className="p-2 text-muted-foreground">{t("addEmpty")}</p>}
        {groups.map((group) => (
          <div key={group.key} role="group" aria-labelledby={`add-${group.key}`}>
            <div
              id={`add-${group.key}`}
              className="px-2 pt-2 pb-1 text-xs font-semibold text-muted-foreground"
            >
              {t(`groups.${group.key}`)}
            </div>
            {group.items.map((target) => {
              const label = lineLabel(target, t);
              return (
                <button
                  key={label.key}
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onAdd(target);
                  }}
                  className="flex w-full flex-col items-start rounded-md p-2 text-left font-medium outline-none transition-colors duration-(--duration-fast) hover:bg-accent focus-visible:bg-accent"
                >
                  <span>{label.title}</span>
                  <span className="text-xs font-normal text-muted-foreground">{label.sub}</span>
                </button>
              );
            })}
          </div>
        ))}
      </PopoverContent>
    </Popover>
  );
}
