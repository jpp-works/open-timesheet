import { describe, expect, it } from "vitest";
import { decides, type Approver } from "./approvals";

// Who decides each person's work (docs/SPECIFICATION.md, "Who approves what"). Table written before
// the rule moved to server/auth/permissions.ts: it has to give the same result before and after.

const FREIXO = "project-freixo"; // PM: Pedro
const SHARED = "project-partilhado"; // PM: Pedro and Sofia
const BOAVISTA = "project-boavista"; // PM: Carlos (admin)
const ESCOLA = "project-escola"; // Ana (User role) registered as PM: the app does not allow it

const pms = new Map<string, Set<string>>([
  [FREIXO, new Set(["pedro"])],
  [SHARED, new Set(["pedro", "sofia"])],
  [BOAVISTA, new Set(["carlos"])],
  [ESCOLA, new Set(["ana"])],
]);

const carlos: Approver = { memberId: "carlos", role: "ADMIN" };
const pedro: Approver = { memberId: "pedro", role: "PM" };
const sofia: Approver = { memberId: "sofia", role: "PM" };
const ana: Approver = { memberId: "ana", role: "USER" };

type Case = [
  label: string,
  approver: Approver,
  owner: string,
  projectId: string | null,
  ok: boolean,
];

const CASES: Case[] = [
  ["admin: team hours on a project", carlos, "ana", FREIXO, true],
  ["admin: a PM's hours on their own project", carlos, "pedro", FREIXO, true],
  ["admin: their own work, never", carlos, "carlos", BOAVISTA, false],
  ["admin: someone else's internal activity", carlos, "ana", null, true],
  ["admin: their own internal activity, never", carlos, "carlos", null, false],
  ["admin who is PM of the project: team hours", carlos, "ana", BOAVISTA, true],
  ["PM: team hours on their project", pedro, "ana", FREIXO, true],
  ["PM: hours on another PM's project, never", sofia, "ana", FREIXO, false],
  [
    "PM: another PM's hours on their project (the other is not its PM)",
    pedro,
    "sofia",
    FREIXO,
    true,
  ],
  ["PM: their own hours, never", pedro, "pedro", FREIXO, false],
  ["PM: someone else's internal activity, never", pedro, "ana", null, false],
  ["two PMs on the same project: one does not decide the other", sofia, "pedro", SHARED, false],
  ["two PMs on the same project: the admin decides", carlos, "pedro", SHARED, true],
  ["two PMs on the same project: the team belongs to both", sofia, "ana", SHARED, true],
  ["user: never decides", ana, "pedro", FREIXO, false],
  ["user: not even internal activities", ana, "pedro", null, false],
  // The only difference from the old rule (which said yes); it is not visible in the app, because
  // the loaders already returned nothing to the User.
  ["user registered as PM: does not decide either", ana, "marta", ESCOLA, false],
];

describe("who decides each person's work", () => {
  it.each(CASES)("%s", (_label, approver, owner, projectId, ok) => {
    expect(decides(approver, pms, owner, projectId, "hours.approve")).toBe(ok);
    expect(decides(approver, pms, owner, projectId, "unlock.decide")).toBe(ok);
  });
});
