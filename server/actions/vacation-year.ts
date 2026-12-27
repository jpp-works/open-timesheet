"use server";

import * as z from "zod";
import { MAX_CARRIED_OVER_DAYS } from "@/lib/calc";
import { yearOf } from "@/lib/dates";
import { ctxCan } from "@/server/auth/context";
import { getActionCtx } from "@/server/auth/session";
import { audit } from "@/server/data/audit";
import { forCompany } from "@/server/data/db";
import { lockMember } from "@/server/data/vacation-unlock";
import { CARRY_OVER_ACTION, loadCarryOver } from "@/server/data/vacation-year";
import { appToday } from "@/server/today";

// Vacation year close: saves the days carried over from the previous year in each person's record
// for the current year, with the closing date. Admin only; previous year only; only people who were
// in the company that year. One transaction; each person goes to the audit log.

export type CarryOverResult =
  | { ok: true; people: number }
  | { ok: false; error: "invalidInput" | "wrongYear" | "notFound" | "generic" };

const schema = z.object({
  year: z.number().int(),
  rows: z
    .array(
      z.object({
        memberId: z.string().min(1),
        days: z.number().int().min(0).max(MAX_CARRIED_OVER_DAYS),
      }),
    )
    .min(1)
    .max(1000),
});

export async function carryOverVacationAction(input: unknown): Promise<CarryOverResult> {
  const ctx = await getActionCtx();
  if (!ctx || ctx.kind !== "member" || !ctxCan(ctx, "members.manage")) {
    return { ok: false, error: "generic" };
  }
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalidInput" };
  const { year, rows } = parsed.data;
  if (new Set(rows.map((r) => r.memberId)).size !== rows.length) {
    return { ok: false, error: "invalidInput" };
  }
  const today = appToday();
  if (year !== yearOf(today) - 1) return { ok: false, error: "wrongYear" };

  const db = forCompany(ctx.companyId);
  const view = await loadCarryOver(db, today);
  const eligible = new Map(view?.rows.map((r) => [r.memberId, r]));
  if (rows.some((r) => !eligible.has(r.memberId))) return { ok: false, error: "notFound" };

  const next = year + 1;
  const now = new Date();
  // Always in the same order: two closes at the same time do not block each other.
  const ordered = [...rows].sort((a, b) => a.memberId.localeCompare(b.memberId));
  await db.$transaction(
    async (tx) => {
      for (const row of ordered) {
        // Lock on the person, as in the user panel: whoever saves the person at the same time
        // waits, and each reads the record the other saved.
        await lockMember(tx, row.memberId);
        const [member, existing] = await Promise.all([
          tx.member.findUniqueOrThrow({
            where: { id: row.memberId },
            select: { vacationBaseDays: true },
          }),
          tx.vacationBalance.findFirst({ where: { memberId: row.memberId, year: next } }),
        ]);
        if (existing) {
          await tx.vacationBalance.updateMany({
            where: { memberId: row.memberId, year: next },
            data: { carriedOverDays: row.days, carriedAt: now },
          });
        } else {
          await tx.vacationBalance.create({
            data: {
              companyId: ctx.companyId,
              memberId: row.memberId,
              year: next,
              baseDays: member.vacationBaseDays,
              carriedOverDays: row.days,
              carriedAt: now,
            },
          });
        }
        await audit(tx, ctx, {
          entityType: "Member",
          entityId: row.memberId,
          action: CARRY_OVER_ACTION,
          ...(existing && { before: { year: next, carriedOverDays: existing.carriedOverDays } }),
          after: {
            year: next,
            carriedOverDays: row.days,
            leftoverDays: eligible.get(row.memberId)!.leftoverDays,
          },
        });
      }
    },
    { timeout: 30_000 },
  );
  return { ok: true, people: rows.length };
}
