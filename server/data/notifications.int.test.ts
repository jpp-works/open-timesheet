import { createTranslator } from "next-intl";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { notificationItems } from "@/components/shell/notification-items";
import en from "@/messages/en.json";
import pt from "@/messages/pt.json";
import { seedExampleCompany, seedOtherCompanies } from "@/prisma/seed/write";
import { resetTestDb, testDb } from "@/tests/integration/db";
import {
  countUnreadNotifications,
  loadNotifications,
  markNotificationsRead,
} from "./notifications";
import { scopeToCompany, type ScopedDb } from "./scoped";

// The bell with the seed data (Main.dc.html): Ana has 4 notifications and 1 unread; Pedro has 4
// requests, 3 unread.

const NOW = new Date("2026-12-03T14:00:00Z");
let db: ScopedDb;
let otherDb: ScopedDb;
let ana: string;
let pedro: string;

const titles = async (memberId: string, locale: "pt" | "en" = "pt") => {
  const t = createTranslator({
    locale,
    messages: locale === "pt" ? pt : en,
    namespace: "Shell.notifications",
  });
  return notificationItems(await loadNotifications(db, memberId), t, locale, NOW);
};

beforeAll(async () => {
  await resetTestDb();
  const { companyId, memberIds } = await seedExampleCompany(testDb);
  await seedOtherCompanies(testDb);
  db = scopeToCompany(testDb, companyId);
  const other = await testDb.company.findFirstOrThrow({ where: { id: { not: companyId } } });
  otherDb = scopeToCompany(testDb, other.id);
  ana = memberIds.get("ana")!;
  pedro = memberIds.get("pedro")!;
}, 120_000);

afterAll(async () => {
  await testDb.$disconnect();
});

describe("notifications", () => {
  it("builds Ana's texts as in the prototype", async () => {
    const items = await titles(ana);
    expect(items.map((i) => [i.title, i.when, i.unread])).toEqual([
      ["Férias de 4 dez aprovadas por Carlos Mendes", "Ontem", false],
      ["Semana 47 aprovada por Pedro Matos", "26 nov", false],
      ["Pedro Matos rejeitou 1 linha da semana 47", "25 nov", true],
      ["Desbloqueio de 18 e 19 nov aprovado por Pedro Matos", "20 nov", false],
    ]);
    expect(items[2].note).toMatch(/^As horas de dia 18/);
    // Decisions open the grid on the week of the record.
    expect(items.map((i) => i.href)).toEqual([
      { pathname: "/horas", query: { semana: "2026-W49" } },
      { pathname: "/horas", query: { semana: "2026-W47" } },
      { pathname: "/horas", query: { semana: "2026-W47" } },
      { pathname: "/horas", query: { semana: "2026-W47" } },
    ]);
  });

  it("translates into English", async () => {
    const items = await titles(ana, "en");
    expect(items[0].title).toBe("Time off on Dec 4 approved by Carlos Mendes");
    expect(items[3].title).toBe("Unlock of Nov 18 and 19 approved by Pedro Matos");
  });

  it("shows approvers their pending requests", async () => {
    const items = await titles(pedro);
    expect(items.map((i) => i.title)).toEqual([
      "João Teixeira submeteu a semana 49",
      "João Teixeira pediu o desbloqueio de 25 e 26 nov",
      "Ana Ribeiro submeteu a semana 49",
      "Marta Silva submeteu a semana 48",
    ]);
    expect(items.every((i) => i.href.pathname === "/aprovacoes")).toBe(true);
    expect(await countUnreadNotifications(db, pedro)).toBe(3);
  });

  it("names the absence type when it is not vacation", async () => {
    const carlos = await testDb.member.findFirstOrThrow({
      where: { user: { email: "carlos.mendes@empresa.example" } },
    });
    const items = await titles(carlos.id);
    expect(items.map((i) => i.title)).toContain(
      "João Teixeira pediu uma ausência (Dia cedido): 24 dez",
    );
    expect(items.map((i) => i.title)).toContain("Ana Ribeiro pediu férias: 28 a 31 dez");
  });

  it("a resolved request leaves the bell", async () => {
    const [first] = await loadNotifications(db, pedro);
    await testDb.notification.update({ where: { id: first.id }, data: { resolvedAt: NOW } });
    expect(await loadNotifications(db, pedro)).toHaveLength(3);
    expect(await countUnreadNotifications(db, pedro)).toBe(2);
    await testDb.notification.update({ where: { id: first.id }, data: { resolvedAt: null } });
  });

  it("marking as read only touches the person's own", async () => {
    expect(await markNotificationsRead(db, ana, "all", NOW)).toBe(1);
    expect(await countUnreadNotifications(db, ana)).toBe(0);
    expect(await countUnreadNotifications(db, pedro)).toBe(3);

    // Another person's ids do not count.
    const [pedroFirst] = await loadNotifications(db, pedro);
    expect(await markNotificationsRead(db, ana, [pedroFirst.id], NOW)).toBe(0);
    expect(await markNotificationsRead(db, pedro, [pedroFirst.id], NOW)).toBe(1);
    expect(await countUnreadNotifications(db, pedro)).toBe(2);
  });

  it("another company neither sees nor marks the notifications", async () => {
    expect(await loadNotifications(otherDb, pedro)).toEqual([]);
    expect(await markNotificationsRead(otherDb, pedro, "all", NOW)).toBe(0);
    expect(await countUnreadNotifications(db, pedro)).toBe(2);
  });
});
