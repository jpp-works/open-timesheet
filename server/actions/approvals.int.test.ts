import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { seedExampleCompany, seedOtherCompanies } from "@/prisma/seed/write";
import { resetTestDb, testDb } from "@/tests/integration/db";

// Deciding hours in Approvals, with the seed and the session mocked.

const session = vi.hoisted(() => ({ ctx: null as unknown }));
// The email warning is tested separately (email-warning.int.test.ts).
vi.mock("@/server/notifications/email-warning", () => ({ warnByEmail: () => {} }));
vi.mock("@/server/auth/session", () => ({
  getCtx: async () => session.ctx,
  getActionCtx: async () => session.ctx,
}));
vi.mock("@/server/data/db", async () => {
  const { scopeToCompany } = await import("@/server/data/scoped");
  const { testDb } = await import("@/tests/integration/db");
  return { prisma: testDb, forCompany: (id: string) => scopeToCompany(testDb, id) };
});

const {
  approveAbsenceAction,
  approveUnlockAction,
  approveWeekAction,
  rejectAbsenceAction,
  rejectLineAction,
  rejectUnlockAction,
} = await import("./approvals");
const { loadHourApprovals } = await import("@/server/data/approvals");
const { loadWeek } = await import("@/server/data/timesheet");
const { loadVacationYear } = await import("@/server/data/vacation");
const {
  addLineAction,
  removeLineAction,
  requestAbsenceAction,
  requestUnlockAction,
  saveCellAction,
  submitWeekAction,
} = await import("./timesheet");
const { scopeToCompany } = await import("@/server/data/scoped");

let companyId: string;
let member: Map<string, string>;
const ROLES: Record<string, "USER" | "PM" | "ADMIN"> = {
  pedro: "PM",
  sofia: "PM",
  rui: "PM",
  carlos: "ADMIN",
};
const as = (who: string) => {
  session.ctx = {
    kind: "member",
    memberId: member.get(who),
    companyId,
    userId: "u",
    role: ROLES[who] ?? "USER",
    mustChangePassword: false,
  };
};
const db = () => scopeToCompany(testDb, companyId);
const weekOf = async (who: string, monday: string) =>
  await testDb.timesheetWeek.findFirstOrThrow({
    where: { memberId: member.get(who), weekStart: new Date(monday) },
    include: { lines: { orderBy: { position: "asc" } } },
  });
const openNotification = (recipient: string, weekId: string) =>
  testDb.notification.findFirst({
    where: { recipientId: member.get(recipient), entityId: weekId, type: "HOURS_SUBMITTED" },
  });

beforeAll(async () => {
  await resetTestDb();
  const seeded = await seedExampleCompany(testDb);
  await seedOtherCompanies(testDb);
  companyId = seeded.companyId;
  member = seeded.memberIds as Map<string, string>;
}, 120_000);

afterAll(async () => {
  await testDb.$disconnect();
});

