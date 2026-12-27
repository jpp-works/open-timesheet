"use server";

import * as z from "zod";
import { parseEuros } from "@/lib/schemas/members";
import { newProjectSchema, projectChangesSchema } from "@/lib/schemas/projects";
import { ctxCan, type MemberCtx } from "@/server/auth/context";
import { getActionCtx } from "@/server/auth/session";
import { audit } from "@/server/data/audit";
import { forCompany } from "@/server/data/db";
import { loadPeople, loadProjectDetail } from "@/server/data/projects";

// Management › Projects and phases (Gestao.dc.html). The admin changes everything; the PM, in their
// own projects, only the team, the hourly cost, and closing and reopening phases (decided on 29 Oct
// 2026). Each change goes to the audit log.

export type ProjectError =
  | "invalidInput"
  | "pmRequired"
  | "pmNotAllowed"
  | "forbidden"
  | "notFound"
  | "pendingHours"
  | "teamHasHours"
  | "generic";

export type ProjectResult =
  { ok: true } | { ok: false; error: ProjectError; pendingWeeks?: number; person?: string };

async function managerCtx(): Promise<MemberCtx | null> {
  const ctx = await getActionCtx();
  if (!ctx || ctx.kind !== "member" || !ctxCan(ctx, "phase.team.manage")) return null;
  return ctx;
}

const scopeOf = (ctx: MemberCtx) => (ctx.role === "ADMIN" ? {} : { managedBy: ctx.memberId });

