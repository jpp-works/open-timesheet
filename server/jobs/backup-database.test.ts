import { describe, expect, it } from "vitest";
import type { ListedFile, StoredFile } from "@/server/storage";
import {
  decryptBackup,
  encryptBackup,
  keyFingerprint,
  newBackupKey,
  parseBackupKey,
} from "./backup-crypto";
import { backupDatabase, backupKey, expiredBackups, type BackupBucket } from "./backup-database";

function memoryBucket(keys: string[] = []) {
  const files = new Map<string, StoredFile>(
    keys.map((key) => [key, { body: new Uint8Array([1]), contentType: "x" }]),
  );
  const bucket: BackupBucket = {
    async list(): Promise<ListedFile[]> {
      return [...files].map(([key, f]) => ({ key, etag: "", size: f.body.length }));
    },
    async put(key, file) {
      files.set(key, file);
    },
    async remove(removed) {
      for (const key of removed) files.delete(key);
    },
  };
  return { bucket, keys: () => [...files.keys()].sort(), file: (key: string) => files.get(key) };
}

// Since encryption, the call takes the key and the copies are `.dump.enc`.
const KEY_TEXT = newBackupKey();
const DUMP = new Uint8Array([80, 71, 68, 77, 80, 1, 2, 3]); // "PGDMP" + data

describe("expiredBackups", () => {
  it("keeps 14 days, counting today", () => {
    const keys = ["2026-11-05", "2026-10-23", "2026-10-22", "2026-10-01"].map(backupKey);
    expect(expiredBackups(keys, "2026-11-05")).toEqual([
      "base-de-dados/2026-10-22.dump.enc",
      "base-de-dados/2026-10-01.dump.enc",
    ]);
  });

  it("the old unencrypted copies also expire after 14 days", () => {
    const keys = ["base-de-dados/2026-10-23.dump", "base-de-dados/2026-10-22.dump"];
    expect(expiredBackups(keys, "2026-11-05")).toEqual(["base-de-dados/2026-10-22.dump"]);
  });

  it("does not touch what is not a copy from this job", () => {
    const keys = [
      "base-de-dados/notas.txt",
      "outra/2020-01-01.dump",
      "base-de-dados/2020-13-40.dump",
    ];
    expect(expiredBackups(keys, "2026-11-05")).toEqual([]);
  });
});

describe("backupDatabase", () => {
  it("stores today's copy and only then deletes the old ones", async () => {
    const { bucket, keys } = memoryBucket([backupKey("2026-10-01"), backupKey("2026-11-04")]);
    const result = await backupDatabase(async () => DUMP, bucket, "2026-11-05", KEY_TEXT);
    expect(result).toEqual({
      key: "base-de-dados/2026-11-05.dump.enc",
      size: DUMP.length + 33, // header, IV and tag
      removed: ["base-de-dados/2026-10-01.dump.enc"],
      fingerprint: keyFingerprint(parseBackupKey(KEY_TEXT)),
    });
    expect(keys()).toEqual([
      "base-de-dados/2026-11-04.dump.enc",
      "base-de-dados/2026-11-05.dump.enc",
    ]);
  });

  it("if pg_dump fails, it deletes nothing", async () => {
    const { bucket, keys } = memoryBucket([backupKey("2026-10-01")]);
    await expect(
      backupDatabase(async () => new Uint8Array(), bucket, "2026-11-05", KEY_TEXT),
    ).rejects.toThrow();
    expect(keys()).toEqual(["base-de-dados/2026-10-01.dump.enc"]);
  });

  it("what goes to the bucket decrypts with the key and gives the dump", async () => {
    const { bucket, file } = memoryBucket();
    await backupDatabase(async () => DUMP, bucket, "2026-11-05", KEY_TEXT);
    const stored = file("base-de-dados/2026-11-05.dump.enc")!;
    expect(decryptBackup(stored.body, parseBackupKey(KEY_TEXT))).toEqual(DUMP);
  });

  it("without a key or with an invalid one, pg_dump is not run and the bucket is not touched", async () => {
    for (const keyText of [undefined, "", "nao-e-uma-chave"]) {
      const { bucket, keys } = memoryBucket([backupKey("2026-10-01")]);
      let dumped = false;
      await expect(
        backupDatabase(
          async () => {
            dumped = true;
            return DUMP;
          },
          bucket,
          "2026-11-05",
          keyText,
        ),
      ).rejects.toThrow(/key of the copies/);
      expect(dumped, String(keyText)).toBe(false);
      expect(keys()).toEqual(["base-de-dados/2026-10-01.dump.enc"]);
    }
  });

  it("if the encrypted copy does not decrypt, nothing goes to the bucket and nothing is deleted", async () => {
    const { bucket, keys } = memoryBucket([backupKey("2026-10-01")]);
    // A cipher broken on purpose: one byte in the middle swapped.
    const broken = (dump: Uint8Array, key: Buffer) => {
      const file = encryptBackup(dump, key);
      file[20] ^= 0x01;
      return file;
    };
    await expect(
      backupDatabase(async () => DUMP, bucket, "2026-11-05", KEY_TEXT, broken),
    ).rejects.toThrow();
    expect(keys()).toEqual(["base-de-dados/2026-10-01.dump.enc"]);
  });
});
