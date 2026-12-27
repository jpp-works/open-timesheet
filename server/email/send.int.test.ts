import { readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { seedExampleCompany } from "@/prisma/seed/write";
import { resetTestDb, testDb } from "@/tests/integration/db";

// Emails are never sent to people in a demo copy (docs/ARCHITECTURE.md, rule 8).

const OUTBOX = path.join(tmpdir(), `timesheet-send-${process.pid}.jsonl`);
vi.hoisted(() => {
  process.env.RESEND_API_KEY = "";
});
vi.stubEnv("EMAIL_OUTBOX_FILE", OUTBOX);
vi.mock("@/server/data/db", async () => {
  const { testDb } = await import("@/tests/integration/db");
  return { prisma: testDb };
});

const { sendEmail } = await import("./send");
const { createDemoCopy } = await import("@/server/demo/copies");

const outbox = async () =>
  (await readFile(OUTBOX, "utf8").catch(() => ""))
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as { to: string });

beforeAll(async () => {
  await resetTestDb();
  await seedExampleCompany(testDb);
}, 120_000);

afterAll(async () => {
  await rm(OUTBOX, { force: true });
  await testDb.$disconnect();
});

describe("sending emails", () => {
  it("goes out to people in companies; never to those in a demo copy", async () => {
    const { adminUserId } = await createDemoCopy(testDb, new Date());
    const demo = await testDb.user.findUniqueOrThrow({ where: { id: adminUserId } });
    const email = { subject: "Teste", text: "Olá", kind: "test" };

    await sendEmail({ ...email, to: "ana.ribeiro@empresa.example" });
    await sendEmail({ ...email, to: demo.email });

    expect((await outbox()).map((e) => e.to)).toEqual(["ana.ribeiro@empresa.example"]);
  }, 60_000);
});