describe("Ana's week 49: lines from two PMs", () => {
  it("Pedro approves his; the week is not approved yet", async () => {
    as("pedro");
    const week = await weekOf("ana", "2026-11-30");
    expect(await approveWeekAction({ weekId: week.id })).toEqual({ ok: true, weekApproved: false });

    const freixo = await testDb.timeEntry.findMany({ where: { lineId: week.lines[0].id } });
    const rate = await testDb.phaseMember.findFirstOrThrow({
      where: { phaseId: week.lines[0].phaseId!, memberId: member.get("ana") },
    });
    for (const entry of freixo) {
      expect(entry).toMatchObject({
        status: "APPROVED",
        decidedById: member.get("pedro"),
        approvedRateCents: rate.rateCents,
      });
    }
    // The Breiner line (PM Sofia) is still to be decided.
    const breiner = await testDb.timeEntry.findMany({ where: { lineId: week.lines[2].id } });
    expect(breiner.every((e) => e.status === "SUBMITTED")).toBe(true);
    expect((await loadWeek(db(), member.get("ana")!, "2026-11-30")).status).toBe("SUBMITTED");
    expect(
      await testDb.notification.count({ where: { entityId: week.id, type: "HOURS_APPROVED" } }),
    ).toBe(0);
    // Pedro has nothing left in this week; Sofia still does.
    expect((await openNotification("pedro", week.id))!.resolvedAt).not.toBeNull();
    expect((await openNotification("sofia", week.id))!.resolvedAt).toBeNull();
    expect(
      (await loadHourApprovals(db(), { memberId: member.get("pedro")!, role: "PM" })).map(
        (w) => w.name,
      ),
    ).not.toContain("Ana Ribeiro");
  });

  it("Sofia approves the last line: week approved and Ana is notified", async () => {
    as("sofia");
    const week = await weekOf("ana", "2026-11-30");
    // A €0 hourly cost in the phase is stored as €0 (it does not fall back to Ana's base cost).
    await testDb.phaseMember.updateMany({
      where: { phaseId: week.lines[2].phaseId!, memberId: member.get("ana") },
      data: { rateCents: 0 },
    });
    expect(await approveWeekAction({ weekId: week.id })).toEqual({ ok: true, weekApproved: true });
    const breiner = await testDb.timeEntry.findMany({ where: { lineId: week.lines[2].id } });
    expect(breiner.length).toBeGreaterThan(0);
    expect(breiner.every((e) => e.approvedRateCents === 0)).toBe(true);
    expect((await loadWeek(db(), member.get("ana")!, "2026-11-30")).status).toBe("APPROVED");
    const notified = await testDb.notification.findFirstOrThrow({
      where: { entityId: week.id, type: "HOURS_APPROVED" },
    });
    expect(notified).toMatchObject({ recipientId: member.get("ana") });
    expect(notified.data).toEqual({ by: member.get("sofia"), week: 49 });
    expect((await openNotification("sofia", week.id))!.resolvedAt).not.toBeNull();
    // Nothing else to decide.
    expect(await approveWeekAction({ weekId: week.id })).toEqual({ ok: false, error: "notFound" });
  });
});

describe("Marta's week 48: rejecting a line", () => {
  it("note required; Marta is notified with the note", async () => {
    as("pedro");
    const week = await weekOf("marta", "2026-11-23");
    const boavista = week.lines[1].id;
    expect(await rejectLineAction({ weekId: week.id, lineId: boavista, note: "  " })).toEqual({
      ok: false,
      error: "noteRequired",
    });
    expect(
      await rejectLineAction({
        weekId: week.id,
        lineId: boavista,
        note: "Estas horas são da fase Estudo prévio.",
      }),
    ).toEqual({ ok: true });

    const entries = await testDb.timeEntry.findMany({ where: { lineId: boavista } });
    expect(entries.every((e) => e.status === "REJECTED")).toBe(true);
    expect(entries[0].decisionNote).toBe("Estas horas são da fase Estudo prévio.");
    const notified = await testDb.notification.findFirstOrThrow({
      where: { entityId: week.id, type: "HOURS_REJECTED" },
    });
    expect(notified).toMatchObject({ recipientId: member.get("marta") });
    expect(notified.data).toEqual({
      by: member.get("pedro"),
      week: 48,
      lines: 1,
      note: "Estas horas são da fase Estudo prévio.",
    });
    // Already rejected: it is not rejected again.
    expect(await rejectLineAction({ weekId: week.id, lineId: boavista, note: "x" })).toEqual({
      ok: false,
      error: "notFound",
    });
  });

  it("approving the remaining ones does not approve the week; the rejected line opens in the grid", async () => {
    as("pedro");
    const week = await weekOf("marta", "2026-11-23");
    expect(await approveWeekAction({ weekId: week.id })).toEqual({ ok: true, weekApproved: false });
    const view = await loadWeek(db(), member.get("marta")!, "2026-11-23");
    expect(view.status).toBe("REJECTED");
    expect(view.lines[1]).toMatchObject({
      status: "REJECTED",
      rejectionNotes: ["Estas horas são da fase Estudo prévio."],
    });
    // The days of the rejected line open on every line, to move hours from one phase to another
    // (decided on 6 Nov 2026).
    const rejectedDays = view.lines[1].cells.filter((c) => c.status === "REJECTED");
    expect(rejectedDays.length).toBeGreaterThan(0);
    expect(view.editableDays).toEqual(
      view.days
        .filter((d) => d.maxTenths > 0 && rejectedDays.some((c) => c.date === d.date))
        .map((d) => d.date),
    );
    // The card leaves Pedro's and the admin's lists (nothing to decide).
    for (const who of ["pedro", "carlos"] as const) {
      const approver = { memberId: member.get(who)!, role: ROLES[who] };
      expect((await loadHourApprovals(db(), approver)).map((w) => w.name)).not.toContain(
        "Marta Silva",
      );
      expect((await openNotification(who, week.id))!.resolvedAt).not.toBeNull();
    }
  });
});