/** Save changes: margin, PMs, new phases and teams (with each person's hourly cost). */
export async function saveProjectAction(input: unknown): Promise<ProjectResult> {
  const ctx = await managerCtx();
  if (!ctx) return { ok: false, error: "generic" };
  const parsed = projectChangesSchema.safeParse(input);
  if (!parsed.success) {
    const pm = parsed.error.issues.some((i) => i.message === "pmRequired");
    return { ok: false, error: pm ? "pmRequired" : "invalidInput" };
  }
  const changes = parsed.data;
  const db = forCompany(ctx.companyId);
  const [project, people] = await Promise.all([
    loadProjectDetail(db, changes.projectId, scopeOf(ctx)),
    loadPeople(db),
  ]);
  if (!project) return { ok: false, error: "notFound" };

  const admin = ctx.role === "ADMIN";
  const marginBp = Number(changes.targetMarginPct) * 100;
  const currentPms = project.pms.map((p) => p.memberId).sort();
  const wantedPms = [...new Set(changes.pmIds)].sort();
  const newPhases = changes.phases.filter((p) => !p.id);
  const pmsChanged = JSON.stringify(currentPms) !== JSON.stringify(wantedPms);
  // The PM only changes the team and the hourly cost.
  if (!admin && (marginBp !== project.targetMarginBp || pmsChanged || newPhases.length > 0)) {
    return { ok: false, error: "forbidden" };
  }
  const canBePm = new Set(people.filter((p) => p.access !== "USER").map((p) => p.memberId));
  if (pmsChanged && wantedPms.some((id) => !currentPms.includes(id) && !canBePm.has(id))) {
    return { ok: false, error: "pmNotAllowed" };
  }
  // Only active or invited people are added (whoever is already in a team stays).
  const available = new Set(people.map((p) => p.memberId));
  const existing = new Map(project.phases.map((ph) => [ph.id, ph]));
  for (const phase of changes.phases) {
    if (phase.id && !existing.has(phase.id)) return { ok: false, error: "notFound" };
    const before = new Set(phase.id ? existing.get(phase.id)!.team.map((m) => m.memberId) : []);
    if (phase.team.some((m) => !before.has(m.memberId) && !available.has(m.memberId))) {
      return { ok: false, error: "invalidInput" };
    }
  }
  // Anyone with undecided hours in the phase (draft, submitted or rejected) does not leave the
  // team: approval uses the team's hourly cost (decided on 13 Nov 2026).
  for (const phase of changes.phases) {
    if (!phase.id) continue;
    const staying = new Set(phase.team.map((m) => m.memberId));
    const leaving = existing.get(phase.id)!.team.filter((m) => !staying.has(m.memberId));
    if (leaving.length === 0) continue;
    const open = await db.timeEntry.findFirst({
      where: {
        phaseId: phase.id,
        memberId: { in: leaving.map((m) => m.memberId) },
        status: { not: "APPROVED" },
      },
      select: { memberId: true },
    });
    if (open) {
      const person = leaving.find((m) => m.memberId === open.memberId)!.name;
      return { ok: false, error: "teamHasHours", person };
    }
  }

  await db.$transaction(async (tx) => {
    if (marginBp !== project.targetMarginBp) {
      await tx.project.update({ where: { id: project.id }, data: { targetMarginBp: marginBp } });
      await audit(tx, ctx, {
        entityType: "Project",
        entityId: project.id,
        action: "project.marginChanged",
        before: { targetMarginBp: project.targetMarginBp },
        after: { targetMarginBp: marginBp },
      });
    }
    if (pmsChanged) {
      await tx.projectManager.deleteMany({
        where: { projectId: project.id, memberId: { notIn: wantedPms } },
      });
      for (const memberId of wantedPms.filter((id) => !currentPms.includes(id))) {
        await tx.projectManager.create({
          data: { companyId: ctx.companyId, projectId: project.id, memberId },
        });
      }
      await audit(tx, ctx, {
        entityType: "Project",
        entityId: project.id,
        action: "project.pmsChanged",
        before: { pmIds: currentPms },
        after: { pmIds: wantedPms },
      });
    }

    for (const phase of changes.phases) {
      const team = phase.team.map((m) => ({
        memberId: m.memberId,
        rateCents: parseEuros(m.rate)!,
      }));
      if (!phase.id) {
        const budgetCents = parseEuros(phase.budget)!;
        const created = await tx.phase.create({
          data: {
            companyId: ctx.companyId,
            projectId: project.id,
            name: phase.name,
            budgetCents,
          },
        });
        for (const member of team) {
          await tx.phaseMember.create({
            data: { companyId: ctx.companyId, phaseId: created.id, ...member },
          });
        }
        await audit(tx, ctx, {
          entityType: "Phase",
          entityId: created.id,
          action: "phase.created",
          after: { name: phase.name, budgetCents, team },
        });
        continue;
      }

      const current = existing.get(phase.id)!.team;
      const was = new Map(current.map((m) => [m.memberId, m.rateCents]));
      const now = new Map(team.map((m) => [m.memberId, m.rateCents]));
      const removed = current.filter((m) => !now.has(m.memberId)).map((m) => m.memberId);
      const added = team.filter((m) => !was.has(m.memberId));
      const changed = team.filter(
        (m) => was.has(m.memberId) && was.get(m.memberId) !== m.rateCents,
      );
      if (removed.length + added.length + changed.length === 0) continue;

      if (removed.length > 0) {
        await tx.phaseMember.deleteMany({
          where: { phaseId: phase.id, memberId: { in: removed } },
        });
      }
      for (const member of added) {
        await tx.phaseMember.create({
          data: { companyId: ctx.companyId, phaseId: phase.id, ...member },
        });
      }
      for (const member of changed) {
        await tx.phaseMember.updateMany({
          where: { phaseId: phase.id, memberId: member.memberId },
          data: { rateCents: member.rateCents },
        });
      }
      await audit(tx, ctx, {
        entityType: "Phase",
        entityId: phase.id,
        action: "phase.teamChanged",
        before: current.map((m) => ({ memberId: m.memberId, rateCents: m.rateCents })),
        after: team,
      });
    }
  });
  return { ok: true };
}

export type CreateProjectResult =
  { ok: true; projectId: string } | { ok: false; error: ProjectError | "codeTaken" };

