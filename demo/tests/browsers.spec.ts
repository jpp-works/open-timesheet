import { expect, test } from "@playwright/test";
import { kpi, openDemo, openTab } from "./helpers";

test("opens with the right numbers, changes screen and downloads the Excel file, without errors", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
  page.on("pageerror", (error) => errors.push(String(error)));
  await openDemo(page);
  await expect(kpi(page, "kpi-cost")).toContainText("94 100 €");
  for (const name of ["Horas", "Aprovações", "Gestão", "Dashboard"] as const)
    await openTab(page, name);
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Exportar Excel" }).click(),
  ]);
  expect(download.suggestedFilename()).toBe("timesheet-empresa-2026-12-03.xlsx");
  expect(errors).toEqual([]);
});
