# Demo without a server

The whole app running in the visitor's browser: the same screens, the same actions and the same rules, with a PostgreSQL inside the page (PGlite). There is no server, database or sign-in; what is typed stays in the page and disappears on reloading or closing.

## What differs from the app

- It opens straight on the dashboard of the sample company's administrator. "Ver como" (view as) switches person.
- Instead of "Entrar" (sign in) there is the language and "Recomeçar" (start over), which returns to the sample data.
- The day is always 3 December 2026, because the sample data is from 2026.
- Emails, passwords, account creation and logos stay turned off, as in the app's own demo.
- The app's rules can be read in the code the browser receives.

## Commands

```bash
pnpm demo:build    # sample database (demo/generated) and site (demo/dist)
pnpm demo:preview  # opens the built site at http://localhost:4600
pnpm test:demo     # demo tests in Chromium (builds first)
```

With `DEMO_BROWSERS=all`, the main journey also runs in Firefox and WebKit (this is what CI does).

## How it works

- `demo/snapshot.ts` runs at build time: it applies the app's migrations and seed to an empty database and stores it compressed. The page only opens it.
- `demo/vite.config.ts` swaps, through aliases, the modules that talked to the server (database, session, emails, files, Next) for those in `demo/src`. Everything else is the app's own files: a change to a screen or a rule shows up here on the next build.
- `demo/src/router.tsx` plays the part of Next: it picks the screen for the address, reads the data and waits for the writes in progress.
- `demo/public/_headers` has the site's security headers. The Content-Security-Policy only allows files to be requested from the site itself and does not need `'unsafe-eval'`.

## Publishing

It is a site of static files: any host that serves them will do. Run `pnpm demo:build` and publish the contents of `demo/dist`.

- `demo/public/_redirects` makes any address (`/pt/horas`) open the demo, and `demo/public/_headers` has the security headers. Both files use the format of Netlify, Cloudflare Pages and Railway static sites; on another host, configure the equivalent.
- It is published at https://elevensteps.works.
