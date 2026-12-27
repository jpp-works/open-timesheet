import { addDays, isIsoDate, type IsoDate } from "@/lib/dates";
import type { Bucket } from "@/server/storage";
import { decryptBackup, encryptBackup, keyFingerprint, parseBackupKey } from "./backup-crypto";

// Scheduled job (Phase 10 decisions): Railway's Hobby plan has no copies of the PostgreSQL disk, so
// every night a pg_dump (custom format, restored with pg_restore) goes to the base-de-dados-copia
// bucket. 14 days are kept; a second run on the same day replaces that day's copy.
//
// Since 22 Nov 2026 the copy is encrypted (server/jobs/backup-crypto.ts): `.dump.enc`. The old
// unencrypted ones (`.dump`) are deleted by themselves after the 14 days.

export const DATABASE_BACKUP_DAYS = 14;
const PREFIX = "base-de-dados/";

export type BackupBucket = Pick<Bucket, "list" | "put" | "remove">;
export type DatabaseBackupResult = {
  key: string;
  size: number;
  removed: string[];
  /** Fingerprint of the key used (to compare with the one in the password manager). */
  fingerprint: string;
};

export function backupKey(day: IsoDate): string {
  return `${PREFIX}${day}.dump.enc`;
}

/** The copies older than `days` days (today's counts as the first). */
export function expiredBackups(
  keys: string[],
  today: IsoDate,
  days = DATABASE_BACKUP_DAYS,
): string[] {
  const oldest = addDays(today, -(days - 1));
  return keys.filter((key) => {
    const match = /^base-de-dados\/(\d{4}-\d{2}-\d{2})\.dump(\.enc)?$/.exec(key);
    // Only this job's copies are deleted; the rest of the bucket is not its business.
    return match !== null && isIsoDate(match[1]!) && match[1]! < oldest;
  });
}

export async function backupDatabase(
  dump: () => Promise<Uint8Array>,
  bucket: BackupBucket,
  today: IsoDate,
  /** The text of DATABASE_BACKUP_KEY. Without a valid key there is no copy (never unencrypted). */
  keyText: string | undefined,
  encrypt = encryptBackup,
): Promise<DatabaseBackupResult> {
  // The key is validated before pg_dump: without it, it fails at once, without touching the bucket.
  const secret = parseBackupKey(keyText);
  const plain = await dump();
  if (plain.length === 0) throw new Error("pg_dump returned nothing.");
  const body = encrypt(plain, secret);
  // Before sending, confirms that the copy decrypts and gives the same dump.
  if (!Buffer.from(decryptBackup(body, secret)).equals(Buffer.from(plain))) {
    throw new Error("The encrypted copy does not give the same dump: it was not sent.");
  }
  const key = backupKey(today);
  await bucket.put(key, { body, contentType: "application/octet-stream" });
  // The old ones are only deleted after the new one is stored.
  const removed = expiredBackups(
    (await bucket.list()).map((f) => f.key),
    today,
  );
  if (removed.length > 0) await bucket.remove(removed);
  return { key, size: body.length, removed, fingerprint: keyFingerprint(secret) };
}
