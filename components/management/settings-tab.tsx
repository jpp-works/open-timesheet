"use client";

import { useRef, useState, useTransition } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useLocale, useTranslations } from "next-intl";
import { Controller, useForm, useWatch } from "react-hook-form";
import { FormError, SubmitButton } from "@/components/auth/auth-card";
import { showToast } from "@/components/shell/toaster";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useRouter } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { trafficLight } from "@/lib/calc/traffic-light";
import { formatHours } from "@/lib/format/hours";
import { formatDayMonth } from "@/lib/format/dates";
import { formatPercent } from "@/lib/format/percent";
import { settingsSchema, settingsTenths, type SettingsInput } from "@/lib/schemas/settings";
import {
  removeLogoAction,
  saveSettingsAction,
  uploadLogoAction,
  type SettingsResult,
} from "@/server/actions/settings";
import type { CompanySettingsView } from "@/server/data/settings";

// Management › Settings (Gestao.dc.html): company (name, logo), working time (hours per working day
// with an effective date, overtime, weekends) and budget traffic light. All in a draft until
// "Guardar definições" (save settings); the logo saves at once.

function formFor(view: CompanySettingsView, locale: AppLocale): SettingsInput {
  return {
    companyName: view.companyName,
    dailyHours: formatHours(view.dailyTenths, locale),
    dailyFrom: view.nextMonday,
    overtimeAllowed: view.overtimeAllowed,
    maxDailyHours: formatHours(view.maxDailyTenths, locale),
    weekendEntryAllowed: view.weekendEntryAllowed,
    weekendCountsAsOvertime: view.weekendCountsAsOvertime,
    amberPct: String(view.amberPct),
    redPct: String(view.redPct),
  };
}

