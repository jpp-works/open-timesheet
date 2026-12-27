// `pnpm test:all`: runs every test (unit, integration, end to end and demo), even if one group fails,
// and opens in the browser a page with each group in green or red and a link to its detailed
// report. `pnpm test:all --no-open` does not open the browser (for when an agent runs the command).
//
// The reports go to test-report/ (outside git). The folder is deleted at the start, so that a
// report from a previous run is never shown.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import "dotenv/config";

const ROOT = resolve(import.meta.dirname, "..");
const OUT = resolve(ROOT, "test-report");
const open = !process.argv.includes("--no-open");

/** Runs a command in the terminal, with its output visible; returns the exit code. */
function run(command, env) {
  return new Promise((done) => {
    // shell: on Windows pnpm is a .cmd, which Node only launches through the shell.
    const child = spawn(command, { cwd: ROOT, shell: true, stdio: "inherit", env });
    child.on("close", (code) => done(code ?? 1));
    child.on("error", () => done(1));
  });
}

/**
 * Does the test database (Docker) respond? Only the connection to the host and port is tested.
 * Returns null if it responds, or the reason for not running the groups that need it.
 */
function databaseProblem() {
  const raw = process.env.TEST_DATABASE_URL;
  if (!raw) return Promise.resolve("TEST_DATABASE_URL is missing from .env (see .env.example)");
  let url;
  try {
    url = new URL(raw);
  } catch {
    return Promise.resolve("the TEST_DATABASE_URL in .env is not a valid address");
  }
  return new Promise((done) => {
    const socket = connect({ host: url.hostname, port: Number(url.port || 5432) });
    const finish = (problem) => {
      socket.destroy();
      done(problem);
    };
    const down = "the test database did not respond: start Docker Desktop and run `pnpm db:up`";
    socket.setTimeout(3_000, () => finish(down));
    socket.on("connect", () => finish(null));
    socket.on("error", () => finish(down));
  });
}

const GROUPS = [
  {
    name: "Unit",
    about: "Calculations and rules, without a database.",
    folder: "unit",
    needsDatabase: false,
    command: "pnpm exec vitest run --project unit",
  },
  {
    name: "Integration",
    about: "The app reading and writing in the test database.",
    folder: "integration",
    needsDatabase: true,
    command: "pnpm exec vitest run --project integration",
  },
  {
    name: "End to end",
    about: "A browser using the app like a person (builds the app first).",
    folder: "end-to-end",
    needsDatabase: true,
    command: "pnpm exec playwright test --reporter=list,html",
  },
  {
    name: "Demo",
    about: "The demo without a server, on computer and phone (builds it first).",
    folder: "demo",
    needsDatabase: false,
    command: "pnpm test:demo --reporter=list,html",
  },
];

