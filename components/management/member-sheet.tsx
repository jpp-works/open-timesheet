"use client";

import { useState, useTransition } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useLocale, useTranslations } from "next-intl";
import { Controller, useForm, useWatch } from "react-hook-form";
import { FormError, SubmitButton } from "@/components/auth/auth-card";
import { showToast } from "@/components/shell/toaster";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetBody,
  SheetClose,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { useRouter } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { parseHours } from "@/lib/calc";
import { addDays, mondayOf, type IsoDate } from "@/lib/dates";
import { firstName } from "@/lib/flash";
import { formatHours } from "@/lib/format/hours";
import { formatMoney } from "@/lib/format/money";
import { MAX_WEEKLY_HOURS, memberSchema, type MemberInput } from "@/lib/schemas/members";
import {
  anonymizeMemberAction,
  resetMemberPasswordAction,
  saveMemberAction,
} from "@/server/actions/members";
import type { MemberRow } from "@/server/data/members";

// User panel (Gestao.dc.html): create (with an email invitation) or edit. Same Zod schema in the
// browser and on the server. Reset password, deactivate and anonymise are in 3b.

const decimal = (tenths: number, locale: AppLocale) => formatHours(tenths, locale);

function formFor(member: MemberRow | null, today: IsoDate, locale: AppLocale): MemberInput {
  const nextMonday = addDays(mondayOf(today), 7);
  if (!member) {
    return {
      name: "",
      email: "",
      jobTitle: "",
      access: "USER",
      vacationBaseDays: "22",
      carriedOverDays: "0",
      weeklyHours: "",
      // A new person may already have past weeks to record: part-time counts, by default, from this
      // week's Monday.
      weeklyFrom: mondayOf(today),
      baseRate: "",
      active: true,
    };
  }
  return {
    name: member.name,
    email: member.email,
    jobTitle: member.jobTitle,
    access: member.access,
    vacationBaseDays: String(member.vacationBaseDays),
    carriedOverDays: String(member.carriedOverDays),
    weeklyHours: member.ownWeeklyTenths === null ? "" : decimal(member.ownWeeklyTenths, locale),
    weeklyFrom: nextMonday,
    baseRate: formatMoney(member.baseRateCents, "pt").replace(/[^\d,]/g, ""),
    active: member.status !== "INACTIVE",
  };
}