describe("who can decide", () => {
  it("nobody decides their own work or lines that are not theirs to decide", async () => {
    const pedroWeek = await weekOf("pedro", "2026-11-30");
    as("pedro");
    expect(await approveWeekAction({ weekId: pedroWeek.id })).toEqual({
      ok: false,
      error: "notFound",
    });
    // Sofia is not the PM of Freixo or Muro.
    as("sofia");
    expect(await approveWeekAction({ weekId: pedroWeek.id })).toEqual({
      ok: false,
      error: "notFound",
    });
    // A user has no access to Approvals.
    as("ana");
    expect(await approveWeekAction({ weekId: pedroWeek.id })).toEqual({
      ok: false,
      error: "generic",
    });
  });

  it("the admin approves Pedro's PM hours", async () => {
    as("carlos");
    const week = await weekOf("pedro", "2026-11-30");
    expect(await approveWeekAction({ weekId: week.id })).toEqual({ ok: true, weekApproved: true });
  });
});

describe("unlocks", () => {
  it("Pedro unlocks 25 and 26 Nov for João: the days reopen and João is notified", async () => {
    const request = await testDb.unlockRequest.findFirstOrThrow({
      where: { memberId: member.get("joao"), status: "SUBMITTED" },
    });
    as("sofia");
    expect(await approveUnlockAction({ id: request.id })).toEqual({ ok: false, error: "notFound" });

    as("pedro");
    expect(await approveUnlockAction({ id: request.id })).toEqual({ ok: true });
    expect(
      await testDb.unlockRequest.findUniqueOrThrow({ where: { id: request.id } }),
    ).toMatchObject({
      status: "APPROVED",
      decidedById: member.get("pedro"),
      closedAt: null,
    });
    const view = await loadWeek(db(), member.get("joao")!, "2026-11-23");
    expect(view.editableDays).toEqual(["2026-11-25", "2026-11-26"]);
    const reopened = await testDb.timeEntry.findMany({
      where: {
        memberId: member.get("joao"),
        date: { in: [new Date("2026-11-25"), new Date("2026-11-26")] },
      },
    });
    expect(reopened.length).toBeGreaterThan(0);
    for (const entry of reopened) {
      expect(entry).toMatchObject({ status: "DRAFT", approvedRateCents: null, decidedById: null });
    }
    const decided = await testDb.notification.findFirstOrThrow({
      where: { entityId: request.id, type: "UNLOCK_DECIDED" },
    });
    expect(decided).toMatchObject({ recipientId: member.get("joao") });
    expect(decided.data).toMatchObject({
      decision: "APPROVED",
      from: "2026-11-25",
      to: "2026-11-26",
    });
    expect(
      await testDb.notification.count({
        where: { entityId: request.id, type: "UNLOCK_REQUESTED", resolvedAt: null },
      }),
    ).toBe(0);
    // Already decided: it is not decided again.
    expect(await approveUnlockAction({ id: request.id })).toEqual({ ok: false, error: "notFound" });
  });

  it("a week with unlocked days leaves Approvals until it is submitted again", async () => {
    // 6 Nov 2026 trial: after unlocking, the PM still saw the week with those days' old hours and
    // could approve it.
    const week = await weekOf("joao", "2026-11-30");
    const freixo = await testDb.timesheetLine.findFirstOrThrow({
      where: { weekId: week.id, phase: { project: { code: "2026-014" } } },
    });
    as("joao");
    expect(
      await requestUnlockAction({
        monday: "2026-11-30",
        phaseId: freixo.phaseId,
        dates: ["2026-12-02"],
        reason: "Fase errada",
      }),
    ).toMatchObject({ ok: true });
    const request = await testDb.unlockRequest.findFirstOrThrow({
      where: { memberId: member.get("joao"), reason: "Fase errada" },
    });

    as("pedro");
    const before = await loadHourApprovals(db(), { memberId: member.get("pedro")!, role: "PM" });
    expect(before.some((w) => w.weekId === week.id)).toBe(true);
    expect(await approveUnlockAction({ id: request.id })).toEqual({ ok: true });
    const after = await loadHourApprovals(db(), { memberId: member.get("pedro")!, role: "PM" });
    expect(after.some((w) => w.weekId === week.id)).toBe(false);
    expect(await approveWeekAction({ weekId: week.id })).toEqual({ ok: false, error: "notFound" });
    expect(
      await testDb.notification.count({
        where: { entityId: week.id, type: "HOURS_SUBMITTED", resolvedAt: null },
      }),
    ).toBe(0);
  });

  it("refusing requires a reason, which goes to whoever asked", async () => {
    const week = await weekOf("ana", "2026-11-30");
    const request = await testDb.unlockRequest.create({
      data: {
        companyId,
        memberId: member.get("ana")!,
        phaseId: week.lines[0].phaseId!,
        startDate: new Date("2026-12-02"),
        endDate: new Date("2026-12-02"),
        reason: "Quero mudar uma hora",
      },
    });
    as("carlos");
    expect(await rejectUnlockAction({ id: request.id, note: "" })).toEqual({
      ok: false,
      error: "noteRequired",
    });
    expect(
      await rejectUnlockAction({ id: request.id, note: "A semana já está aprovada e fechada." }),
    ).toEqual({ ok: true });
    expect(
      await testDb.unlockRequest.findUniqueOrThrow({ where: { id: request.id } }),
    ).toMatchObject({
      status: "REJECTED",
      decisionNote: "A semana já está aprovada e fechada.",
    });
    const decided = await testDb.notification.findFirstOrThrow({
      where: { entityId: request.id, type: "UNLOCK_DECIDED" },
    });
    expect(decided.data).toMatchObject({
      decision: "REJECTED",
      note: "A semana já está aprovada e fechada.",
    });
    expect((await loadWeek(db(), member.get("ana")!, "2026-11-30")).editableDays).toEqual([]);
  });
});