export function SettingsTab({ view }: { view: CompanySettingsView }) {
  const t = useTranslations("Management.settings");
  const locale = useLocale() as AppLocale;
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();
  const form = useForm<SettingsInput>({
    resolver: zodResolver(settingsSchema),
    values: formFor(view, locale),
    mode: "onChange",
  });
  const { errors, isDirty } = form.formState;
  const [dailyHours, dailyFrom, overtime, weekends, amberText, redText] = useWatch({
    control: form.control,
    name: [
      "dailyHours",
      "dailyFrom",
      "overtimeAllowed",
      "weekendEntryAllowed",
      "amberPct",
      "redPct",
    ],
  });
  const daily = settingsTenths(dailyHours);
  const scheduleChanged = daily !== null && daily !== view.dailyTenths;
  const message = (code: string | undefined) =>
    code ? t(`errors.${code}` as "errors.generic") : null;

  const onSubmit = form.handleSubmit((values) => {
    setServerError(null);
    startSaving(async () => {
      const result = await saveSettingsAction(values).catch(() => null);
      if (!result) return setServerError("generic");
      if (!result.ok) return setServerError(result.error);
      showToast(
        "success",
        t("saved.title"),
        scheduleChanged
          ? t("saved.schedule", { date: formatDayMonth(values.dailyFrom, locale) })
          : t("saved.description"),
      );
      router.refresh();
    });
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <section
          aria-label={t("company")}
          className="flex flex-col gap-4 rounded-lg border bg-card p-5"
        >
          <h2 className="font-semibold">{t("company")}</h2>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="settings-company">{t("companyName")}</Label>
            <Input
              id="settings-company"
              autoComplete="off"
              aria-invalid={Boolean(errors.companyName)}
              {...form.register("companyName")}
            />
            {message(errors.companyName?.message) && (
              <span className="text-xs text-destructive">
                {message(errors.companyName?.message)}
              </span>
            )}
          </div>
          <LogoField logoUrl={view.logoUrl} companyName={view.companyName} />
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">{t("currency")}</span>
            <span>
              <span className="font-mono tabular-nums">EUR (€)</span>{" "}
              <span className="text-xs text-muted-foreground">{t("currencyNote")}</span>
            </span>
          </div>
        </section>

        <section
          aria-label={t("schedule")}
          className="flex flex-col gap-4 rounded-lg border bg-card p-5"
        >
          <h2 className="font-semibold">{t("schedule")}</h2>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="settings-daily">{t("dailyHours")}</Label>
            <span className="inline-flex items-center gap-2">
              <Input
                id="settings-daily"
                inputMode="decimal"
                aria-invalid={Boolean(errors.dailyHours)}
                className="w-[88px] text-right font-mono tabular-nums"
                {...form.register("dailyHours")}
              />
              <span className="text-muted-foreground">
                {daily !== null && daily > 0
                  ? t("weekly", { hours: formatHours(daily * 5, locale) })
                  : "h"}
              </span>
            </span>
            {message(errors.dailyHours?.message) && (
              <span className="text-xs text-destructive">
                {message(errors.dailyHours?.message)}
              </span>
            )}
            <span className="text-xs text-muted-foreground">{t("dailyHelp")}</span>
          </div>
          {scheduleChanged && (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="settings-daily-from">{t("dailyFrom")}</Label>
              <Input
                id="settings-daily-from"
                type="date"
                step={7}
                aria-invalid={Boolean(errors.dailyFrom)}
                className="w-44 font-mono tabular-nums"
                {...form.register("dailyFrom")}
              />
              {message(errors.dailyFrom?.message) && (
                <span className="text-xs text-destructive">
                  {message(errors.dailyFrom?.message)}
                </span>
              )}
              <span className="text-xs text-muted-foreground">
                {t("dailyFromHelp", {
                  date: dailyFrom ? formatDayMonth(dailyFrom, locale) : "",
                })}
              </span>
            </div>
          )}

          <SwitchRow
            id="settings-overtime"
            name="overtimeAllowed"
            control={form.control}
            title={t("overtime")}
            description={t("overtimeHelp")}
          />
          {overtime && (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="settings-max">{t("maxDaily")}</Label>
              <span className="inline-flex items-center gap-2">
                <Input
                  id="settings-max"
                  inputMode="decimal"
                  aria-invalid={Boolean(errors.maxDailyHours)}
                  className="w-[88px] text-right font-mono tabular-nums"
                  {...form.register("maxDailyHours", { deps: ["dailyHours"] })}
                />
                <span className="text-muted-foreground">h</span>
              </span>
              {message(errors.maxDailyHours?.message) && (
                <span className="text-xs text-warning">
                  {message(errors.maxDailyHours?.message)}
                </span>
              )}
            </div>
          )}

          <SwitchRow
            id="settings-weekends"
            name="weekendEntryAllowed"
            control={form.control}
            title={t("weekends")}
            description={t("weekendsHelp")}
          />
          {weekends && (
            <SwitchRow
              id="settings-weekend-overtime"
              name="weekendCountsAsOvertime"
              control={form.control}
              title={t("weekendOvertime")}
              description={t("weekendOvertimeHelp")}
              nested
            />
          )}
        </section>
      </div>

      <TrafficLightSection
        view={view}
        amberText={amberText}
        redText={redText}
        error={message(errors.redPct?.message)}
        register={form.register}
      />

      <div className="flex flex-wrap items-center justify-end gap-3">
        {serverError && <FormError>{message(serverError)}</FormError>}
        {isDirty && !serverError && (
          <span className="text-sm text-muted-foreground">{t("dirty")}</span>
        )}
        <Button
          type="button"
          variant="ghost"
          className="h-10 px-3.5"
          disabled={!isDirty || saving}
          onClick={() => {
            setServerError(null);
            form.reset();
          }}
        >
          {t("discard")}
        </Button>
        <SubmitButton
          pending={saving}
          pendingLabel={t("saving")}
          disabled={!isDirty}
          className="h-10 w-auto px-4.5"
        >
          {t("save")}
        </SubmitButton>
      </div>
    </form>
  );
}

function SwitchRow({
  id,
  name,
  control,
  title,
  description,
  nested = false,
}: {
  id: string;
  name: "overtimeAllowed" | "weekendEntryAllowed" | "weekendCountsAsOvertime";
  control: ReturnType<typeof useForm<SettingsInput>>["control"];
  title: string;
  description: string;
  nested?: boolean;
}) {
  return (
    <div
      className={
        nested
          ? "flex items-center justify-between gap-3 pl-4"
          : "flex items-center justify-between gap-3 border-t pt-3"
      }
    >
      <div>
        <div id={`${id}-label`} className="font-medium">
          {title}
        </div>
        <div className="text-xs text-muted-foreground">{description}</div>
      </div>
      <Controller
        control={control}
        name={name}
        render={({ field }) => (
          <Switch
            aria-labelledby={`${id}-label`}
            checked={field.value}
            onCheckedChange={field.onChange}
          />
        )}
      />
    </div>
  );
}

function TrafficLightSection({
  view,
  amberText,
  redText,
  error,
  register,
}: {
  view: CompanySettingsView;
  amberText: string;
  redText: string;
  error: string | null;
  register: ReturnType<typeof useForm<SettingsInput>>["register"];
}) {
  const t = useTranslations("Management.settings");
  const locale = useLocale() as AppLocale;
  const amber = Number(amberText) || 0;
  const red = Number(redText) || 0;
  // The bar goes up to 125% (or a little above the red limit), as in the prototype.
  const scale = Math.max(125, red + 25);
  const at = (value: number) => `${(Math.min(Math.max(value, 0), scale) / scale) * 100}%`;
  const valid = !error && amber > 0 && red > amber;

  return (
    <section
      aria-label={t("trafficLight")}
      className="flex flex-col gap-4 rounded-lg border bg-card p-5"
    >
      <div>
        <h2 className="font-semibold">{t("trafficLight")}</h2>
        <div className="text-sm text-muted-foreground">{t("trafficLightSub")}</div>
      </div>
      <div className="flex flex-wrap gap-6">
        {(
          [
            ["amberPct", "amber", "bg-warning"],
            ["redPct", "red", "bg-destructive"],
          ] as const
        ).map(([name, label, dot]) => (
          <div key={name} className="flex flex-col gap-1.5">
            <Label htmlFor={`settings-${name}`} className="inline-flex items-center gap-1.5">
              <span aria-hidden className={`size-2 rounded-full ${dot}`} />
              {t(label)}
            </Label>
            <span className="inline-flex items-center gap-2">
              <Input
                id={`settings-${name}`}
                inputMode="numeric"
                aria-invalid={Boolean(error)}
                className="w-20 text-right font-mono tabular-nums"
                {...register(name, { deps: ["amberPct", "redPct"] })}
              />
              <span className="text-muted-foreground">%</span>
            </span>
          </div>
        ))}
      </div>
      <div aria-hidden className="flex flex-col gap-1.5">
        <div className="flex h-2.5 overflow-hidden rounded-full">
          <div className="bg-success" style={{ width: at(amber) }} />
          <div
            className="bg-warning"
            style={{ width: `calc(${at(red)} - ${at(amber)})`, minWidth: 0 }}
          />
          <div className="flex-1 bg-destructive" />
        </div>
        <div className="relative h-4 font-mono text-xs text-muted-foreground tabular-nums">
          <span className="absolute left-0">{t("pct", { value: 0 })}</span>
          <span className="absolute -translate-x-1/2" style={{ left: at(amber) }}>
            {t("pct", { value: amber })}
          </span>
          <span className="absolute -translate-x-1/2" style={{ left: at(red) }}>
            {t("pct", { value: red })}
          </span>
        </div>
      </div>
      {error && <span className="text-sm text-warning">{error}</span>}
      {valid && view.examples.length > 0 && (
        <p className="text-sm text-muted-foreground" data-testid="traffic-preview">
          {t("previewIntro")}{" "}
          {view.examples
            .map((example) =>
              t("preview", {
                name: example.name,
                value: formatPercent(example.consumptionPct / 100, locale),
                light: trafficLight(example.consumptionPct / 100, {
                  amberPct: amber,
                  redPct: red,
                }),
              }),
            )
            .join(" ")}
        </p>
      )}
    </section>
  );
}

function LogoField({ logoUrl, companyName }: { logoUrl: string | null; companyName: string }) {
  const t = useTranslations("Management.settings");
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [pending, startTransition] = useTransition();

  const run = (action: () => Promise<SettingsResult>, title: string, description: string) =>
    startTransition(async () => {
      const result = await action().catch(() => null);
      if (!result?.ok) {
        const code = result && !result.ok ? result.error : "generic";
        showToast("error", t("logoError"), t(`errors.${code}` as "errors.generic"));
        return;
      }
      showToast("success", title, description);
      router.refresh();
    });

  return (
    <div className="flex flex-col gap-1.5">
      <span id="settings-logo-label" className="text-sm font-medium">
        {t("logo")}
      </span>
      <div className="flex flex-wrap items-center gap-3">
        <span className="inline-flex h-10 w-24 items-center justify-center overflow-hidden rounded-md border border-dashed border-input text-xs text-muted-foreground">
          {logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- file from the bucket
            <img src={logoUrl} alt={companyName} className="max-h-8 max-w-20 object-contain" />
          ) : (
            t("noLogo")
          )}
        </span>
        <input
          ref={input}
          type="file"
          accept="image/png,image/svg+xml"
          aria-labelledby="settings-logo-label"
          className="sr-only"
          tabIndex={-1}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            const data = new FormData();
            data.set("logo", file);
            run(
              () => uploadLogoAction(data),
              t("logoUploaded.title"),
              t("logoUploaded.description"),
            );
          }}
        />
        <Button
          type="button"
          variant="outline"
          className="h-9 px-3"
          disabled={pending}
          onClick={() => input.current?.click()}
        >
          {t("uploadLogo")}
        </Button>
        {logoUrl && (
          <Button
            type="button"
            variant="ghost"
            className="h-9 px-3"
            disabled={pending}
            onClick={() =>
              run(() => removeLogoAction(), t("logoRemoved.title"), t("logoRemoved.description"))
            }
          >
            {t("removeLogo")}
          </Button>
        )}
      </div>
      <span className="text-xs text-muted-foreground">{t("logoHelp")}</span>
    </div>
  );
}