/** New project in a single step (admin): details, margin, PM and the first phase with its team. */
export async function createProjectAction(input: unknown): Promise<CreateProjectResult> {
  const ctx = await getActionCtx();
  if (!ctx || ctx.kind !== "member" || !ctxCan(ctx, "project.manage")) {
    return { ok: false, error: "forbidden" };
  }
  const parsed = newProjectSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalidInput" };
  const data = parsed.data;
  const db = forCompany(ctx.companyId);
  const [taken, people] = await Promise.all([
    db.project.findFirst({ where: { code: data.code }, select: { id: true } }),
    loadPeople(db),
  ]);
  if (taken) return { ok: false, error: "codeTaken" };
  const person = new Map(people.map((p) => [p.memberId, p]));
  const pm = person.get(data.pmId);
  if (!pm || pm.access === "USER") return { ok: false, error: "pmNotAllowed" };
  const team = data.phase.team.map((m) => ({
    memberId: m.memberId,
    rateCents: parseEuros(m.rate)!,
  }));
  if (
    team.some((m) => !person.has(m.memberId)) ||
    new Set(team.map((m) => m.memberId)).size !== team.length
  ) {
    return { ok: false, error: "invalidInput" };
  }
  const targetMarginBp = Number(data.targetMarginPct) * 100;
  const budgetCents = parseEuros(data.phase.budget)!;

  // The code is unique in the company; two admins at the same time hit the unique index (P2002).
  const projectId = await db
    .$transaction(async (tx) => {
      const project = await tx.project.create({
        data: {
          companyId: ctx.companyId,
          code: data.code,
          name: data.name,
          client: data.client,
          targetMarginBp,
        },
      });
      await tx.projectManager.create({
        data: { companyId: ctx.companyId, projectId: project.id, memberId: data.pmId },
      });
      const phase = await tx.phase.create({
        data: {
          companyId: ctx.companyId,
          projectId: project.id,
          name: data.phase.name,
          budgetCents,
        },
      });
      for (const member of team) {
        await tx.phaseMember.create({
          data: { companyId: ctx.companyId, phaseId: phase.id, ...member },
        });
      }
      await audit(tx, ctx, {
        entityType: "Project",
        entityId: project.id,
        action: "project.created",
        after: {
          code: data.code,
          name: data.name,
          client: data.client,
          targetMarginBp,
          pmIds: [data.pmId],
          phase: { id: phase.id, name: data.phase.name, budgetCents, team },
        },
      });
      return project.id;
    })
    .catch((error: unknown) => {
      if ((error as { code?: string }).code === "P2002") return null;
      throw error;
    });
  if (!projectId) return { ok: false, error: "codeTaken" };
  return { ok: true, projectId };
}

/** Close (with no hours pending approval) or reopen a phase. */
export async function setPhaseStatusAction(input: unknown): Promise<ProjectResult> {
  const ctx = await managerCtx();
  const parsed = z
    .object({ phaseId: z.string().min(1), status: z.enum(["ACTIVE", "CLOSED"]) })
    .safeParse(input);
  if (!ctx || !parsed.success) return { ok: false, error: "generic" };
  const db = forCompany(ctx.companyId);
  const phase = await db.phase.findFirst({ where: { id: parsed.data.phaseId } });
  if (!phase) return { ok: false, error: "notFound" };
  const project = await loadProjectDetail(db, phase.projectId, scopeOf(ctx));
  const detail = project?.phases.find((ph) => ph.id === phase.id);
  if (!detail) return { ok: false, error: "notFound" };
  if (detail.status === parsed.data.status) return { ok: true };
  if (parsed.data.status === "CLOSED" && detail.pendingWeeks > 0) {
    return { ok: false, error: "pendingHours", pendingWeeks: detail.pendingWeeks };
  }

  const closing = parsed.data.status === "CLOSED";
  await db.phase.update({
    where: { id: phase.id },
    data: { status: parsed.data.status, closedAt: closing ? new Date() : null },
  });
  await audit(db, ctx, {
    entityType: "Phase",
    entityId: phase.id,
    action: closing ? "phase.closed" : "phase.reopened",
    before: { status: detail.status },
    after: { status: parsed.data.status },
  });
  return { ok: true };
}
