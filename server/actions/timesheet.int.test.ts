import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { seedExampleCompany, seedOtherCompanies } from "@/prisma/seed/write";
import { resetTestDb, testDb } from "@/tests/integration/db";

// Writing to the grid: the actions with the seeded test database and the session mocked.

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
  addLineAction,
  copyPreviousWeekAction,
  removeLineAction,
  requestAbsenceAction,
  requestUnlockAction,
  saveCellAction,
  submitWeekAction,
} = await import("./timesheet");
const { loadWeek } = await import("@/server/data/timesheet");
const { scopeToCompany } = await import("@/server/data/scoped");

let companyId: string;
let otherCompanyId: string;
let member: Map<string, string>;
const W49 = "2026-11-30";
const W50 = "2026-12-07";

const ROLES: Record<string, string> = { carlos: "ADMIN", pedro: "PM", sofia: "PM", rui: "PM" };
const as = (who: string, company = companyId) => {
  session.ctx = {
    kind: "member",
    memberId: member.get(who),
    companyId: company,
    userId: "u",
    role: ROLES[who] ?? "USER",
  };
};
const week = (who: string, monday: string) =>
  loadWeek(scopeToCompany(testDb, companyId), member.get(who)!, monday);

beforeAll(async () => {
  await resetTestDb();
  const seeded = await seedExampleCompany(testDb);
  await seedOtherCompanies(testDb);
  companyId = seeded.companyId;
  member = seeded.memberIds as Map<string, string>;
  otherCompanyId = (await testDb.company.findFirstOrThrow({ where: { id: { not: companyId } } }))
    .id;
}, 120_000);

beforeEach(() => as("ana"));

afterAll(async () => {
  await testDb.$disconnect();
});

describe("Ana's week 50 (not started)", () => {
  let freixo: string;

  it("Add project creates the week and the line", async () => {
    const view49 = await week("ana", W49);
    const target = view49.lines[0].target;
    expect(target.kind).toBe("phase");
    const result = await addLineAction({ monday: W50, target });
    expect(result).toMatchObject({ ok: true, lines: [{ target, totalTenths: 0 }] });
    freixo = result.ok ? result.lines[0].id : "";
    // The same line is not repeated.
    expect(await addLineAction({ monday: W50, target })).toEqual({ ok: true, lines: [] });
  });

  it("saves hours in multiples of 0.5 h, with a comma or a point", async () => {
    expect(await saveCellAction({ monday: W50, lineId: freixo, date: W50, hours: "7,5" })).toEqual({
      ok: true,
    });
    expect(
      await saveCellAction({ monday: W50, lineId: freixo, date: "2026-12-09", hours: "8.0" }),
    ).toEqual({ ok: true });
    const view = await week("ana", W50);
    expect(view.lines[0].cells.map((c) => c.tenths)).toEqual([75, 0, 80, 0, 0, 0, 0]);
    expect(view.check.totalTenths).toBe(75 + 80 + 80); // + 8 Dec public holiday
  });

  it("refuses format, step and daily maximum", async () => {
    const save = (hours: string) =>
      saveCellAction({ monday: W50, lineId: freixo, date: W50, hours });
    expect(await save("7,3")).toEqual({ ok: false, error: "step" });
    expect(await save("abc")).toEqual({ ok: false, error: "format" });
    expect(await save("10,5")).toEqual({ ok: false, error: "dayLimit" });
  });

  it("above 8 h the day is marked as overtime", async () => {
    await saveCellAction({ monday: W50, lineId: freixo, date: W50, hours: "9" });
    const entry = await testDb.timeEntry.findFirstOrThrow({
      where: { lineId: freixo, date: new Date(W50) },
    });
    expect(entry).toMatchObject({ hoursTenths: 90, isOvertime: true, status: "DRAFT" });
    await saveCellAction({ monday: W50, lineId: freixo, date: W50, hours: "8" });
    expect((await testDb.timeEntry.findFirstOrThrow({ where: { id: entry.id } })).isOvertime).toBe(
      false,
    );
  });

  it("public holidays and weekends do not accept hours", async () => {
    for (const date of ["2026-12-08", "2026-12-12"]) {
      expect(await saveCellAction({ monday: W50, lineId: freixo, date, hours: "4" })).toEqual({
        ok: false,
        error: "locked",
      });
    }
  });

  it("clearing the cell removes the entry", async () => {
    await saveCellAction({ monday: W50, lineId: freixo, date: "2026-12-09", hours: "" });
    const view = await week("ana", W50);
    expect(view.lines[0].cells[2].tenths).toBe(0);
    expect(
      await testDb.timeEntry.count({ where: { lineId: freixo, date: new Date("2026-12-09") } }),
    ).toBe(0);
  });

  it("copying the previous week brings the missing lines, without hours", async () => {
    const result = await copyPreviousWeekAction({ monday: W50 });
    expect(result.ok && result.lines.map((l) => l.totalTenths)).toEqual([0, 0]);
    const view = await week("ana", W50);
    expect(view.lines.map((l) => (l.target.kind === "phase" ? l.target.projectCode : ""))).toEqual([
      "2026-014",
      "2026-021",
      "2026-009",
    ]);
  });

  it("absence line: the hours go to absences, in draft", async () => {
    const dayOff = await testDb.absenceType.findFirstOrThrow({
      where: { companyId, name: "Dia cedido" },
    });
    const added = await addLineAction({
      monday: W50,
      target: { kind: "absence", absenceTypeId: dayOff.id },
    });
    const lineId = added.ok ? added.lines[0].id : "";
    await saveCellAction({ monday: W50, lineId, date: "2026-12-11", hours: "8" });
    expect(await testDb.absence.findFirstOrThrow({ where: { lineId } })).toMatchObject({
      hoursTenths: 80,
      status: "DRAFT",
    });
  });

  it("only removes lines without hours", async () => {
    expect(await removeLineAction({ monday: W50, lineId: freixo })).toEqual({
      ok: false,
      error: "locked",
    });
    const view = await week("ana", W50);
    const empty = view.lines.find((l) => l.totalTenths === 0)!;
    expect(await removeLineAction({ monday: W50, lineId: empty.id })).toEqual({ ok: true });
    expect((await week("ana", W50)).lines).toHaveLength(view.lines.length - 1);
  });
});

