"use server";

import { randomUUID } from "node:crypto";
import { settingsSchema, settingsTenths } from "@/lib/schemas/settings";
import { ctxCan, type MemberCtx } from "@/server/auth/context";
import { getActionCtx } from "@/server/auth/session";
import { audit, changes } from "@/server/data/audit";
import { forCompany } from "@/server/data/db";
import { companyWeeklyOn } from "@/server/data/settings";
import { fileStorage } from "@/server/storage";

// Management › Settings (Gestao.dc.html), admin only. "Guardar definições" saves everything at
// once; the new hours per working day count from the given Monday, if they do not affect weeks
// already submitted (Phase 6 decisions). The logo saves at once.

export type SettingsError =
  "invalidInput" | "scheduleLocked" | "logoType" | "logoSize" | "demoDisabled" | "forbidden";

export type SettingsResult = { ok: true } | { ok: false; error: SettingsError };

const LOGO_MAX_BYTES = 1024 * 1024;

async function adminCtx(): Promise<MemberCtx | null> {
  const ctx = await getActionCtx();
  if (!ctx || ctx.kind !== "member" || !ctxCan(ctx, "settings.manage")) return null;
  return ctx;
}

const day = (date: string) => new Date(`${date}T00:00:00Z`);

export async function saveSettingsAction(input: unknown): Promise<SettingsResult> {
  const ctx = await adminCtx();
  if (!ctx) return { ok: false, error: "forbidden" };
  const parsed = settingsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalidInput" };
  const values = parsed.data;
  const db = forCompany(ctx.companyId);

  const dailyTenths = settingsTenths(values.dailyHours)!;
  const wantedWeekly = dailyTenths * 5;
  const scheduleChanges = wantedWeekly !== (await companyWeeklyOn(db, values.dailyFrom));
  if (scheduleChanges) {
    // The company working time applies to everyone without their own: no week submitted from that
    // Monday on can change its total.
    const submitted = await db.timesheetWeek.count({
      where: { submittedAt: { not: null }, weekStart: { gte: day(values.dailyFrom) } },
    });
    if (submitted > 0) return { ok: false, error: "scheduleLocked" };
  }

  const [company, current] = await Promise.all([
    db.company.findFirstOrThrow({ select: { name: true } }),
    db.companySettings.findFirst(),
  ]);
  const next = {
    overtimeAllowed: values.overtimeAllowed,
    // Without overtime, the stored daily maximum is kept for when it is turned back on.
    maxDailyHoursTenths: values.overtimeAllowed
      ? settingsTenths(values.maxDailyHours)!
      : (current?.maxDailyHoursTenths ?? 100),
    weekendEntryAllowed: values.weekendEntryAllowed,
    weekendCountsAsOvertime: values.weekendEntryAllowed && values.weekendCountsAsOvertime,
    amberThresholdPct: Number(values.amberPct),
    redThresholdPct: Number(values.redPct),
  };
  const diff = changes(
    { companyName: company.name, ...(current ?? {}) } as Record<string, unknown>,
    { companyName: values.companyName, ...next },
  );

  await db.$transaction(async (tx) => {
    if (values.companyName !== company.name) {
      await tx.company.update({ where: { id: ctx.companyId }, data: { name: values.companyName } });
    }
    await tx.companySettings.upsert({
      where: { companyId: ctx.companyId },
      create: { companyId: ctx.companyId, ...next },
      update: next,
    });
    if (scheduleChanges) {
      // A new working time on the same Monday as another replaces it, as with people (both used to
      // stay and the first one counted).
      await tx.scheduleChange.deleteMany({
        where: { memberId: null, effectiveFrom: day(values.dailyFrom) },
      });
      await tx.scheduleChange.create({
        data: {
          companyId: ctx.companyId,
          weeklyHoursTenths: wantedWeekly,
          effectiveFrom: day(values.dailyFrom),
        },
      });
    }
    await audit(tx, ctx, {
      entityType: "Company",
      entityId: ctx.companyId,
      action: "settings.updated",
      before: diff.before,
      after: {
        ...(diff.after as object),
        ...(scheduleChanges && { weeklyHoursTenths: wantedWeekly, from: values.dailyFrom }),
      },
    });
  });
  return { ok: true };
}

/** PNG or SVG by content (not by the name or type given by the browser). */
function logoType(bytes: Uint8Array): "image/png" | "image/svg+xml" | null {
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (png.every((b, i) => bytes[i] === b)) return "image/png";
  const head = new TextDecoder().decode(bytes.slice(0, 1024)).replace(/^﻿/, "").trimStart();
  const start = head.replace(/^<\?xml[^>]*>\s*/, "").replace(/^(<!--[\s\S]*?-->\s*)*/, "");
  if (/^(<!DOCTYPE svg[^>]*>\s*)?<svg[\s>]/i.test(start)) return "image/svg+xml";
  return null;
}

/** Upload the logo: it appears at once in everyone's top bar. */
export async function uploadLogoAction(form: FormData): Promise<SettingsResult> {
  const ctx = await adminCtx();
  if (!ctx) return { ok: false, error: "forbidden" };
  // In the public demo no files from passers-by are stored.
  if (ctx.isDemo) return { ok: false, error: "demoDisabled" };
  const file = form.get("logo");
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: "invalidInput" };
  if (file.size > LOGO_MAX_BYTES) return { ok: false, error: "logoSize" };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = logoType(bytes);
  if (!type) return { ok: false, error: "logoType" };

  const db = forCompany(ctx.companyId);
  const company = await db.company.findFirstOrThrow({ select: { logoKey: true } });
  const key = `companies/${ctx.companyId}/logo-${randomUUID()}.${type === "image/png" ? "png" : "svg"}`;
  await fileStorage().put(key, { body: bytes, contentType: type });
  await db.company.update({ where: { id: ctx.companyId }, data: { logoKey: key } });
  await audit(db, ctx, {
    entityType: "Company",
    entityId: ctx.companyId,
    action: "company.logoChanged",
    before: { logoKey: company.logoKey },
    after: { logoKey: key },
  });
  return { ok: true };
}

/** Remove the logo: the top bar shows the company name again. */
export async function removeLogoAction(): Promise<SettingsResult> {
  const ctx = await adminCtx();
  if (!ctx) return { ok: false, error: "forbidden" };
  // As with uploading: in the public demo the logo cannot be changed.
  if (ctx.isDemo) return { ok: false, error: "demoDisabled" };
  const db = forCompany(ctx.companyId);
  const company = await db.company.findFirstOrThrow({ select: { logoKey: true } });
  if (!company.logoKey) return { ok: true };
  await db.company.update({ where: { id: ctx.companyId }, data: { logoKey: null } });
  await audit(db, ctx, {
    entityType: "Company",
    entityId: ctx.companyId,
    action: "company.logoChanged",
    before: { logoKey: company.logoKey },
    after: { logoKey: null },
  });
  return { ok: true };
}
