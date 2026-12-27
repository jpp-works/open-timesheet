import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

// Encrypted database copies. The dump has password hashes and session tokens: it leaves the job
// already encrypted, with AES-256-GCM and a 32-byte key (DATABASE_BACKUP_KEY) that should only
// exist in the host's settings and in a password manager. Losing the key means losing the copies.
//
// Format: "TSDB1" (version) + random IV (12 bytes) + ciphertext + GCM tag (16 bytes). The header
// has to be exactly this one and is also included as authenticated data.

const MAGIC = Buffer.from("TSDB1", "ascii");
const IV_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;
const MIN_BYTES = MAGIC.length + IV_BYTES + TAG_BYTES;
/** pg_dump's custom format always starts like this. */
const PG_DUMP_MAGIC = Buffer.from("PGDMP", "ascii");

export class BackupKeyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BackupKeyError";
  }
}

/**
 * The key from the variable's text (plain base64, 32 bytes). Trims spaces and line breaks at the
 * ends (pasting into a dashboard sometimes adds them). The message never shows the key.
 */
export function parseBackupKey(text: string | undefined): Buffer {
  const trimmed = (text ?? "").trim();
  if (trimmed === "")
    throw new BackupKeyError("The key of the copies is missing (DATABASE_BACKUP_KEY).");
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(trimmed) || trimmed.length % 4 !== 0) {
    throw new BackupKeyError("The key of the copies is not in base64.");
  }
  const key = Buffer.from(trimmed, "base64");
  if (key.length !== KEY_BYTES) {
    throw new BackupKeyError(
      `The key of the copies must have ${KEY_BYTES} bytes (it has ${key.length}).`,
    );
  }
  return key;
}

/** A new key, in base64. */
export const newBackupKey = () => randomBytes(KEY_BYTES).toString("base64");

/** The first 8 characters of the key's SHA-256: compares two copies without showing it. */
export const keyFingerprint = (key: Buffer) =>
  createHash("sha256").update(key).digest("hex").slice(0, 8);

export function encryptBackup(dump: Uint8Array, key: Buffer): Uint8Array {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv, { authTagLength: TAG_BYTES });
  cipher.setAAD(MAGIC);
  const body = Buffer.concat([cipher.update(dump), cipher.final()]);
  return new Uint8Array(Buffer.concat([MAGIC, iv, body, cipher.getAuthTag()]));
}

export function decryptBackup(file: Uint8Array, key: Buffer): Uint8Array {
  const data = Buffer.from(file);
  if (data.subarray(0, PG_DUMP_MAGIC.length).equals(PG_DUMP_MAGIC)) {
    throw new Error(
      "This copy is not encrypted (it is an old one): restore it without decrypting.",
    );
  }
  if (data.length < MIN_BYTES || !data.subarray(0, MAGIC.length).equals(MAGIC)) {
    throw new Error("This file is not an encrypted copy of the database.");
  }
  const iv = data.subarray(MAGIC.length, MAGIC.length + IV_BYTES);
  const body = data.subarray(MAGIC.length + IV_BYTES, data.length - TAG_BYTES);
  const tag = data.subarray(data.length - TAG_BYTES);
  const decipher = createDecipheriv("aes-256-gcm", key, iv, { authTagLength: TAG_BYTES });
  decipher.setAAD(MAGIC);
  decipher.setAuthTag(tag);
  try {
    // update() returns text before the tag is checked; only after final() is it known to be right,
    // so nothing leaves here before that.
    const plain = Buffer.concat([decipher.update(body), decipher.final()]);
    return new Uint8Array(plain);
  } catch {
    throw new Error("Could not decrypt the copy: wrong key or damaged file.");
  }
}