describe("what cannot be done", () => {
  it("submitted week: does not save or add lines", async () => {
    const view = await week("ana", W49);
    expect(
      await saveCellAction({ monday: W49, lineId: view.lines[0].id, date: W49, hours: "5" }),
    ).toEqual({ ok: false, error: "locked" });
    expect(
      await addLineAction({ monday: W49, target: { kind: "internal", internalActivityId: "x" } }),
    ).toEqual({ ok: false, error: "locked" });
  });

  it("lines from another person or another company", async () => {
    const ana = await week("ana", W49);
    as("joao");
    expect(
      await saveCellAction({ monday: W49, lineId: ana.lines[0].id, date: W49, hours: "1" }),
    ).toEqual({ ok: false, error: "generic" });
    as("ana", otherCompanyId);
    expect(
      await saveCellAction({ monday: W49, lineId: ana.lines[0].id, date: W49, hours: "1" }),
    ).toEqual({ ok: false, error: "generic" });
  });

  it("without a session it does nothing", async () => {
    session.ctx = null;
    expect(await copyPreviousWeekAction({ monday: W50 })).toEqual({ ok: false, error: "generic" });
  });
});

describe("submit week", () => {
  const W51 = "2026-12-14";
  const fill = async (monday: string, lineId: string, dates: string[], hours = "8") => {
    for (const date of dates) {
      expect(await saveCellAction({ monday, lineId, date, hours })).toEqual({ ok: true });
    }
  };
  const lineOf = async (who: string, monday: string, target: object) => {
    const result = await addLineAction({ monday, target });
    if (!result.ok) throw new Error("line");
    return result.ok && result.lines.length
      ? result.lines[0].id
      : (await week(who, monday)).lines[0].id;
  };

  it("incomplete: says how much is missing and does not submit", async () => {
    as("joao");
    const freixo = (await week("joao", W49)).lines[0].target;
    const lineId = await lineOf("joao", W50, freixo);
    await fill(W50, lineId, [W50]);
    expect(await submitWeekAction({ monday: W50 })).toEqual({
      ok: false,
      error: "incomplete",
      missingTenths: 240,
      expectedTenths: 400,
    });
  });

  it("complete: locks the week and notifies the project's PMs", async () => {
    as("joao");
    const view = await week("joao", W50);
    await fill(W50, view.lines[0].id, ["2026-12-09", "2026-12-10", "2026-12-11"]);
    expect(await submitWeekAction({ monday: W50 })).toEqual({ ok: true, autoApproved: false });

    const after = await week("joao", W50);
    expect(after.status).toBe("SUBMITTED");
    expect(after.editableDays).toEqual([]);
    expect(
      await saveCellAction({ monday: W50, lineId: view.lines[0].id, date: W50, hours: "4" }),
    ).toEqual({ ok: false, error: "locked" });
    expect(await submitWeekAction({ monday: W50 })).toEqual({ ok: false, error: "locked" });

    const target = view.lines[0].target;
    const phase = await testDb.phase.findFirstOrThrow({
      where: { id: target.kind === "phase" ? target.phaseId : "" },
    });
    const pms = await testDb.projectManager.findMany({ where: { projectId: phase.projectId } });
    const notified = await testDb.notification.findMany({
      where: { entityId: after.weekId!, type: "HOURS_SUBMITTED" },
    });
    expect(notified.map((n) => n.recipientId).sort()).toEqual(pms.map((p) => p.memberId).sort());
    expect(notified[0].data).toEqual({ by: member.get("joao"), week: 50 });
    expect(
      await testDb.auditLog.count({
        where: { entityId: after.weekId!, action: "timesheet.submitted" },
      }),
    ).toBe(1);
  });

  it("an absence line becomes an absence request for the admin", async () => {
    as("joao");
    const freixo = (await week("joao", W49)).lines[0].target;
    const dayOff = await testDb.absenceType.findFirstOrThrow({
      where: { companyId, name: "Dia cedido" },
    });
    const work = await lineOf("joao", W51, freixo);
    const absence = await lineOf("joao", W51, { kind: "absence", absenceTypeId: dayOff.id });
    await fill(W51, work, ["2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18"]);
    await fill(W51, absence, [W51]);
    expect(await submitWeekAction({ monday: W51 })).toMatchObject({ ok: true });

    const request = await testDb.absenceRequest.findFirstOrThrow({ where: { lineId: absence } });
    expect(request).toMatchObject({ status: "SUBMITTED", startDate: new Date(W51) });
    expect(await testDb.absence.findFirstOrThrow({ where: { lineId: absence } })).toMatchObject({
      status: "SUBMITTED",
      requestId: request.id,
    });
    const notified = await testDb.notification.findMany({
      where: { entityId: request.id, type: "ABSENCE_REQUESTED" },
    });
    expect(notified.map((n) => n.recipientId)).toEqual([member.get("carlos")]);
  });

  it("admin: approved on submission, with the hourly cost stored and no notifications", async () => {
    as("carlos");
    const training = await testDb.internalActivity.findFirstOrThrow({
      where: { companyId, name: "Formação" },
    });
    const lineId = await lineOf("carlos", W50, {
      kind: "internal",
      internalActivityId: training.id,
    });
    await fill(W50, lineId, [W50, "2026-12-09", "2026-12-10", "2026-12-11"]);
    expect(await submitWeekAction({ monday: W50 })).toEqual({ ok: true, autoApproved: true });

    const carlos = await testDb.member.findUniqueOrThrow({ where: { id: member.get("carlos") } });
    const entries = await testDb.timeEntry.findMany({ where: { lineId } });
    expect(entries).toHaveLength(4);
    for (const entry of entries) {
      expect(entry).toMatchObject({
        status: "APPROVED",
        decidedById: carlos.id,
        approvedRateCents: carlos.baseRateCents,
      });
    }
    const view = await week("carlos", W50);
    expect(view.status).toBe("APPROVED");
    expect(await testDb.notification.count({ where: { entityId: view.weekId! } })).toBe(0);
    expect(
      await testDb.auditLog.count({
        where: { entityId: view.weekId!, action: "timesheet.submittedAndApproved" },
      }),
    ).toBe(1);
  });
});

