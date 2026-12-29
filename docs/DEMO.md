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
- The Content-Security-Policy is written in `demo/public/_headers` and the build also puts it in the page. It only allows files to be requested from the site itself and does not need `'unsafe-eval'`.

## Publishing

It is published on GitHub Pages, at https://jpp-works.github.io/open-timesheet/, by `.github/workflows/demo.yml`, on each push to `release`.

- GitHub Pages serves the site in a folder with the repository's name. `DEMO_BASE` gives that folder to the build (`/open-timesheet/`); without it, the site is for the root of a domain.
- An address without a file of its own (`/open-timesheet/pt/horas`) opens `404.html`, a copy of the page, which shows the right screen.
- GitHub Pages does not let a site choose its headers. The Content-Security-Policy works from the page; `X-Frame-Options`, `X-Content-Type-Options` and `Permissions-Policy` are not sent, so another site can show the demo inside its own page. It has no sign-in and no real data.

It is a site of static files, so other hosts will do: run `pnpm demo:build` and publish the contents of `demo/dist`. `demo/public/_redirects` (any address opens the demo) and `demo/public/_headers` (security headers) are in the format of Netlify, Cloudflare Pages and Railway static sites.
