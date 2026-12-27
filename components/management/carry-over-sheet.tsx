"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { FormError, SubmitButton } from "@/components/auth/auth-card";
import { showToast } from "@/components/shell/toaster";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetBody,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useRouter } from "@/i18n/navigation";
import { MAX_CARRIED_OVER_DAYS } from "@/lib/calc";
import { cn } from "@/lib/utils";
import { carryOverVacationAction } from "@/server/actions/vacation-year";
import type { CarryOverRow, CarryOverView } from "@/server/data/vacation-year";

// Vacation year close: one row per person who was in the company the previous year, with what was
// left over and the field for the days to carry over. No prototype: follows the user panel.

const initial = (rows: CarryOverRow[]) =>
  Object.fromEntries(rows.map((r) => [r.memberId, String(r.saved ?? r.suggested)]));

/** A whole number from 0 to 60, or null. */
function parseDays(value: string) {
  const text = value.trim();
  if (!/^\d+$/.test(text)) return null;
  const days = Number(text);
  return days <= MAX_CARRIED_OVER_DAYS ? days : null;
}

export function CarryOverSheet({
  open,
  onOpenChange,
  view,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  view: CarryOverView;
}) {
  const t = useTranslations("Management.carryOver");
  const router = useRouter();
  const [values, setValues] = useState(() => initial(view.rows));
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const next = view.year + 1;
  const invalid = view.rows.filter((r) => parseDays(values[r.memberId] ?? "") === null);

  // On close, goes back to the saved or suggested values.
  const close = () => {
    setValues(initial(view.rows));
    setError(null);
    onOpenChange(false);
  };

  const onSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (invalid.length > 0) return;
    setError(null);
    startTransition(async () => {
      const result = await carryOverVacationAction({
        year: view.year,
        rows: view.rows.map((r) => ({
          memberId: r.memberId,
          days: parseDays(values[r.memberId])!,
        })),
      }).catch(() => null);
      if (!result?.ok) {
        const code = result && !result.ok ? result.error : "generic";
        return setError(t(`errors.${code}`, { max: MAX_CARRIED_OVER_DAYS }));
      }
      onOpenChange(false);
      showToast(
        "success",
        t("saved.title", { year: view.year }),
        t("saved.description", { count: result.people, next }),
      );
      router.refresh();
    });
  };

  return (
    <Sheet open={open} onOpenChange={(value) => (value ? onOpenChange(true) : close())}>
      <SheetContent closeLabel={t("close")} className="w-[680px]">
        <SheetHeader>
          <SheetTitle>{t("title", { year: view.year })}</SheetTitle>
          <SheetDescription>{t("description", { year: view.year, next })}</SheetDescription>
        </SheetHeader>

        <SheetBody>
          {view.carried && (
            <p className="rounded-md bg-status-tint p-3 text-xs">{t("already", { next })}</p>
          )}
          <form id="carry-over-form" onSubmit={onSubmit} noValidate>
            <table data-stack className="w-full border-collapse text-sm">
              <thead>
                <tr className="text-xs text-muted-foreground">
                  <th scope="col" className="pb-2 text-left font-medium">
                    {t("columns.name")}
                  </th>
                  <th scope="col" className="px-2 pb-2 text-right font-medium">
                    {t("columns.base")}
                  </th>
                  <th scope="col" className="px-2 pb-2 text-right font-medium">
                    {t("columns.taken")}
                  </th>
                  <th scope="col" className="px-2 pb-2 text-right font-medium">
                    {t("columns.pending")}
                  </th>
                  <th scope="col" className="px-2 pb-2 text-right font-medium">
                    {t("columns.left")}
                  </th>
                  <th scope="col" className="pb-2 pl-2 text-right font-medium">
                    {t("columns.carry", { next })}
                  </th>
                </tr>
              </thead>
              <tbody>
                {view.rows.map((row) => {
                  const value = values[row.memberId] ?? "";
                  const bad = parseDays(value) === null;
                  const changed =
                    row.leftoverAtClose !== null && row.leftoverAtClose !== row.leftoverDays;
                  const notes = [
                    row.pendingDays > 0 && t("warnings.pending", { year: view.year }),
                    row.firstYear && t("warnings.firstYear"),
                    changed && t("warnings.changed", { before: row.leftoverAtClose! }),
                  ].filter((note): note is string => Boolean(note));
                  const noteId = `carry-${row.memberId}-notes`;
                  return (
                    <tr key={row.memberId} className="border-t align-top">
                      <th scope="row" className="py-2.5 pr-2 text-left font-normal">
                        <div className="font-medium">{row.name}</div>
                        {notes.length > 0 && (
                          <ul id={noteId} className="mt-1 flex flex-col gap-0.5">
                            {notes.map((note) => (
                              <li key={note} className="text-xs text-warning">
                                {note}
                              </li>
                            ))}
                          </ul>
                        )}
                      </th>
                      <td
                        data-label={t("columns.base")}
                        className="px-2 py-2.5 text-right font-mono whitespace-nowrap tabular-nums"
                      >
                        {row.carriedOverDays > 0
                          ? `${row.baseDays} + ${row.carriedOverDays}`
                          : row.baseDays}
                      </td>
                      <td
                        data-label={t("columns.taken")}
                        className="px-2 py-2.5 text-right font-mono tabular-nums"
                      >
                        {row.approvedDays}
                      </td>
                      <td
                        data-label={t("columns.pending")}
                        className={cn(
                          "px-2 py-2.5 text-right font-mono tabular-nums",
                          row.pendingDays > 0 && "text-warning",
                        )}
                      >
                        {row.pendingDays}
                      </td>
                      <td
                        data-label={t("columns.left")}
                        className="px-2 py-2.5 text-right font-mono font-medium tabular-nums"
                      >
                        {row.leftoverDays}
                      </td>
                      <td
                        data-label={t("columns.carry", { next })}
                        className="py-1.5 pl-2 text-right"
                      >
                        <Input
                          inputMode="numeric"
                          aria-label={t("carryLabel", { name: row.name, next })}
                          aria-invalid={bad}
                          aria-describedby={notes.length > 0 ? noteId : undefined}
                          value={value}
                          onChange={(e) =>
                            setValues((current) => ({ ...current, [row.memberId]: e.target.value }))
                          }
                          className="ml-auto w-20 text-right max-md:ml-0 font-mono tabular-nums"
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {invalid.length > 0 && (
              <p role="alert" className="mt-3 text-xs text-destructive">
                {t("invalid", { max: MAX_CARRIED_OVER_DAYS })}
              </p>
            )}
            {error && (
              <div className="mt-3">
                <FormError>{error}</FormError>
              </div>
            )}
          </form>
        </SheetBody>

        <SheetFooter>
          <SheetClose asChild>
            <Button type="button" variant="ghost" className="h-10 px-3.5">
              {t("cancel")}
            </Button>
          </SheetClose>
          <SubmitButton
            form="carry-over-form"
            pending={pending}
            pendingLabel={t("saving")}
            disabled={pending || invalid.length > 0}
            className="h-10 w-auto px-4.5"
          >
            {t("save")}
          </SubmitButton>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