describe("requesting an unlock", () => {
  const phaseOf = async (who: string, code: string) => {
    const line = (await week(who, W49)).lines.find(
      (l) => l.target.kind === "phase" && l.target.projectCode === code,
    )!;
    return line.target.kind === "phase" ? line.target.phaseId : "";
  };

  it("João asks for 2 and 3 Dec on Freixo: it waits and notifies the project's PMs", async () => {
    as("joao");
    const phaseId = await phaseOf("joao", "2026-014");
    const result = await requestUnlockAction({
      monday: W49,
      phaseId,
      dates: ["2026-12-02", "2026-12-03"],
      reason: "Horas na fase errada",
    });
    expect(result).toEqual({ ok: true, approved: false, from: "2026-12-02", to: "2026-12-03" });

    const view = await week("joao", W49);
    expect(view.pendingUnlocks).toEqual([{ from: "2026-12-02", to: "2026-12-03" }]);
    expect(view.editableDays).toEqual([]);
    const request = await testDb.unlockRequest.findFirstOrThrow({
      where: { memberId: member.get("joao"), reason: "Horas na fase errada" },
    });
    const phase = await testDb.phase.findFirstOrThrow({ where: { id: phaseId } });
    const pms = await testDb.projectManager.findMany({ where: { projectId: phase.projectId } });
    const notified = await testDb.notification.findMany({
      where: { entityId: request.id, type: "UNLOCK_REQUESTED" },
    });
    expect(notified.map((n) => n.recipientId).sort()).toEqual(pms.map((p) => p.memberId).sort());

    // The same days are not requested twice.
    expect(
      await requestUnlockAction({ monday: W49, phaseId, dates: ["2026-12-03"], reason: "x" }),
    ).toEqual({ ok: false, error: "alreadyRequested" });
  });

  it("consecutive days (a public holiday in between does not count), with a reason, in a submitted week", async () => {
    as("ana");
    const phaseId = await phaseOf("ana", "2026-014");
    const base = { monday: W49, phaseId, reason: "Corrigir" };
    // 30 Nov and 2 Dec: 1 Dec is a public holiday, so they are consecutive.
    expect(await requestUnlockAction({ ...base, dates: [W49, "2026-12-02"] })).toMatchObject({
      ok: true,
      from: W49,
      to: "2026-12-02",
    });
    expect(await requestUnlockAction({ ...base, reason: "  ", dates: ["2026-12-03"] })).toEqual({
      ok: false,
      error: "reasonRequired",
    });
    as("pedro");
    const pedroPhase = await phaseOf("pedro", "2026-014");
    expect(
      await requestUnlockAction({
        monday: W49,
        phaseId: pedroPhase,
        reason: "x",
        dates: [W49, "2026-12-03"],
      }),
    ).toEqual({ ok: false, error: "notContiguous" });
    // Week not submitted: there is nothing to unlock.
    as("ana");
    expect(
      await requestUnlockAction({ ...base, monday: "2026-12-14", dates: ["2026-12-14"] }),
    ).toEqual({ ok: false, error: "locked" });
  });

  it("the project's PM asks the admins", async () => {
    as("pedro");
    const muro = await phaseOf("pedro", "2026-011");
    const phase = await testDb.phase.findFirstOrThrow({ where: { id: muro } });
    const pms = await testDb.projectManager.findMany({ where: { projectId: phase.projectId } });
    expect(pms.map((p) => p.memberId)).toContain(member.get("pedro"));
    const result = await requestUnlockAction({
      monday: W49,
      phaseId: muro,
      dates: ["2026-12-04"],
      reason: "Faltou uma hora",
    });
    expect(result).toMatchObject({ ok: true, approved: false });
    const request = await testDb.unlockRequest.findFirstOrThrow({
      where: { memberId: member.get("pedro"), reason: "Faltou uma hora" },
    });
    const notified = await testDb.notification.findMany({ where: { entityId: request.id } });
    expect(notified.map((n) => n.recipientId)).toEqual([member.get("carlos")]);
  });

  it("the admin's request is approved and the days go back to draft", async () => {
    // Admin session over João's submitted week (only the role matters here).
    as("joao");
    session.ctx = { ...(session.ctx as object), role: "ADMIN" };
    const phaseId = await phaseOf("joao", "2026-014");
    expect(
      await requestUnlockAction({ monday: W49, phaseId, dates: [W49], reason: "Rever" }),
    ).toMatchObject({ ok: true, approved: true });
    const view = await week("joao", W49);
    expect(view.editableDays).toEqual([W49]);
    expect(view.lines[0].cells[0].status).toBe("DRAFT");
    expect(view.lines[0].cells[2].status).toBe("SUBMITTED");

    // Submitting again closes the unlocked days.
    expect(await submitWeekAction({ monday: W49 })).toMatchObject({ ok: true });
    expect((await week("joao", W49)).editableDays).toEqual([]);
    const unlock = await testDb.unlockRequest.findFirstOrThrow({
      where: { memberId: member.get("joao"), reason: "Rever" },
    });
    expect(unlock.closedAt).not.toBeNull();
  });
});

