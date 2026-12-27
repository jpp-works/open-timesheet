import { expect, test } from "@playwright/test";

// The site carries code and fonts from other authors: the licences ask for their notices to go
// along.
test("the site includes the licence notices of the libraries and fonts", async ({ request }) => {
  const libraries = await (await request.get("/library-licences.txt")).text();
  for (const name of ["react", "@electric-sql/pglite", "@prisma/client", "exceljs"])
    expect(libraries).toContain(`## ${name} - `);
  const fonts = await (await request.get("/licences.txt")).text();
  expect(fonts).toContain("The Inter Project Authors");
  expect(fonts).toContain("The JetBrains Mono Project Authors");
});
