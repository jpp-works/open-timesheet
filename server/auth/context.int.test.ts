import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { seedDeveloper, seedExampleCompany, seedOtherCompanies } from "@/prisma/seed/write";
import { resetTestDb, testDb } from "@/tests/integration/db";
import { ctxCan, loadCtxForUser } from "./context";

const userId = async (email: string) =>
  (await testDb.user.findUniqueOrThrow({ where: { email } })).id;
const ctxOf = async (email: string) => loadCtxForUser(testDb, await userId(email));

beforeAll(async () => {
  await resetTestDb();
  await seedExampleCompany(testDb);
  await seedOtherCompanies(testDb);
  await seedDeveloper(testDb, "developer@timesheet.local", "Timesheet2026!");
}, 120_000);

afterAll(async () => {
  await testDb.$disconnect();
});

describe("session context", () => {
  it("PM: role, company and the projects where they are PM", async () => {
    const pedro = await ctxOf("pedro.matos@empresa.example");
    expect(pedro?.kind).toBe("member");
    if (pedro?.kind !== "member") return;
    expect(pedro.role).toBe("PM");
    expect(pedro.companyName).toBe("Engenharia Exemplo, Lda.");

    const projects = await testDb.project.findMany({
      where: { id: { in: [...pedro.managedProjectIds] } },
    });
    expect(projects.map((p) => p.code).sort()).toEqual(["2026-011", "2026-014", "2026-021"]);

    const freixo = projects.find((p) => p.code === "2026-014")!;
    const breiner = await testDb.project.findFirstOrThrow({
      where: { code: "2026-009", companyId: pedro.companyId },
    });
    expect(ctxCan(pedro, "finance.view", { projectId: freixo.id })).toBe(true);
    expect(ctxCan(pedro, "finance.view", { projectId: breiner.id })).toBe(false);
  });

  it("user and admin", async () => {
    expect((await ctxOf("ana.ribeiro@empresa.example"))?.role).toBe("USER");
    expect((await ctxOf("carlos.mendes@empresa.example"))?.role).toBe("ADMIN");
  });

  it("invited: gets in, but has to set the password", async () => {
    const ines = await ctxOf("ines.lopes@empresa.example");
    expect(ines?.mustChangePassword).toBe(true);
  });

  it("inactive and suspended company: no context", async () => {
    expect(await ctxOf("tiago.faria@empresa.example")).toBeNull();
    expect(await ctxOf("paula.reis@hidrovouga.pt")).toBeNull();
  });

  it("developer: no company and only the platform panel", async () => {
    const dev = await ctxOf("developer@timesheet.local");
    expect(dev?.kind).toBe("developer");
    expect(dev?.memberId).toBeNull();
    expect(dev && ctxCan(dev, "platform.companies")).toBe(true);
    expect(dev && ctxCan(dev, "timesheet.own")).toBe(false);
  });

  it("user that does not exist: no context", async () => {
    expect(await loadCtxForUser(testDb, "nao-existe")).toBeNull();
  });
});