describe("requesting an absence in a future week", () => {
  const W52 = "2026-12-21";
  const sickLine = async (who: string) => {
    as(who);
    const sick = await testDb.absenceType.findFirstOrThrow({
      where: { companyId, name: "Doença" },
    });
    const added = await addLineAction({
      monday: W52,
      target: { kind: "absence", absenceTypeId: sick.id },
    });
    if (!added.ok) throw new Error("line");
    const lineId = added.lines[0].id;
    expect(await saveCellAction({ monday: W52, lineId, date: "2026-12-22", hours: "8" })).toEqual({
      ok: true,
    });
    expect(await saveCellAction({ monday: W52, lineId, date: "2026-12-23", hours: "8" })).toEqual({
      ok: true,
    });
    return lineId;
  };

  it("Ana asks without submitting the week; the admin is notified and the line closes", async () => {
    const lineId = await sickLine("ana");
    expect(await requestAbsenceAction({ monday: W52, lineId })).toEqual({
      ok: true,
      approved: false,
      from: "2026-12-22",
      to: "2026-12-23",
    });
    const request = await testDb.absenceRequest.findFirstOrThrow({ where: { lineId } });
    expect(request.status).toBe("SUBMITTED");
    const absences = await testDb.absence.findMany({ where: { lineId } });
    expect(absences.map((a) => [a.status, a.requestId])).toEqual([
      ["SUBMITTED", request.id],
      ["SUBMITTED", request.id],
    ]);
    const notified = await testDb.notification.findMany({ where: { entityId: request.id } });
    expect(notified.map((n) => [n.type, n.recipientId])).toEqual([
      ["ABSENCE_REQUESTED", member.get("carlos")],
    ]);

    const view = await week("ana", W52);
    expect(view.submittedAt).toBeNull();
    expect(view.lines.find((l) => l.id === lineId)!.status).toBe("SUBMITTED");
    // Requested: it is neither changed nor requested again.
    expect(await saveCellAction({ monday: W52, lineId, date: "2026-12-22", hours: "4" })).toEqual({
      ok: false,
      error: "locked",
    });
    expect(await requestAbsenceAction({ monday: W52, lineId })).toEqual({
      ok: false,
      error: "locked",
    });
  });

  it("the admin's absence is approved on request", async () => {
    const lineId = await sickLine("carlos");
    expect(await requestAbsenceAction({ monday: W52, lineId })).toMatchObject({
      ok: true,
      approved: true,
    });
    expect(await testDb.absenceRequest.findFirstOrThrow({ where: { lineId } })).toMatchObject({
      status: "APPROVED",
      decidedById: member.get("carlos"),
    });
  });

  it("only in future weeks and only absence lines", async () => {
    as("ana");
    const past = "2026-10-19";
    expect(await requestAbsenceAction({ monday: past, lineId: "x" })).toEqual({
      ok: false,
      error: "notFuture",
    });
    const view = await week("ana", W50);
    const project = view.lines.find((l) => l.target.kind === "phase")!;
    expect(await requestAbsenceAction({ monday: W50, lineId: project.id })).toEqual({
      ok: false,
      error: "generic",
    });
  });
});

