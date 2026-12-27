import { describe, expect, it } from "vitest";
import {
  assertCan,
  can,
  CAPABILITIES,
  roleHas,
  PermissionError,
  type Capability,
  type PermissionSubject,
  type Role,
} from "./permissions";

const FREIXO = "project-freixo"; // Pedro is a PM
const BREINER = "project-breiner"; // Sofia is a PM

const subject = (role: Role, memberId: string | null = `member-${role}`, managed: string[] = []) =>
  ({ role, memberId, managedProjectIds: new Set(managed) }) satisfies PermissionSubject;

const user = subject("USER", "ana");
const pedro = subject("PM", "pedro", [FREIXO]);
const admin = subject("ADMIN", "carlos");
const developer = subject("DEVELOPER", null);

// Approved matrix (initial plan, section 3), without scope: "has the capability somewhere".
const MATRIX: Record<Capability, [user: boolean, pm: boolean, admin: boolean, developer: boolean]> =
  {
    "timesheet.own": [true, true, true, false],
    "vacation.request": [true, true, true, false],
    "approvals.access": [false, true, true, false],
    "hours.approve": [false, true, true, false],
    "unlock.decide": [false, true, true, false],
    "absence.decide": [false, false, true, false],
    "internal.approve": [false, false, true, false],
    "finance.view": [false, true, true, false],
    "phase.team.manage": [false, true, true, false],
    "project.manage": [false, false, true, false],
    "export.excel": [false, true, true, false],
    "dashboard.access": [false, true, true, false],
    "dashboard.company": [false, false, true, false],
    "dashboard.byPm": [false, false, true, false],
    "dashboard.myProjects": [false, true, true, false],
    "management.access": [false, true, true, false],
    "members.manage": [false, false, true, false],
    "calendar.manage": [false, false, true, false],
    "settings.manage": [false, false, true, false],
    "platform.companies": [false, false, false, true],
  };

describe("permission matrix", () => {
  it("covers every capability", () => {
    expect(Object.keys(MATRIX).sort()).toEqual([...CAPABILITIES].sort());
  });

  it.each(Object.entries(MATRIX))("%s", (capability, [u, p, a, d]) => {
    const cap = capability as Capability;
    expect(can(user, cap), "Utilizador").toBe(u);
    expect(can(pedro, cap), "PM").toBe(p);
    expect(can(admin, cap), "Admin").toBe(a);
    expect(can(developer, cap), "Developer").toBe(d);
  });
});

describe("roleHas", () => {
  it("gives the same answer as the matrix, without scope, for every role", () => {
    for (const [capability, [u, p, a, d]] of Object.entries(MATRIX)) {
      const cap = capability as Capability;
      expect([roleHas("USER", cap), roleHas("PM", cap), roleHas("ADMIN", cap)], cap).toEqual([
        u,
        p,
        a,
      ]);
      expect(roleHas("DEVELOPER", cap), cap).toBe(d);
    }
  });
});

describe("project scope", () => {
  it("the PM only acts on the projects where they are PM", () => {
    // Decisions about someone's work need its owner.
    const ofAna = { ownerMemberId: "ana", ownerManagesProject: false };
    for (const cap of [
      "hours.approve",
      "unlock.decide",
      "finance.view",
      "phase.team.manage",
      "export.excel",
    ] as const) {
      expect(can(pedro, cap, { projectId: FREIXO, ...ofAna }), `${cap} no Freixo`).toBe(true);
      expect(can(pedro, cap, { projectId: BREINER, ...ofAna }), `${cap} no Breiner`).toBe(false);
    }
  });

  it("the admin acts on any project", () => {
    expect(can(admin, "finance.view", { projectId: BREINER })).toBe(true);
    expect(can(admin, "phase.team.manage", { projectId: FREIXO })).toBe(true);
  });

  it("the user does not see the costs of any project, not even their own", () => {
    expect(can(user, "finance.view", { projectId: FREIXO })).toBe(false);
  });

  it("the PM does not manage projects or the company, even on their own projects", () => {
    expect(can(pedro, "project.manage", { projectId: FREIXO })).toBe(false);
    expect(can(pedro, "members.manage")).toBe(false);
    expect(can(pedro, "dashboard.company")).toBe(false);
  });
});

