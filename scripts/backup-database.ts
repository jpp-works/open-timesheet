// Scheduled job: daily copy of the database to the base-de-dados-copia bucket (pnpm
// jobs:backup-database). Needs a pg_dump of the same version as the server (18) or newer; in
// production it comes in Dockerfile.jobs. The copy is encrypted with DATABASE_BACKUP_KEY (without
// it, it fails). How to restore: docs/HOSTING.md.
import "dotenv/config";
import { spawn } from "node:child_process";
import { todayInLisbon } from "../lib/dates";
import { backupDatabase } from "../server/jobs/backup-database";
import { databaseBackupBucket } from "../server/storage";

function pgDump(url: string): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      "pg_dump",
      ["--format=custom", "--no-owner", "--no-acl", `--dbname=${url}`],
      {
        stdio: ["ignore", "pipe", "inherit"],
      },
    );
    const chunks: Buffer[] = [];
    child.stdout.on("data", (chunk: Buffer) => chunks.push(chunk));
    child.on("error", reject);
    child.on("close", (code) =>
      code === 0
        ? resolve(new Uint8Array(Buffer.concat(chunks)))
        : reject(new Error(`pg_dump exited with code ${code}.`)),
    );
  });
}

async function main() {
  const bucket = databaseBackupBucket();
  if (!bucket) {
    console.log("No S3_DATABASE_BACKUP_BUCKET: nothing to copy.");
    return;
  }
  const { key, size, removed, fingerprint } = await backupDatabase(
    () => pgDump(process.env.DATABASE_URL ?? ""),
    bucket,
    todayInLisbon(),
    process.env.DATABASE_BACKUP_KEY,
  );
  console.log(
    `Database copy (encrypted, key ${fingerprint}): ${key} (${Math.round(size / 1024)} KB); ${removed.length} old one(s) deleted.`,
  );
}

void main();
