// Key for the database copies (docs/HOSTING.md).
// - pnpm backup:new-key: prints a new key and its fingerprint.
// - pnpm backup:key-fingerprint: asks for the key (pasted in the console, not as an argument, so it
// does not stay in the history) and prints its fingerprint.
import { createInterface } from "node:readline/promises";
import { keyFingerprint, newBackupKey, parseBackupKey } from "../server/jobs/backup-crypto";

async function main() {
  const mode = process.argv[2];
  if (mode === "new") {
    const key = newBackupKey();
    console.log(`New key: ${key}`);
    console.log(`Fingerprint: ${keyFingerprint(parseBackupKey(key))}`);
    console.log(
      "Keep it in a password manager and set it as DATABASE_BACKUP_KEY in the daily job.",
    );
    return;
  }
  if (mode === "fingerprint") {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const text = await rl.question("Paste the key and press Enter: ");
    rl.close();
    console.log(`Fingerprint: ${keyFingerprint(parseBackupKey(text))}`);
    return;
  }
  throw new Error("Usage: backup-key.ts new | fingerprint");
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Error.");
  process.exit(1);
});
