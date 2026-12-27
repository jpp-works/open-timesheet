import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { PGlite } from "@electric-sql/pglite";
import { PrismaPGlite } from "pglite-prisma-adapter";
import { PrismaClient } from "@/generated/prisma/client";
import { createDemoCopy } from "@/server/demo/copies";
import { setDemoClock } from "./src/clock";

// At build time, prepares the demo database with the sample company already in it (the app's
// migrations and seed). The page only opens it: creating it on every visit took over 20 seconds on
// a phone. It also gives every visit the same project addresses.

async function main() {
  setDemoClock();
  const root = path.resolve(__dirname, "..");
  const database = new PGlite();
  await database.waitReady;
  const migrations = path.join(root, "prisma/migrations");
  for (const entry of readdirSync(migrations, { withFileTypes: true }).sort((a, b) =>
    a.name < b.name ? -1 : 1,
  ))
    if (entry.isDirectory())
      await database.exec(readFileSync(path.join(migrations, entry.name, "migration.sql"), "utf8"));

  const prisma = new PrismaClient({ adapter: new PrismaPGlite(database) });
  const { companyId } = await createDemoCopy(prisma, new Date());
  // The app's copy expires 2 hours after last use; here it lasts as long as the page exists.
  await prisma.company.update({
    where: { id: companyId },
    data: { demoExpiresAt: new Date("2100-01-01") },
  });

  // Without the template databases or the already applied write-ahead log (WAL), the file is a
  // third of the size.
  await database.exec(
    "UPDATE pg_database SET datistemplate = false WHERE datname <> current_database()",
  );
  const others = await database.query<{ datname: string }>(
    "SELECT datname FROM pg_database WHERE datname <> current_database()",
  );
  for (const { datname } of others.rows) await database.exec(`DROP DATABASE "${datname}"`);
  await database.exec("VACUUM FULL ANALYZE");
  await database.exec("SET wal_recycle = off");
  await database.exec("SELECT pg_switch_wal()");
  await database.exec("CHECKPOINT");
  await database.exec("CHECKPOINT");

  const generated = path.join(root, "demo/generated");
  mkdirSync(generated, { recursive: true });
  const data = Buffer.from(await (await database.dumpDataDir("gzip")).arrayBuffer());
  writeFileSync(path.join(generated, "example.data"), data);
  // The PostgreSQL engine already compressed: not every host compresses these files, and this way 5
  // MB are downloaded instead of 16.
  const engine = path.join(root, "node_modules/@electric-sql/pglite/dist");
  for (const [from, to] of [
    ["pglite.wasm", "postgres.data"],
    ["pglite.data", "postgres-files.data"],
  ] as const)
    writeFileSync(
      path.join(generated, to),
      gzipSync(readFileSync(path.join(engine, from)), { level: 9 }),
    );
  console.log(`Sample database: ${(data.length / 1e6).toFixed(1)} MB`);
  process.exit(0);
}

void main();