describe("nobody decides on their own work", () => {
  it("the PM does not approve their own hours, not even on their project (the admin approves)", () => {
    const ofPedro = { projectId: FREIXO, ownerMemberId: "pedro", ownerManagesProject: true };
    expect(can(pedro, "hours.approve", ofPedro)).toBe(false);
    expect(can(admin, "hours.approve", ofPedro)).toBe(true);
  });

  it("a PM's hours on another PM's project: that PM approves", () => {
    const sofia = subject("PM", "sofia", [BREINER]);
    const ofPedro = { projectId: BREINER, ownerMemberId: "pedro", ownerManagesProject: false };
    expect(can(sofia, "hours.approve", ofPedro)).toBe(true);
    expect(can(pedro, "hours.approve", ofPedro)).toBe(false);
  });

  it("the PM approves the team's hours on their project", () => {
    expect(
      can(pedro, "hours.approve", {
        projectId: FREIXO,
        ownerMemberId: "ana",
        ownerManagesProject: false,
      }),
    ).toBe(true);
  });

  it("nobody decides their own unlock or their own vacation", () => {
    expect(
      can(pedro, "unlock.decide", {
        projectId: FREIXO,
        ownerMemberId: "pedro",
        ownerManagesProject: true,
      }),
    ).toBe(false);
    expect(can(admin, "absence.decide", { ownerMemberId: "carlos" })).toBe(false);
    expect(can(admin, "absence.decide", { ownerMemberId: "ana" })).toBe(true);
  });
});

describe("decisions about work on a project (audit point 15)", () => {
  // Pedro and Sofia are both PMs of Freixo.
  const sofia = subject("PM", "sofia", [FREIXO]);

  it("on a project with two PMs, one's hours go to the admin, not to the other PM", () => {
    const ofPedro = { projectId: FREIXO, ownerMemberId: "pedro", ownerManagesProject: true };
    expect(can(sofia, "hours.approve", ofPedro)).toBe(false);
    expect(can(admin, "hours.approve", ofPedro)).toBe(true);
  });

  it("the same for unlock requests", () => {
    const ofPedro = { projectId: FREIXO, ownerMemberId: "pedro", ownerManagesProject: true };
    expect(can(sofia, "unlock.decide", ofPedro)).toBe(false);
    expect(can(admin, "unlock.decide", ofPedro)).toBe(true);
  });

  it("nobody approves their own internal activities, not even the admin", () => {
    expect(can(admin, "internal.approve", { ownerMemberId: "carlos" })).toBe(false);
    expect(can(admin, "internal.approve", { ownerMemberId: "ana" })).toBe(true);
  });

  it("without saying whose work it is, nobody decides on a project", () => {
    for (const cap of ["hours.approve", "unlock.decide"] as const) {
      expect(can(pedro, cap, { projectId: FREIXO }), `${cap}, PM`).toBe(false);
      expect(can(admin, cap, { projectId: FREIXO }), `${cap}, admin`).toBe(false);
      expect(
        can(admin, cap, { projectId: FREIXO, ownerMemberId: "ana" }),
        `${cap}, admin sem saber se a Ana é PM`,
      ).toBe(false);
    }
  });
});

describe("developer", () => {
  it("only has the platform panel: no hours, costs or projects", () => {
    const allowed = CAPABILITIES.filter((cap) => can(developer, cap));
    expect(allowed).toEqual(["platform.companies"]);
  });
});

describe("assertCan", () => {
  it("throws PermissionError with the missing capability", () => {
    expect(() => assertCan(user, "finance.view")).toThrow(PermissionError);
    expect(() => assertCan(pedro, "finance.view", { projectId: FREIXO })).not.toThrow();
  });
});
