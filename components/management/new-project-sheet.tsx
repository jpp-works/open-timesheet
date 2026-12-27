"use client";

import { useState, useTransition } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Controller, useFieldArray, useForm } from "react-hook-form";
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
import { useRouter } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { formatMoney, moneyInput } from "@/lib/format/money";
import { newProjectSchema, type NewProject } from "@/lib/schemas/projects";
import { createProjectAction } from "@/server/actions/projects";
import type { Person } from "@/server/data/projects";

// New project in a single step (Phase 6 decisions): code, name, client, target margin, PM and the
// first phase with value and team. Each person's hourly cost starts at the base one.

const toInput = moneyInput;

const emptyForm = (code: string): NewProject => ({
  code,
  name: "",
  client: "",
  targetMarginPct: "25",
  pmId: "",
  phase: { name: "", budget: "", team: [] },
});

export function NewProjectSheet({
  open,
  onOpenChange,
  people,
  suggestedCode,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  people: Person[];
  suggestedCode: string;
}) {
  const t = useTranslations("Management.projects");
  const locale = useLocale() as AppLocale;
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const form = useForm<NewProject>({
    resolver: zodResolver(newProjectSchema),
    values: emptyForm(suggestedCode),
  });
  const team = useFieldArray({ control: form.control, name: "phase.team", keyName: "key" });
  const { errors } = form.formState;
  const byId = new Map(people.map((p) => [p.memberId, p]));
  const pmOptions = people.filter((p) => p.access !== "USER");
  const teamOptions = people.filter((p) => !team.fields.some((m) => m.memberId === p.memberId));
  const message = (code: string | undefined) =>
    code ? t(`errors.${code}` as "errors.generic") : null;

  const onSubmit = form.handleSubmit((values) => {
    setServerError(null);
    startTransition(async () => {
      const result = await createProjectAction(values).catch(() => null);
      if (!result) return setServerError("generic");
      if (!result.ok) return setServerError(result.error);
      onOpenChange(false);
      form.reset(emptyForm(suggestedCode));
      showToast(
        "success",
        t("create.created.title"),
        t("create.created.description", { code: values.code.trim(), name: values.name.trim() }),
      );
      router.push({
        pathname: "/gestao",
        query: { separador: "projetos", projeto: result.projectId },
      });
    });
  });

  const text = (
    name: "code" | "name" | "client" | "phase.name",
    id: string,
    label: string,
    error: string | undefined,
    extra: React.ComponentProps<typeof Input> = {},
  ) => (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        autoComplete="off"
        aria-invalid={Boolean(error)}
        {...extra}
        {...form.register(name)}
      />
      {message(error) && <span className="text-xs text-destructive">{message(error)}</span>}
    </div>
  );

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) setServerError(null);
        onOpenChange(next);
      }}
    >
      <SheetContent closeLabel={t("create.close")}>
        <SheetHeader>
          <SheetTitle>{t("newProject")}</SheetTitle>
        </SheetHeader>

        <SheetBody>
          <form id="project-form" onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
            {text("code", "project-code", t("create.code"), errors.code?.message, {
              className: "w-40 font-mono tabular-nums",
            })}
            {text("name", "project-name", t("create.name"), errors.name?.message)}
            {text("client", "project-client", t("create.client"), errors.client?.message)}

            <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="project-margin">{t("margin")}</Label>
                <span className="inline-flex items-center gap-1.5">
                  <Input
                    id="project-margin"
                    inputMode="numeric"
                    aria-invalid={Boolean(errors.targetMarginPct)}
                    className="w-[72px] text-right font-mono tabular-nums"
                    {...form.register("targetMarginPct")}
                  />
                  %
                </span>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label id="project-pm-label">{t("create.pm")}</Label>
                <Controller
                  control={form.control}
                  name="pmId"
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger
                        aria-labelledby="project-pm-label"
                        aria-invalid={Boolean(errors.pmId)}
                        className="w-full"
                      >
                        <SelectValue placeholder={t("create.pmPlaceholder")} />
                      </SelectTrigger>
                      <SelectContent>
                        {pmOptions.map((p) => (
                          <SelectItem key={p.memberId} value={p.memberId}>
                            {p.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
              </div>
            </div>
            {(message(errors.targetMarginPct?.message) || message(errors.pmId?.message)) && (
              <span className="text-xs text-destructive">
                {message(errors.targetMarginPct?.message) ?? message(errors.pmId?.message)}
              </span>
            )}

            <div className="flex flex-col gap-4 border-t pt-4">
              <div>
                <div className="font-medium">{t("create.firstPhase")}</div>
                <div className="text-xs text-muted-foreground">{t("create.firstPhaseHelp")}</div>
              </div>
              {text(
                "phase.name",
                "project-phase-name",
                t("phaseName"),
                errors.phase?.name?.message,
                {
                  placeholder: t("phaseNamePlaceholder"),
                },
              )}
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="project-phase-value">{t("phaseValue")}</Label>
                <Input
                  id="project-phase-value"
                  inputMode="decimal"
                  aria-invalid={Boolean(errors.phase?.budget)}
                  className="w-40 text-right font-mono tabular-nums"
                  {...form.register("phase.budget")}
                />
                {message(errors.phase?.budget?.message) && (
                  <span className="text-xs text-destructive">
                    {message(errors.phase?.budget?.message)}
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-col gap-2 border-t pt-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="font-medium">{t("teamTitle")}</div>
                {teamOptions.length > 0 && (
                  <Select
                    value=""
                    onValueChange={(memberId) =>
                      team.append({
                        memberId,
                        rate: toInput(byId.get(memberId)?.baseRateCents ?? 0),
                      })
                    }
                  >
                    <SelectTrigger size="sm" aria-label={t("addPerson")} className="text-xs">
                      <SelectValue placeholder={t("addPerson")} />
                    </SelectTrigger>
                    <SelectContent>
                      {teamOptions.map((p) => (
                        <SelectItem key={p.memberId} value={p.memberId}>
                          {p.name} · {t("perHour", { value: formatMoney(p.baseRateCents, locale) })}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </div>
              {team.fields.length === 0 && (
                <div className="text-xs text-muted-foreground">{t("create.teamEmpty")}</div>
              )}
              <ul className="flex flex-col">
                {team.fields.map((m, index) => {
                  const name = byId.get(m.memberId)?.name ?? m.memberId;
                  const error = errors.phase?.team?.[index]?.rate?.message;
                  return (
                    <li
                      key={m.key}
                      className="flex items-center justify-between gap-3 border-t py-2 first:border-t-0"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium">{name}</div>
                        <div className="truncate text-xs text-muted-foreground">
                          {byId.get(m.memberId)?.jobTitle}
                        </div>
                      </div>
                      <span className="flex shrink-0 items-center gap-2">
                        <Input
                          inputMode="decimal"
                          aria-label={t("rateLabel", { name })}
                          aria-invalid={Boolean(error)}
                          className="h-9 w-24 text-right font-mono tabular-nums"
                          {...form.register(`phase.team.${index}.rate`)}
                        />
                        <span className="text-muted-foreground">€/h</span>
                        <button
                          type="button"
                          aria-label={t("removePerson", { name })}
                          onClick={() => team.remove(index)}
                          className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/30"
                        >
                          <X aria-hidden className="size-4" strokeWidth={1.5} />
                        </button>
                      </span>
                    </li>
                  );
                })}
              </ul>
              {errors.phase?.team && (
                <span className="text-xs text-destructive">{t("errors.rateInvalid")}</span>
              )}
              <p className="text-xs text-muted-foreground">{t("create.teamHelp")}</p>
            </div>

            {serverError && <FormError>{message(serverError)}</FormError>}
          </form>
        </SheetBody>

        <SheetFooter>
          <SheetClose asChild>
            <Button type="button" variant="ghost" className="h-10 px-3.5">
              {t("cancel")}
            </Button>
          </SheetClose>
          <SubmitButton
            form="project-form"
            pending={pending}
            pendingLabel={t("create.creating")}
            className="h-10 w-auto px-4.5"
          >
            {t("create.submit")}
          </SubmitButton>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