const minutes = (ms) => {
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`;
};

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

const started = new Date();
const problem = await databaseProblem();
if (problem) {
  console.log(
    `\n⚠ No test database: ${problem}.` +
      "\n  Only the unit and demo tests run; integration and end to end are left out.\n",
  );
}

const results = [];
for (const group of GROUPS) {
  const folder = resolve(OUT, group.folder);
  if (group.needsDatabase && problem) {
    results.push({ ...group, state: "skipped", reason: problem });
    continue;
  }
  console.log(`\n━━━ ${group.name} ━━━\n`);
  const t0 = Date.now();
  const code = await run(group.command, {
    ...process.env,
    TEST_REPORT_DIR: folder,
    PLAYWRIGHT_HTML_OUTPUT_DIR: folder,
    PLAYWRIGHT_HTML_OPEN: "never",
  });
  results.push({
    ...group,
    state: code === 0 ? "passed" : "failed",
    duration: Date.now() - t0,
    report: existsSync(resolve(folder, "index.html")) ? `${group.folder}/index.html` : null,
  });
}

const allPassed = results.every((r) => r.state === "passed");
const total = Date.now() - started.getTime();

const LABEL = { passed: "Passed", failed: "Failed", skipped: "Not run" };
const escape = (text) =>
  String(text).replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
  );
const rows = results
  .map(
    (r) => `
      <li class="group ${r.state}">
        <span class="badge">${LABEL[r.state]}</span>
        <div class="text">
          <strong>${escape(r.name)}</strong>
          <span class="about">${escape(r.about)}</span>
          ${r.reason ? `<span class="about">Reason: ${escape(r.reason)}.</span>` : ""}
        </div>
        <span class="time">${r.duration ? minutes(r.duration) : ""}</span>
        ${
          r.report
            ? `<a href="${r.report}">Open report</a>`
            : `<span class="none">${r.state === "skipped" ? "" : "no report"}</span>`
        }
      </li>`,
  )
  .join("");

const when = started.toLocaleString("en-GB", { dateStyle: "long", timeStyle: "short" });
const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Timesheet tests</title>
<style>
  :root { --bg: #f6f6f4; --card: #fff; --text: #1c1c1a; --muted: #6b6b66; --line: #e2e2dc;
    --pass: #2f7a4f; --pass-bg: #e6f2ea; --fail: #b3362f; --fail-bg: #f8e5e3;
    --skip: #8a6d1c; --skip-bg: #f6efd9; --link: #1d3b6e; }
  @media (prefers-color-scheme: dark) {
    :root { --bg: #15161a; --card: #1e2026; --text: #ecece8; --muted: #a2a29b; --line: #33353d;
      --pass: #7fd0a0; --pass-bg: #1f3a2b; --fail: #f19a92; --fail-bg: #43211f;
      --skip: #e5c46d; --skip-bg: #3d331a; --link: #9cb8ee; }
  }
  body { margin: 0; background: var(--bg); color: var(--text);
    font: 16px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; }
  main { max-width: 760px; margin: 48px auto; padding: 0 16px; }
  h1 { font-size: 28px; margin: 0 0 4px; }
  .sub { color: var(--muted); margin: 0 0 24px; }
  .verdict { padding: 16px 20px; border-radius: 10px; font-size: 20px; font-weight: 600; margin-bottom: 24px; }
  .verdict.ok { background: var(--pass-bg); color: var(--pass); }
  .verdict.ko { background: var(--fail-bg); color: var(--fail); }
  ul { list-style: none; padding: 0; margin: 0; background: var(--card);
    border: 1px solid var(--line); border-radius: 10px; }
  .group { display: grid; grid-template-columns: 110px 1fr auto auto; gap: 16px; align-items: center;
    padding: 16px 20px; border-top: 1px solid var(--line); }
  .group:first-child { border-top: 0; }
  .badge { text-align: center; padding: 4px 8px; border-radius: 999px; font-size: 14px; font-weight: 600; }
  .passed .badge { background: var(--pass-bg); color: var(--pass); }
  .failed .badge { background: var(--fail-bg); color: var(--fail); }
  .skipped .badge { background: var(--skip-bg); color: var(--skip); }
  .text { display: flex; flex-direction: column; }
  .about, .time, .none { color: var(--muted); font-size: 14px; }
  .time { font-variant-numeric: tabular-nums; }
  a { color: var(--link); font-weight: 600; }
  .note { color: var(--muted); font-size: 14px; margin-top: 24px; }
  @media (max-width: 600px) { .group { grid-template-columns: 1fr; gap: 6px; } .badge { justify-self: start; } }
</style>
</head>
<body>
<main>
  <h1>Timesheet tests</h1>
  <p class="sub">${escape(when)} · took ${minutes(total)} · Node ${escape(process.versions.node)}</p>
  <div class="verdict ${allPassed ? "ok" : "ko"}">${
    allPassed
      ? "Everything passes."
      : `Failed or not run: ${escape(
          results
            .filter((r) => r.state !== "passed")
            .map((r) => r.name)
            .join(", "),
        )}.`
  }</div>
  <ul>${rows}
  </ul>
  <p class="note">This report runs on this computer's Node. GitHub CI may run another version
  (Node 22): green here does not guarantee green there.</p>
</main>
</body>
</html>
`;
const page = resolve(OUT, "index.html");
writeFileSync(page, html);

console.log(`\n━━━ Summary (${minutes(total)}) ━━━\n`);
for (const r of results) console.log(`  ${LABEL[r.state].padEnd(12)} ${r.name}`);
console.log(
  allPassed
    ? "\n✔ Everything passes."
    : `\n✘ Failed or not run: ${results
        .filter((r) => r.state !== "passed")
        .map((r) => r.name)
        .join(", ")}.`,
);
console.log(`  Report: ${pathToFileURL(page).href}\n`);

if (open) {
  // Opens the page in the default browser.
  const [cmd, args] =
    process.platform === "win32"
      ? ["cmd", ["/c", "start", '""', `"${page}"`]]
      : process.platform === "darwin"
        ? ["open", [page]]
        : ["xdg-open", [page]];
  spawn(cmd, args, {
    detached: true,
    stdio: "ignore",
    windowsVerbatimArguments: process.platform === "win32",
  }).unref();
}

process.exitCode = allPassed ? 0 : 1;