describe("vacation and absences", () => {
  it("only the admin decides; Ana's vacation is approved", async () => {
    const vacation = await testDb.absenceRequest.findFirstOrThrow({
      where: { memberId: member.get("ana"), status: "SUBMITTED" },
    });
    as("pedro");
    expect(await approveAbsenceAction({ id: vacation.id })).toEqual({
      ok: false,
      error: "notFound",
    });
    as("carlos");
    expect(await approveAbsenceAction({ id: vacation.id })).toEqual({ ok: true });

    const year = await loadVacationYear(db(), member.get("ana")!, 2026);
    expect(year.pending).toEqual([]);
    expect(year.approved).toContain("2026-12-28");
    expect(year.balance).toMatchObject({ approvedDays: 22, pendingDays: 0, availableDays: 6 });
    const week = await loadWeek(db(), member.get("ana")!, "2026-12-28");
    expect(week.days.slice(0, 4).map((d) => d.block)).toEqual(Array(4).fill("vacation"));
    const decided = await testDb.notification.findFirstOrThrow({
      where: { entityId: vacation.id, type: "ABSENCE_DECIDED" },
    });
    expect(decided.data).toMatchObject({
      decision: "APPROVED",
      from: "2026-12-28",
      to: "2026-12-31",
    });
    expect(
      await testDb.notification.count({
        where: { entityId: vacation.id, type: "ABSENCE_REQUESTED", resolvedAt: null },
      }),
    ).toBe(0);
  });

  it("João's day off in lieu is refused with a reason and the line can be corrected again", async () => {
    const dayOff = await testDb.absenceRequest.findFirstOrThrow({
      where: { memberId: member.get("joao"), status: "SUBMITTED", lineId: { not: null } },
    });
    as("carlos");
    expect(await rejectAbsenceAction({ id: dayOff.id, note: " " })).toEqual({
      ok: false,
      error: "noteRequired",
    });
    expect(
      await rejectAbsenceAction({ id: dayOff.id, note: "Nesse dia há entrega do projeto." }),
    ).toEqual({ ok: true });

    const week = await loadWeek(db(), member.get("joao")!, "2026-12-21");
    expect(week.lines[0]).toMatchObject({
      status: "REJECTED",
      rejectionNotes: ["Nesse dia há entrega do projeto."],
    });
    const decided = await testDb.notification.findFirstOrThrow({
      where: { entityId: dayOff.id, type: "ABSENCE_DECIDED" },
    });
    expect(decided.data).toMatchObject({
      decision: "REJECTED",
      note: "Nesse dia há entrega do projeto.",
    });

    // João changes the day and requests again (week 52 is still to come).
    as("joao");
    const { saveCellAction } = await import("./timesheet");
    const lineId = week.lines[0].id;
    expect(
      await saveCellAction({ monday: "2026-12-21", lineId, date: "2026-12-24", hours: "" }),
    ).toEqual({ ok: true });
    expect(
      await saveCellAction({ monday: "2026-12-21", lineId, date: "2026-12-23", hours: "8" }),
    ).toEqual({ ok: true });
    expect(await requestAbsenceAction({ monday: "2026-12-21", lineId })).toMatchObject({
      ok: true,
      from: "2026-12-23",
      to: "2026-12-23",
    });
  });
});