export function MemberSheet({
  open,
  onOpenChange,
  member,
  today,
  companyWeeklyTenths,
  anonymizedCount,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** null: new user. */
  member: MemberRow | null;
  today: IsoDate;
  companyWeeklyTenths: number;
  /** How many people have already been anonymised (for the next "Ex-colaborador N"). */
  anonymizedCount: number;
}) {
  const t = useTranslations("Management.member");
  const users = useTranslations("Management.users");
  const locale = useLocale() as AppLocale;
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const form = useForm<MemberInput>({
    resolver: zodResolver(memberSchema),
    values: formFor(member, today, locale),
  });
  // `values` only resets the form when the data changes; one "New user" after another has the same
  // (empty) data and kept what had been typed before. On close, goes back to the saved data (6 Nov
  // 2026 trial).
  const close = () => {
    setServerError(null);
    form.reset(formFor(member, today, locale));
    onOpenChange(false);
  };
  const { errors } = form.formState;
  const [access, weeklyHours] = useWatch({
    control: form.control,
    name: ["access", "weeklyHours"],
  });
  const isNew = member === null;
  const weekly = parseHours(weeklyHours, MAX_WEEKLY_HOURS);
  const fieldError = (name: keyof MemberInput) => {
    const message = errors[name]?.message;
    return message ? t(`errors.${message}` as "errors.generic") : null;
  };

  const onSubmit = form.handleSubmit((values) => {
    setServerError(null);
    startTransition(async () => {
      const dirty = form.formState.dirtyFields;
      const result = await saveMemberAction({
        ...values,
        ...(member && { id: member.id }),
        scheduleTouched: Boolean(dirty.weeklyHours || dirty.weeklyFrom),
        carriedTouched: Boolean(dirty.carriedOverDays),
      }).catch(() => null);
      if (!result) return setServerError("generic");
      if (!result.ok) return setServerError(result.error);
      close();
      if (isNew) {
        showToast(
          "success",
          t("invited.title"),
          t("invited.description", { name: firstName(values.name) }),
        );
      } else {
        showToast("success", t("updated.title"), t("updated.description", { name: values.name }));
      }
      router.refresh();
    });
  });

  const field = (
    name: "name" | "email" | "jobTitle",
    label: string,
    extra: React.ComponentProps<typeof Input> = {},
  ) => (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={`member-${name}`}>{label}</Label>
      <Input
        id={`member-${name}`}
        autoComplete="off"
        aria-invalid={Boolean(errors[name])}
        {...extra}
        {...form.register(name)}
      />
      {fieldError(name) && <span className="text-xs text-destructive">{fieldError(name)}</span>}
    </div>
  );

  return (
    <Sheet open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      <SheetContent closeLabel={t("close")}>
        <SheetHeader>
          <SheetTitle>{isNew ? t("newTitle") : t("editTitle")}</SheetTitle>
        </SheetHeader>

        <SheetBody>
          <form id="member-form" onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
            {isNew && <p className="rounded-md bg-status-tint p-3 text-xs">{t("invitedNote")}</p>}
            {field("name", t("name"))}
            {field("email", t("email"), { type: "email" })}
            {field("jobTitle", t("jobTitle"), { placeholder: t("jobTitlePlaceholder") })}

            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <Label id="member-access-label">{t("access")}</Label>
                <Controller
                  control={form.control}
                  name="access"
                  render={({ field: f }) => (
                    <Select value={f.value} onValueChange={f.onChange}>
                      <SelectTrigger aria-labelledby="member-access-label" className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {(["USER", "PM", "ADMIN"] as const).map((value) => (
                          <SelectItem key={value} value={value}>
                            {users(`accessLabels.${value}`)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="member-vacation">{t("vacationDays")}</Label>
                <Input
                  id="member-vacation"
                  inputMode="numeric"
                  className="text-right font-mono tabular-nums"
                  aria-invalid={Boolean(errors.vacationBaseDays)}
                  {...form.register("vacationBaseDays")}
                />
              </div>
            </div>
            {(fieldError("vacationBaseDays") || fieldError("carriedOverDays")) && (
              <span className="text-xs text-destructive">
                {fieldError("vacationBaseDays") ?? fieldError("carriedOverDays")}
              </span>
            )}
            {!isNew && (
              <div className="flex items-center justify-between gap-3">
                <Label htmlFor="member-carried">
                  {t("carriedOver", { year: Number(today.slice(0, 4)) - 1 })}
                </Label>
                <Input
                  id="member-carried"
                  inputMode="numeric"
                  className="w-24 text-right font-mono tabular-nums"
                  aria-invalid={Boolean(errors.carriedOverDays)}
                  {...form.register("carriedOverDays")}
                />
              </div>
            )}

            {member && member.pmProjects > 0 && access === "USER" && (
              <p className="text-xs text-warning">{t("pmBlock", { count: member.pmProjects })}</p>
            )}

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="member-weekly">{t("weeklyHours")}</Label>
              <span className="flex items-center gap-2">
                <Input
                  id="member-weekly"
                  inputMode="decimal"
                  placeholder={decimal(companyWeeklyTenths, locale)}
                  className="w-[120px] text-right font-mono tabular-nums"
                  aria-invalid={Boolean(errors.weeklyHours)}
                  {...form.register("weeklyHours")}
                />
                <span className="text-sm text-muted-foreground">
                  {weeklyHours.trim() !== "" && weekly.ok && weekly.tenths > 0
                    ? t("weeklyOwn", { daily: decimal(Math.round(weekly.tenths / 5), locale) })
                    : t("weeklyCompany")}
                </span>
              </span>
              {fieldError("weeklyHours") && (
                <span className="text-xs text-destructive">{fieldError("weeklyHours")}</span>
              )}
              <span className="text-xs text-muted-foreground">
                {t("weeklyHelp", { hours: decimal(companyWeeklyTenths, locale) })}
              </span>
            </div>
            {(!isNew || weeklyHours.trim() !== "") && (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="member-weekly-from">{t("weeklyFrom")}</Label>
                <Input
                  id="member-weekly-from"
                  type="date"
                  step={7}
                  className="w-44 font-mono tabular-nums"
                  aria-invalid={Boolean(errors.weeklyFrom)}
                  {...form.register("weeklyFrom")}
                />
                {fieldError("weeklyFrom") && (
                  <span className="text-xs text-destructive">{fieldError("weeklyFrom")}</span>
                )}
                <span className="text-xs text-muted-foreground">{t("weeklyFromHelp")}</span>
              </div>
            )}

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="member-rate">{t("baseRate")}</Label>
              <span className="flex items-center gap-2">
                <Input
                  id="member-rate"
                  inputMode="decimal"
                  className="w-[120px] text-right font-mono tabular-nums"
                  aria-invalid={Boolean(errors.baseRate)}
                  {...form.register("baseRate")}
                />
                <span className="text-sm text-muted-foreground">{t("baseRateUnit")}</span>
              </span>
              {fieldError("baseRate") && (
                <span className="text-xs text-destructive">{fieldError("baseRate")}</span>
              )}
              <span className="text-xs text-muted-foreground">{t("baseRateHelp")}</span>
            </div>

            {member && (
              <>
                <div className="flex items-center justify-between gap-4 border-t pt-4">
                  <div>
                    <div id="member-active-label" className="font-medium">
                      {t("active")}
                    </div>
                    <div className="text-xs text-muted-foreground">{t("activeHelp")}</div>
                  </div>
                  <Controller
                    control={form.control}
                    name="active"
                    render={({ field: f }) => (
                      <Switch
                        aria-labelledby="member-active-label"
                        checked={f.value}
                        onCheckedChange={f.onChange}
                      />
                    )}
                  />
                </div>
                <div className="flex flex-col gap-2 border-t pt-4">
                  <div className="font-medium">{t("phases")}</div>
                  {member.phases.length === 0 && (
                    <div className="text-xs text-muted-foreground">{t("noPhases")}</div>
                  )}
                  {member.phases.map((phase) => (
                    <div
                      key={`${phase.projectCode}-${phase.phaseName}`}
                      className="flex items-start justify-between gap-3 text-sm"
                    >
                      <div>
                        <div>{phase.projectName}</div>
                        <div className="text-xs text-muted-foreground">
                          {phase.phaseName} · {phase.active ? t("phaseActive") : t("phaseClosed")}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="font-mono font-medium tabular-nums">
                          {users("perHour", { value: formatMoney(phase.rateCents, locale) })}
                        </div>
                        {phase.rateCents !== member.baseRateCents && (
                          <div className="text-xs text-muted-foreground">{t("rateDiff")}</div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}

            {serverError && <FormError>{t(`errors.${serverError}` as "errors.generic")}</FormError>}
          </form>
          {member && (
            <AnonymizeBlock
              member={member}
              label={`Ex-colaborador ${anonymizedCount + 1}`}
              onDone={close}
            />
          )}
        </SheetBody>

        <SheetFooter className="justify-between">
          <div>
            {member && (member.status === "ACTIVE" || member.status === "INVITED") && (
              <ResetPasswordButton member={member} />
            )}
          </div>
          <div className="ml-auto flex gap-2">
            <SheetClose asChild>
              <Button type="button" variant="ghost" className="h-10 px-3.5">
                {t("cancel")}
              </Button>
            </SheetClose>
            <SubmitButton
              form="member-form"
              pending={pending}
              pendingLabel={t("saving")}
              className="h-10 w-auto px-4.5"
            >
              {isNew ? t("create") : t("save")}
            </SubmitButton>
          </div>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

function ResetPasswordButton({ member }: { member: MemberRow }) {
  const t = useTranslations("Management.member");
  const [pending, startTransition] = useTransition();
  return (
    <Button
      type="button"
      variant="outline"
      className="h-10 px-3.5"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const result = await resetMemberPasswordAction({ id: member.id }).catch(() => null);
          if (!result?.ok) {
            const error = result && !result.ok ? result.error : "generic";
            showToast("error", t("errors.generic"), t(`errors.${error}` as "errors.generic"));
            return;
          }
          showToast(
            "info",
            t("reset.title"),
            t("reset.description", { name: firstName(member.name) }),
          );
        })
      }
    >
      {pending ? t("resetting") : t("resetPassword")}
    </Button>
  );
}

/** Anonymise (GDPR): only with the account deactivated, and with the name typed as confirmation. */
function AnonymizeBlock({
  member,
  label,
  onDone,
}: {
  member: MemberRow;
  label: string;
  onDone: () => void;
}) {
  const t = useTranslations("Management.member");
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (member.status !== "INACTIVE") {
    return <p className="mt-4 text-xs text-muted-foreground">{t("anonHint")}</p>;
  }
  return (
    <div className="mt-4 flex flex-col gap-3 rounded-md border border-destructive/40 p-3">
      <div>
        <div className="font-medium">{t("anonTitle")}</div>
        <div className="text-xs text-muted-foreground">{t("anonHelp", { label })}</div>
      </div>
      {!asking ? (
        <Button
          type="button"
          variant="outline"
          className="h-9 self-start px-3.5 text-destructive"
          onClick={() => setAsking(true)}
        >
          {t("anonStart")}
        </Button>
      ) : (
        <>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="anon-confirm">{t("anonConfirmLabel", { name: member.name })}</Label>
            <Input
              id="anon-confirm"
              autoComplete="off"
              autoFocus
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
            />
          </div>
          {error && <FormError>{error}</FormError>}
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              className="h-9 px-3.5"
              onClick={() => {
                setAsking(false);
                setConfirm("");
              }}
            >
              {t("cancel")}
            </Button>
            <Button
              type="button"
              className="h-9 bg-destructive px-3.5 text-card hover:bg-destructive/90"
              disabled={confirm.trim() !== member.name || pending}
              onClick={() =>
                startTransition(async () => {
                  const result = await anonymizeMemberAction({
                    id: member.id,
                    confirmName: confirm,
                  }).catch(() => null);
                  if (!result?.ok) {
                    const code = result && !result.ok ? result.error : "generic";
                    setError(
                      code === "confirmMismatch" || code === "notInactive"
                        ? t(`accountErrors.${code}`)
                        : t("errors.generic"),
                    );
                    return;
                  }
                  onDone();
                  showToast(
                    "info",
                    t("anonymized.title"),
                    t("anonymized.description", { label: result.label ?? label }),
                  );
                  router.refresh();
                })
              }
            >
              {pending ? t("anonymizing") : t("anonConfirm")}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
