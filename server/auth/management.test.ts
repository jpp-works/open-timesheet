import { describe, expect, it } from "vitest";
import { managementTabsFor, resolveManagementTab } from "./management";

describe("Management tabs", () => {
  it("the admin sees all four; the PM only Projects and phases; the user none", () => {
    expect(managementTabsFor("ADMIN")).toEqual([
      "utilizadores",
      "projetos",
      "calendario",
      "definicoes",
    ]);
    expect(managementTabsFor("PM")).toEqual(["projetos"]);
    expect(managementTabsFor("USER")).toEqual([]);
  });

  it("a tab the person cannot see opens the first one they can", () => {
    expect(resolveManagementTab("ADMIN", "definicoes")).toBe("definicoes");
    expect(resolveManagementTab("ADMIN", null)).toBe("utilizadores");
    expect(resolveManagementTab("PM", "utilizadores")).toBe("projetos");
    expect(resolveManagementTab("USER", "projetos")).toBeNull();
  });
});