describe("closed phase with draft hours", () => {
  const M = "2027-01-11";
  const days = ["2027-01-11", "2027-01-12", "2027-01-13", "2027-01-14", "2027-01-15"];

  it("it does not submit, but the hours can be set to 0", async () => {
    const target = (await week("ana", W49)).lines[0].target;
    if (target.kind !== "phase") throw new Error("phase");
    const added = await addLineAction({ monday: M, target });
    const lineId = added.ok ? added.lines[0].id : "";
    for (const date of days) {
      expect(await saveCellAction({ monday: M, lineId, date, hours: "8" })).toEqual({ ok: true });
    }
    await testDb.phase.update({ where: { id: target.phaseId }, data: { status: "CLOSED" } });
    try {
      expect(await submitWeekAction({ monday: M })).toEqual({
        ok: false,
        error: "phaseClosed",
        phase: `${target.projectCode} · ${target.phaseName}`,
      });
      expect(await saveCellAction({ monday: M, lineId, date: days[0], hours: "4" })).toEqual({
        ok: false,
        error: "locked",
      });
      for (const date of days) {
        expect(await saveCellAction({ monday: M, lineId, date, hours: "" })).toEqual({ ok: true });
      }
      expect((await week("ana", M)).lines[0].totalTenths).toBe(0);
      expect(await removeLineAction({ monday: M, lineId })).toMatchObject({ ok: true });
    } finally {
      await testDb.phase.update({ where: { id: target.phaseId }, data: { status: "ACTIVE" } });
    }
  });
});