describe("what each person reads in the bell after the decisions", () => {
  const titles = async (who: string) => {
    const { createTranslator } = await import("next-intl");
    const pt = (await import("@/messages/pt.json")).default;
    const { loadNotifications } = await import("@/server/data/notifications");
    const { notificationItems } = await import("@/components/shell/notification-items");
    const t = createTranslator({ locale: "pt", messages: pt, namespace: "Shell.notifications" });
    const views = await loadNotifications(db(), member.get(who)!);
    return notificationItems(views, t, "pt", new Date("2026-12-03T18:00:00Z")).map((item) =>
      item.note ? `${item.title} · “${item.note}”` : item.title,
    );
  };

  it("approved and rejected hours", async () => {
    expect(await titles("ana")).toContain("Semana 49 aprovada por Sofia Almeida");
    expect(await titles("marta")).toContain(
      "Pedro Matos rejeitou 1 linha da semana 48 · “Estas horas são da fase Estudo prévio.”",
    );
  });

  it("approved and refused unlocks", async () => {
    expect(await titles("joao")).toContain("Desbloqueio de 25 e 26 nov aprovado por Pedro Matos");
    expect(await titles("ana")).toContain(
      "Desbloqueio de 2 dez recusado por Carlos Mendes · “A semana já está aprovada e fechada.”",
    );
  });

  it("approved vacation and refused absence", async () => {
    expect(await titles("ana")).toContain("Férias de 28 a 31 dez aprovadas por Carlos Mendes");
    expect(await titles("joao")).toContain(
      "Ausência (Dia cedido) de 24 dez recusada por Carlos Mendes · “Nesse dia há entrega do projeto.”",
    );
  });
});

describe("correcting Marta's rejected line (week 48)", () => {
  const M = "2026-11-23";

  it("the rejected days are open on every line; the others are not", async () => {
    as("marta");
    const view = await loadWeek(db(), member.get("marta")!, M);
    const [approved, rejected] = view.lines;
    expect(approved.status).toBe("APPROVED");
    expect(rejected.status).toBe("REJECTED");
    // Wednesday 25: the rejected line had no hours, so the day did not open; the rejected line no
    // longer opens its approved days.
    expect(view.editableDays).not.toContain("2026-11-25");
    for (const line of [approved, rejected]) {
      expect(
        await saveCellAction({ monday: M, lineId: line.id, date: "2026-11-25", hours: "1" }),
      ).toEqual({ ok: false, error: "locked" });
    }
    // Monday 23: move the rejected line's 2 h to the other one.
    const monday = (line: typeof approved) => line.cells.find((c) => c.date === M)!.tenths;
    const moved = monday(rejected);
    expect(moved).toBeGreaterThan(0);
    expect(await saveCellAction({ monday: M, lineId: rejected.id, date: M, hours: "" })).toEqual({
      ok: true,
    });
    expect((await loadWeek(db(), member.get("marta")!, M)).editableDays).toContain(M);
    const hours = String((monday(approved) + moved) / 10);
    expect(await saveCellAction({ monday: M, lineId: approved.id, date: M, hours })).toEqual({
      ok: true,
    });
  });

  it("on reopened days a line can be added and removed (decision D5)", async () => {
    as("marta");
    const activity = await testDb.internalActivity.findFirstOrThrow({
      where: { companyId, archivedAt: null },
    });
    const target = { kind: "internal", internalActivityId: activity.id, name: activity.name };
    const added = await addLineAction({ monday: M, target });
    expect(added).toMatchObject({ ok: true, lines: [{ target: { kind: "internal" } }] });
    const lineId = added.ok ? added.lines[0].id : "";
    expect(await removeLineAction({ monday: M, lineId })).toEqual({ ok: true });
  });

  it("submitting again closes the reopened days", async () => {
    as("marta");
    expect(await submitWeekAction({ monday: M })).toEqual({ ok: true, autoApproved: false });
    const after = await loadWeek(db(), member.get("marta")!, M);
    expect(after.editableDays).toEqual([]);
    const week = await testDb.timesheetWeek.findUniqueOrThrow({ where: { id: after.weekId! } });
    expect(week.reopenedDates).toEqual([]);
    expect(
      await addLineAction({
        monday: M,
        target: { kind: "internal", internalActivityId: "x", name: "x" },
      }),
    ).toEqual({ ok: false, error: "locked" });
  });
});

