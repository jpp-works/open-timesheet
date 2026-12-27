import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  BackupKeyError,
  decryptBackup,
  encryptBackup,
  keyFingerprint,
  newBackupKey,
  parseBackupKey,
} from "./backup-crypto";

const KEY_TEXT = newBackupKey();
const KEY = parseBackupKey(KEY_TEXT);
// A make-believe dump, with the start of the pg_dump format and an email inside.
const DUMP = new Uint8Array(
  Buffer.concat([
    Buffer.from("PGDMP"),
    Buffer.from(" ana.ribeiro@empresa.example hash$argon2 "),
    randomBytes(4096),
  ]),
);

const flip = (file: Uint8Array, at: number) => {
  const copy = new Uint8Array(file);
  copy[at] ^= 0x01;
  return copy;
};

describe("encrypting and decrypting the copies", () => {
  it("decrypting returns exactly the same dump", () => {
    expect(decryptBackup(encryptBackup(DUMP, KEY), KEY)).toEqual(DUMP);
  });

  it("the encrypted copy does not contain the dump's text", () => {
    const text = Buffer.from(encryptBackup(DUMP, KEY)).toString("latin1");
    expect(text).not.toContain("ana.ribeiro@empresa.example");
    expect(text).not.toContain("PGDMP");
  });

  it("two encryptions of the same dump are different", () => {
    expect(encryptBackup(DUMP, KEY)).not.toEqual(encryptBackup(DUMP, KEY));
  });

  it("with another key, it fails", () => {
    const other = parseBackupKey(newBackupKey());
    expect(() => decryptBackup(encryptBackup(DUMP, KEY), other)).toThrow(/wrong key/);
  });

  it("one byte changed in the header, the IV, the middle or the tag makes it fail", () => {
    const file = encryptBackup(DUMP, KEY);
    for (const at of [0, 4, 5, 16, 17, Math.floor(file.length / 2), file.length - 1]) {
      expect(() => decryptBackup(flip(file, at), KEY), `byte ${at}`).toThrow();
    }
  });

  it("a copy cut in half is refused", () => {
    const file = encryptBackup(DUMP, KEY);
    expect(() => decryptBackup(file.subarray(0, file.length - 100), KEY)).toThrow();
    expect(() => decryptBackup(file.subarray(0, 20), KEY)).toThrow(/not an encrypted copy/);
  });

  it("an old, unencrypted copy says it is restored without decrypting", () => {
    expect(() => decryptBackup(DUMP, KEY)).toThrow(/not encrypted/);
  });
});

describe("the key of the copies", () => {
  it("empty, short or with characters that are not base64 it is refused, without showing it", () => {
    const bad = [
      undefined,
      "",
      "   ",
      Buffer.alloc(16).toString("base64"),
      "ola mundo!! isto nao e base64 ###",
      KEY_TEXT.replace(/[+/]/g, "-").replace(/=/g, "") + "-_",
    ];
    for (const text of bad) {
      let error: unknown;
      try {
        parseBackupKey(text);
      } catch (e) {
        error = e;
      }
      expect(error, String(text)).toBeInstanceOf(BackupKeyError);
      if (text && text.trim()) expect((error as Error).message).not.toContain(text.trim());
    }
  });

  it("pasted with a space or line break at the ends it is accepted", () => {
    expect(parseBackupKey(` ${KEY_TEXT}\n`)).toEqual(KEY);
    expect(parseBackupKey(`${KEY_TEXT}\r\n`)).toEqual(KEY);
  });

  it("the fingerprint is always the same for the same key and does not reveal it", () => {
    const print = keyFingerprint(KEY);
    expect(print).toMatch(/^[0-9a-f]{8}$/);
    expect(keyFingerprint(parseBackupKey(KEY_TEXT))).toBe(print);
    expect(keyFingerprint(parseBackupKey(newBackupKey()))).not.toBe(print);
  });
});