describe("a day that becomes blocked with hours in it", () => {
  const M = "2027-01-18";

  it("the cell only accepts 0, and then closes", async () => {
    const target = (await week("ana", W49)).lines[0].target;
    const added = await addLineAction({ monday: M, target });
    const lineId = added.ok ? added.lines[0].id : "";
    const date = "2027-01-20";
    expect(await saveCellAction({ monday: M, lineId, date, hours: "8" })).toEqual({ ok: true });
    // The admin sets the day as a company day outside the action (which now refuses it).
    const day = await testDb.calendarDay.create({
      data: { companyId, type: "COMPANY", name: "Dia da empresa", date: new Date(date) },
    });
    try {
      expect((await week("ana", M)).editableDays).toContain(date);
      expect(await saveCellAction({ monday: M, lineId, date, hours: "4" })).toEqual({
        ok: false,
        error: "dayLimit",
      });
      expect(await saveCellAction({ monday: M, lineId, date, hours: "" })).toEqual({ ok: true });
      expect((await week("ana", M)).editableDays).not.toContain(date);
      expect(await saveCellAction({ monday: M, lineId, date, hours: "4" })).toEqual({
        ok: false,
        error: "locked",
      });
    } finally {
      await testDb.calendarDay.delete({ where: { id: day.id } });
    }
  });
});

describe("submitting again with lines from two PMs", () => {
  const M = "2027-01-25";
  const days = ["2027-01-25", "2027-01-26", "2027-01-27", "2027-01-28", "2027-01-29"];
  const open = (who: string, weekId: string) =>
    testDb.notification.findFirst({
      where: {
        recipientId: member.get(who),
        entityId: weekId,
        type: "HOURS_SUBMITTED",
        resolvedAt: null,
      },
    });

  it("the notice of the PM who has not decided yet stays; an empty line is not submitted again", async () => {
    const { rejectLineAction } = await import("./approvals");
    const targets = (await week("ana", W49)).lines.map((l) => l.target);
    const freixo = await addLineAction({ monday: M, target: targets[0] });
    const breiner = await addLineAction({ monday: M, target: targets[2] });
    const empty = await addLineAction({ monday: M, target: targets[1] });
    const [freixoId, breinerId] = [freixo, breiner].map((r) => (r.ok ? r.lines[0].id : ""));
    expect(empty.ok).toBe(true);
    for (const date of days) {
      for (const lineId of [freixoId, breinerId]) {
        expect(await saveCellAction({ monday: M, lineId, date, hours: "4" })).toEqual({ ok: true });
      }
    }
    expect(await submitWeekAction({ monday: M })).toEqual({ ok: true, autoApproved: false });
    const weekId = (await week("ana", M)).weekId!;
    expect(await open("pedro", weekId)).not.toBeNull();
    expect(await open("sofia", weekId)).not.toBeNull();
    // The empty line does not count as something to submit.
    expect(await submitWeekAction({ monday: M })).toEqual({ ok: false, error: "locked" });

    as("pedro");
    expect(await rejectLineAction({ weekId, lineId: freixoId, note: "Rever" })).toEqual({
      ok: true,
    });
    as("ana");
    expect(
      await saveCellAction({ monday: M, lineId: freixoId, date: days[0], hours: "4" }),
    ).toEqual({ ok: true });
    // With Pedro's line being corrected, Sofia still sees Breiner pending.
    const { loadHourApprovals } = await import("@/server/data/approvals");
    const db = scopeToCompany(testDb, companyId);
    const sofia = await loadHourApprovals(db, { memberId: member.get("sofia")!, role: "PM" });
    expect(sofia.find((w) => w.weekId === weekId)?.lines.map((l) => l.status)).toEqual([
      "SUBMITTED",
    ]);
    expect(await submitWeekAction({ monday: M })).toEqual({ ok: true, autoApproved: false });
    // Sofia has not decided Breiner yet: her notice stays; Pedro gets a new one.
    expect(await open("sofia", weekId)).not.toBeNull();
    expect(await open("pedro", weekId)).not.toBeNull();
  });
});