describe("unlock in a week with an absence pending a decision", () => {
  const M = "2027-02-01";
  const days = ["2027-02-01", "2027-02-02", "2027-02-03", "2027-02-04"];
  const FRI = "2027-02-05";

  it("the absence request goes back to draft and the same one goes out on submitting again", async () => {
    as("ana");
    const freixo = (await loadWeek(db(), member.get("ana")!, "2026-11-30")).lines[0].target;
    if (freixo.kind !== "phase") throw new Error("phase");
    const type = await testDb.absenceType.findFirstOrThrow({
      where: { companyId, systemKey: null, archivedAt: null },
    });
    const work = await addLineAction({ monday: M, target: freixo });
    const away = await addLineAction({
      monday: M,
      target: { kind: "absence", absenceTypeId: type.id, name: type.name },
    });
    const [workId, awayId] = [work, away].map((r) => (r.ok ? r.lines[0].id : ""));
    for (const date of days) {
      expect(await saveCellAction({ monday: M, lineId: workId, date, hours: "8" })).toEqual({
        ok: true,
      });
    }
    expect(await saveCellAction({ monday: M, lineId: awayId, date: FRI, hours: "8" })).toEqual({
      ok: true,
    });
    expect(await submitWeekAction({ monday: M })).toEqual({ ok: true, autoApproved: false });
    const request = await testDb.absenceRequest.findFirstOrThrow({ where: { lineId: awayId } });
    expect(request.status).toBe("SUBMITTED");

    // Friday's unlock, approved by Freixo's PM.
    expect(
      await requestUnlockAction({
        monday: M,
        phaseId: freixo.phaseId,
        dates: [FRI],
        reason: "Afinal trabalhei",
      }),
    ).toMatchObject({ ok: true });
    const unlock = await testDb.unlockRequest.findFirstOrThrow({
      where: { memberId: member.get("ana"), reason: "Afinal trabalhei" },
    });
    as("pedro");
    expect(await approveUnlockAction({ id: unlock.id })).toEqual({ ok: true });

    // The absence request leaves the admin's Approvals and its notice becomes resolved.
    expect(
      await testDb.absenceRequest.findUniqueOrThrow({ where: { id: request.id } }),
    ).toMatchObject({ status: "DRAFT" });
    const { loadAbsenceApprovals } = await import("@/server/data/approvals");
    const admin = { memberId: member.get("carlos")!, role: "ADMIN" as const };
    expect((await loadAbsenceApprovals(db(), admin)).map((a) => a.id)).not.toContain(request.id);
    expect(
      await testDb.notification.count({
        where: { entityId: request.id, type: "ABSENCE_REQUESTED", resolvedAt: null },
      }),
    ).toBe(0);

    // Submits again: the same request, pending again; a second one is not created.
    as("ana");
    expect(await submitWeekAction({ monday: M })).toEqual({ ok: true, autoApproved: false });
    const requests = await testDb.absenceRequest.findMany({ where: { lineId: awayId } });
    expect(requests.map((r) => [r.id, r.status])).toEqual([[request.id, "SUBMITTED"]]);
    expect((await loadAbsenceApprovals(db(), admin)).map((a) => a.id)).toContain(request.id);
  });
});
