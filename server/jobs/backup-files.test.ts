import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { StoredFile } from "@/server/storage";
import { mirrorFiles, type MirrorBucket } from "./backup-files";

// An in-memory bucket, with ETag = MD5 of the content, as in S3.
function memoryBucket(initial: Record<string, string> = {}) {
  const files = new Map<string, StoredFile>();
  const puts: string[] = [];
  const put = (key: string, text: string) =>
    files.set(key, { body: new TextEncoder().encode(text), contentType: "image/png" });
  for (const [key, text] of Object.entries(initial)) put(key, text);
  const bucket: MirrorBucket = {
    async list() {
      return [...files].map(([key, f]) => ({
        key,
        etag: `"${createHash("md5").update(f.body).digest("hex")}"`,
        size: f.body.length,
      }));
    },
    async get(key) {
      return files.get(key) ?? null;
    },
    async put(key, file) {
      puts.push(key);
      files.set(key, file);
    },
    async remove(keys) {
      for (const key of keys) files.delete(key);
    },
  };
  const text = () =>
    Object.fromEntries([...files].map(([k, f]) => [k, new TextDecoder().decode(f.body)]));
  return { bucket, puts, text };
}

describe("mirrorFiles", () => {
  it("copies everything to an empty copy", async () => {
    const source = memoryBucket({ "companies/a/logo.png": "A", "companies/b/logo.svg": "B" });
    const target = memoryBucket();
    expect(await mirrorFiles(source.bucket, target.bucket)).toEqual({
      copied: 2,
      removed: 0,
      unchanged: 0,
    });
    expect(target.text()).toEqual(source.text());
  });

  it("only copies what is new or changed and deletes what no longer exists", async () => {
    const source = memoryBucket({ "companies/a/logo.png": "A2", "companies/c/logo.png": "C" });
    const target = memoryBucket({
      "companies/a/logo.png": "A1",
      "companies/b/logo.svg": "B",
      "companies/c/logo.png": "C",
    });
    expect(await mirrorFiles(source.bucket, target.bucket)).toEqual({
      copied: 1,
      removed: 1,
      unchanged: 1,
    });
    expect(target.puts).toEqual(["companies/a/logo.png"]);
    expect(target.text()).toEqual(source.text());
  });

  it("does nothing when they are already the same", async () => {
    const source = memoryBucket({ "companies/a/logo.png": "A" });
    const target = memoryBucket({ "companies/a/logo.png": "A" });
    expect(await mirrorFiles(source.bucket, target.bucket)).toEqual({
      copied: 0,
      removed: 0,
      unchanged: 1,
    });
    expect(target.puts).toEqual([]);
  });
});
