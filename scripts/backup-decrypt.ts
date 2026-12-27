// Decrypts a database copy in order to restore it (docs/HOSTING.md, "Restoring the database"): pnpm
// backup:decrypt <copy .dump.enc> <output .dump>, with the key in DATABASE_BACKUP_KEY in the
// environment (never typed in the command itself).
import { readFile, writeFile } from "node:fs/promises";
import { decryptBackup, keyFingerprint, parseBackupKey } from "../server/jobs/backup-crypto";

async function main() {
  const [input, output] = process.argv.slice(2);
  if (!input || !output) throw new Error("Usage: pnpm backup:decrypt <input> <output>");
  const key = parseBackupKey(process.env.DATABASE_BACKUP_KEY);
  const dump = decryptBackup(await readFile(input), key);
  await writeFile(output, dump);
  console.log(
    `Decrypted with key ${keyFingerprint(key)}: ${output} (${Math.round(dump.length / 1024)} KB).`,
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Error.");
  process.exit(1);
});
