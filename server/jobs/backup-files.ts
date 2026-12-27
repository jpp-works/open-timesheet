import type { Bucket } from "@/server/storage";

// Scheduled job (Phase 10 decisions): Railway Buckets have no automatic copies, so every night,
// after deleting the closed companies, the copy bucket is made equal to the main one. Copies only
// what is new or changed (ETag and size) and deletes from the copy what no longer exists, so that
// the files of deleted companies go too.

export type MirrorBucket = Pick<Bucket, "list" | "get" | "put" | "remove">;
export type MirrorResult = { copied: number; removed: number; unchanged: number };

export async function mirrorFiles(
  source: MirrorBucket,
  target: MirrorBucket,
): Promise<MirrorResult> {
  const [files, copies] = await Promise.all([source.list(), target.list()]);
  const copyOf = new Map(copies.map((c) => [c.key, c]));

  let copied = 0;
  for (const file of files) {
    const copy = copyOf.get(file.key);
    if (copy && copy.etag === file.etag && copy.size === file.size) continue;
    const content = await source.get(file.key);
    // Deleted between the listing and the copy: the next night sorts it out.
    if (!content) continue;
    await target.put(file.key, content);
    copied++;
  }

  const keys = new Set(files.map((f) => f.key));
  const stale = copies.filter((c) => !keys.has(c.key)).map((c) => c.key);
  if (stale.length > 0) await target.remove(stale);

  return { copied, removed: stale.length, unchanged: files.length - copied };
}
