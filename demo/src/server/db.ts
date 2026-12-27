import { PGlite } from "@electric-sql/pglite";
import { PrismaPGlite } from "pglite-prisma-adapter";
import { PrismaClient } from "@/generated/prisma/client";
import { scopeToCompany } from "@/server/data/scoped";
// Built by demo/snapshot.ts: the app's tables and the sample company.
import example from "../../generated/example.data?url";
// The PostgreSQL engine, compressed (also by demo/snapshot.ts).
import postgresFiles from "../../generated/postgres-files.data?url";
import postgres from "../../generated/postgres.data?url";

// Instead of a PostgreSQL server, a PostgreSQL inside the page, in memory: it disappears on closing
// or reloading.

export let prisma: PrismaClient;

async function download(url: string) {
  const response = await fetch(url);
  if (!response.ok || !response.body) throw new Error(`${url}: ${response.status}`);
  return response;
}

async function unpacked(url: string, type: string) {
  const { body } = await download(url);
  return new Response(body!.pipeThrough(new DecompressionStream("gzip")), {
    headers: { "Content-Type": type },
  });
}

export async function openDatabase() {
  // All at once, including the Prisma engine, which would otherwise only come with the first query.
  const [pgliteWasmModule, fsBundle, data] = await Promise.all([
    WebAssembly.compileStreaming(unpacked(postgres, "application/wasm")),
    unpacked(postgresFiles, "application/octet-stream").then((files) => files.blob()),
    download(example).then((response) => response.arrayBuffer()),
    import("@prisma/client/runtime/query_compiler_fast_bg.postgresql.wasm-base64.mjs"),
  ]);
  const database = new PGlite({
    pgliteWasmModule,
    fsBundle,
    loadDataDir: new Blob([data], { type: "application/x-gzip" }),
  });
  await database.waitReady;
  prisma = new PrismaClient({ adapter: new PrismaPGlite(database) });
}

export const forCompany = (companyId: string) => scopeToCompany(prisma, companyId);
