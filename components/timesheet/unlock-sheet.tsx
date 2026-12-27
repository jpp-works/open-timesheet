"use client";

import { useState, useTransition } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { Controller, useForm } from "react-hook-form";
import { FormError, SubmitButton } from "@/components/auth/auth-card";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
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
import { Textarea } from "@/components/ui/textarea";
import type { IsoDate } from "@/lib/dates";
import { unlockRequestSchema, type UnlockRequestInput } from "@/lib/schemas/timesheet";
import { requestUnlockAction, type UnlockResult } from "@/server/actions/timesheet";

type Option = { value: string; label: string; sub?: string };

// Request an unlock (docs/SPECIFICATION.md, "Hour recording rules"): the days, the phase involved
// and the reason, in a side panel like the ones in Management. The days must be consecutive: the
// unlock frees the whole days of a period.
export function UnlockSheet({
  open,
  onOpenChange,
  monday,
  days,
  phases,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  monday: IsoDate;
  /** Days that can be requested, in order (working and closed). */
  days: (Option & { value: IsoDate })[];
  phases: Option[];
  onDone: (result: Extract<UnlockResult, { ok: true }>) => void;
}) {
  const t = useTranslations("Timesheet.unlock");
  const [serverError, setServerError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const empty: UnlockRequestInput = {
    phaseId: phases.length === 1 ? phases[0].value : "",
    dates: [],
    reason: "",
  };
  const form = useForm<UnlockRequestInput>({
    resolver: zodResolver(unlockRequestSchema),
    defaultValues: empty,
  });
  const { errors } = form.formState;

  const setOpen = (next: boolean) => {
    if (!next) {
      form.reset(empty);
      setServerError(null);
    }
    onOpenChange(next);
  };

  const onSubmit = form.handleSubmit((values) => {
    // Consecutive days: with no unselected day between the first and the last.
    const indexes = days.flatMap((d, i) => (values.dates.includes(d.value) ? [i] : []));
    if (indexes.at(-1)! - indexes[0] !== indexes.length - 1) {
      form.setError("dates", { message: "notContiguous" });
      return;
    }
    setServerError(null);
    startTransition(async () => {
      const result = await requestUnlockAction({ ...values, monday }).catch(() => null);
      if (!result) return setServerError("generic");
      if (!result.ok) return setServerError(result.error);
      setOpen(false);
      onDone(result);
    });
  });

  const fieldError = (name: keyof UnlockRequestInput) => {
    const message = errors[name]?.message;
    return message ? t(`errors.${message}` as "errors.generic") : null;
  };

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent closeLabel={t("close")}>
        <SheetHeader>
          <SheetTitle>{t("title")}</SheetTitle>
          <SheetDescription>{t("description")}</SheetDescription>
        </SheetHeader>

        <SheetBody>
          <form id="unlock-request" onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2 text-sm font-medium">{t("days")}</legend>
              <Controller
                control={form.control}
                name="dates"
                render={({ field }) => (
                  <div className="flex flex-col gap-2" aria-describedby="unlock-days-error">
                    {days.map((day) => (
                      <label key={day.value} className="flex items-center gap-2.5 text-sm">
                        <Checkbox
                          checked={field.value.includes(day.value)}
                          onCheckedChange={(checked) =>
                            field.onChange(
                              checked
                                ? [...field.value, day.value].sort()
                                : field.value.filter((d) => d !== day.value),
                            )
                          }
                        />
                        {day.label}
                      </label>
                    ))}
                  </div>
                )}
              />
              {fieldError("dates") && (
                <span id="unlock-days-error" className="text-xs text-destructive">
                  {fieldError("dates")}
                </span>
              )}
            </fieldset>

            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2 text-sm font-medium">{t("phase")}</legend>
              <Controller
                control={form.control}
                name="phaseId"
                render={({ field }) => (
                  <RadioGroup
                    value={field.value}
                    onValueChange={field.onChange}
                    aria-describedby="unlock-phase-error"
                  >
                    {phases.map((phase) => (
                      <label key={phase.value} className="flex items-start gap-2.5 text-sm">
                        <RadioGroupItem value={phase.value} className="mt-0.5" />
                        <span>
                          <span className="block font-medium">{phase.label}</span>
                          {phase.sub && (
                            <span className="block text-xs text-muted-foreground">{phase.sub}</span>
                          )}
                        </span>
                      </label>
                    ))}
                  </RadioGroup>
                )}
              />
              {fieldError("phaseId") && (
                <span id="unlock-phase-error" className="text-xs text-destructive">
                  {fieldError("phaseId")}
                </span>
              )}
            </fieldset>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="unlock-reason">{t("reason")}</Label>
              <Textarea
                id="unlock-reason"
                placeholder={t("reasonPlaceholder")}
                aria-invalid={Boolean(errors.reason)}
                aria-describedby={errors.reason ? "unlock-reason-error" : undefined}
                {...form.register("reason")}
              />
              {fieldError("reason") && (
                <span id="unlock-reason-error" className="text-xs text-destructive">
                  {fieldError("reason")}
                </span>
              )}
            </div>

            {serverError && <FormError>{t(`errors.${serverError}` as "errors.generic")}</FormError>}
          </form>
        </SheetBody>

        <SheetFooter>
          <SheetClose asChild>
            <Button type="button" variant="ghost" className="h-10 px-3.5">
              {t("cancel")}
            </Button>
          </SheetClose>
          <SubmitButton
            form="unlock-request"
            pending={pending}
            pendingLabel={t("submitting")}
            className="h-10 w-auto px-4.5"
          >
            {t("submit")}
          </SubmitButton>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
