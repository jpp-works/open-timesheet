// Before `next build`: deletes the previous build output in .next, except the development server
// folder (dev) and the cache. With the project inside OneDrive, OneDrive turns .next folders into
// "cloud files" (read-only reparse points) that Next cannot delete (EPERM). On Windows it uses the
// system's rmdir, which can.
import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";

const nextDir = path.join(process.cwd(), ".next");
const KEEP = new Set(["dev", "cache"]);

if (existsSync(nextDir)) {
  for (const entry of readdirSync(nextDir)) {
    if (KEEP.has(entry)) continue;
    const target = path.join(nextDir, entry);
    // OneDrive's reparse points show up as links: lstat tells whether it is a file.
    const isFile = lstatSync(target).isFile();
    if (process.platform === "win32" && !isFile) {
      execFileSync("cmd", ["/c", "rmdir", "/s", "/q", target], { stdio: "ignore" });
    } else {
      rmSync(target, { recursive: true, force: true });
    }
  }
}
