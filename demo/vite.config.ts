import { copyFileSync, existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";

// Serverless demo (docs/DEMO.md): the whole app runs in the browser. The screens, actions and rules
// are the app's; only what talked to the server is swapped, by alias.
const demo = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(demo, "..");
const dist = path.join(demo, "dist");
/** The folder of the site: "/open-timesheet/" on GitHub Pages, "/" at the root of a domain. */
const base = process.env.DEMO_BASE ?? "/";
/** Always with "/": on Windows, the same file with "\\" would be loaded twice. */
const slashes = (file: string) => file.replaceAll("\\", "/");
const src = (file: string) => slashes(path.join(demo, "src", file));

/** App modules that are swapped (by file, however the import is written). */
const swapFiles: Record<string, string> = {
  // Data and session
  "server/data/db.ts": src("server/db.ts"),
  "server/auth/session.ts": src("server/session.ts"),
  "server/actions/demo.ts": src("server/demo-actions.ts"),
  // What does not exist in the demo: logins, emails, files
  "server/auth/better-auth.ts": src("server/absent.ts"),
  "server/actions/auth.ts": src("server/absent.ts"),
  "server/email/send.ts": src("server/absent.ts"),
  "server/email/templates.tsx": src("server/absent.ts"),
  "server/storage/index.ts": src("server/absent.ts"),
  "server/notifications/email-warning.ts": src("server/absent.ts"),
  // Screen: language and addresses without Next; "Recomeçar" instead of "Entrar"
  "i18n/navigation.ts": src("next/i18n-navigation.tsx"),
  "i18n/client-messages.tsx": src("next/client-messages.tsx"),
  "components/shell/demo-banner.tsx": src("demo-banner.tsx"),
};

/** Swapped packages: what belongs to Next or Node. */
const swapPackages: Record<string, string> = {
  "next-intl/server": src("next/intl-server.ts"),
  "next/navigation": src("next/navigation.ts"),
  "server-only": src("node/empty.ts"),
  "node:crypto": src("node/crypto.ts"),
  "node:buffer": "buffer/",
  "node:path": src("node/empty.ts"),
  "node:url": src("node/empty.ts"),
  "node:process": src("node/process.ts"),
};

const replacements = new Map(
  Object.entries(swapFiles).map(([file, to]) => [slashes(path.join(root, file)), to]),
);

const swapModules: Plugin = {
  name: "demo-swap",
  enforce: "pre",
  async resolveId(source, importer, options) {
    // "@/…" already arrives here as a full path (aliases run first).
    if (!importer || !(source.startsWith(".") || slashes(source).startsWith(slashes(root))))
      return null;
    const found = await this.resolve(source, importer, { ...options, skipSelf: true });
    const to = found && replacements.get(slashes(found.id));
    // The part that swaps a module can use the original (e.g. the "Ver como" banner).
    return to && slashes(to) !== slashes(importer) ? to : null;
  },
};

/** The app's actions (server/actions) go through track(): see src/server/pending.ts. */
const trackActions: Plugin = {
  name: "demo-track-actions",
  enforce: "pre",
  transform(code, id) {
    const file = slashes(id);
    if (!file.startsWith(slashes(path.join(root, "server/actions/"))) || file.includes(".test."))
      return null;
    const names = [...code.matchAll(/^export async function (\w+)/gm)].map((match) => match[1]!);
    return [
      `import { track as demoTrack } from ${JSON.stringify(src("server/pending.ts"))};`,
      code.replace(/^export async function /gm, "async function "),
      ...names.map((name) => `const demo_${name} = demoTrack(${name});`),
      `export { ${names.map((name) => `demo_${name} as ${name}`).join(", ")} };`,
    ].join("\n");
  },
};

/**
 * GitHub Pages does not let us choose headers: the policy of _headers goes in the page itself
 * (without frame-ancestors, which browsers only accept as a header).
 */
const policyInPage: Plugin = {
  name: "demo-policy",
  transformIndexHtml() {
    const headers = readFileSync(path.join(demo, "public/_headers"), "utf8");
    const policy = headers.match(/Content-Security-Policy: (.*)/)![1]!.trim();
    const content = policy.replace(/;\s*frame-ancestors [^;]*/, "");
    return [
      {
        tag: "meta",
        attrs: { "http-equiv": "Content-Security-Policy", content },
        injectTo: "head-prepend",
      },
    ];
  },
};

/**
 * GitHub Pages answers an address without a file (/pt/horas) with 404.html: it is a copy of the
 * page, which shows the right screen. Locally and in the tests, the same happens.
 */
const pageForAnyAddress: Plugin = {
  name: "demo-any-address",
  writeBundle: () => copyFileSync(path.join(dist, "index.html"), path.join(dist, "404.html")),
  configurePreviewServer(server) {
    server.middlewares.use((request, response, next) => {
      const { pathname } = new URL(request.url!, "http://localhost");
      const file = pathname.startsWith(base) && pathname.slice(base.length);
      if (file === "" || (file && existsSync(path.join(dist, file)))) return next();
      response.statusCode = 404;
      response.setHeader("Content-Type", "text/html; charset=utf-8");
      response.end(readFileSync(path.join(dist, "404.html")));
    });
  },
};

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export default defineConfig({
  root: demo,
  base,
  plugins: [swapModules, trackActions, policyInPage, pageForAnyAddress],
  envDir: demo,
  // Nothing from the app's .env goes into the demo.
  envPrefix: "DEMO_",
  css: { postcss: root },
  build: {
    target: "esnext",
    outDir: dist,
    emptyOutDir: true,
    // Licence notices of the libraries shipped in the site (the fonts' are in public/licences.txt).
    license: { fileName: "library-licences.txt" },
    // The published site does not carry readable source code (only what the browser needs).
    sourcemap: false,
    // Fonts and images always as files: the CSP does not allow "data:" addresses.
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 6000,
    rolldownOptions: {
      // "use client" and "use server" only matter to Next: here everything runs in the browser.
      onLog: (level, log, show) => {
        if (log.code !== "MODULE_LEVEL_DIRECTIVE") show(level, log);
      },
    },
  },
  resolve: {
    dedupe: ["react", "react-dom", "use-intl"],
    alias: [
      ...Object.entries(swapPackages).map(([find, replacement]) => ({
        find: new RegExp(`^${escape(find)}$`),
        replacement,
      })),
      // Prisma without Node: the same engine, in the version for environments without a file
      // system.
      {
        find: /^@prisma\/client\/runtime\/client$/,
        replacement: path.join(root, "node_modules/@prisma/client/runtime/wasm-compiler-edge.mjs"),
      },
      { find: /^@\//, replacement: `${slashes(root)}/` },
    ],
  },
  server: { fs: { allow: [root] } },
  optimizeDeps: { exclude: ["@electric-sql/pglite"] },
});
