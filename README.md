# Open Timesheet

A web app for engineering and design offices to record hours and know, while the work is still going on, whether each project is making money.

**[Try the demo](https://elevensteps.works)**: it opens without signing up, with sample data, and runs entirely in the browser. Nothing you type there is stored.

> **Unmaintained project.** The code is here for anyone who wants to copy, use and change it. There is no support, no fixes and no security updates. Read [Before real use](#before-real-use).

The interface comes in Portuguese and English. It was designed for Portugal: national public holidays, euros and Lisbon time.

## What it does

- **Hours:** each person fills in their week by project and phase, in half hours. Public holidays and vacation come already filled in.
- **Approvals:** the project manager approves the week or rejects lines with a reason. Only approved hours count towards the cost.
- **Dashboard:** per project and per phase, it shows the cost, the budget used, the hours that still fit and how many days they will last at the current pace. Exports to Excel.
- **Vacation and absences:** requests, balances and a company calendar, with the Portuguese national public holidays.
- **Management:** people, projects, phases, teams and hourly cost.
- **Several companies** in the same installation, with separate data, and four roles: user, project manager, administrator and developer.

The rules and formulas are in the [specification](docs/SPECIFICATION.md).

## Install it on your computer

You need [Node.js 22](https://nodejs.org), [pnpm 9](https://pnpm.io/installation) and [Docker](https://www.docker.com/products/docker-desktop/), which runs the database.

1. Download the code and install the dependencies:

   ```bash
   git clone https://github.com/jpp910/open-timesheet.git
   cd open-timesheet
   cp .env.example .env
   pnpm install
   ```

2. Generate a secret and paste it in `.env`, in `BETTER_AUTH_SECRET`:

   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
   ```

3. Start the database, create the tables and the sample data, and run the app:

   ```bash
   pnpm db:up
   pnpm exec prisma migrate deploy
   pnpm db:seed
   pnpm dev
   ```

4. Open http://localhost:3000 and sign in with `carlos.mendes@empresa.example` (administrator) and the `SEED_PASSWORD` from `.env`. The app asks for a verification code: in development no email goes out, and the code is in the last line of `.outbox/emails.jsonl`.

To see only the demo, without a database: `pnpm demo:build` and `pnpm demo:preview`, then open http://localhost:4600.

## Tests

```bash
pnpm lint
pnpm typecheck
pnpm exec playwright install   # once, installs the test browsers
pnpm test:all                  # runs every test and opens a report
```

## Before real use

If you want to run the app with real people and real data, do your own security review first. What is already known:

- **Account lockout:** five wrong passwords lock an account for 15 minutes. Anyone who knows someone's email can repeat this and keep that person from signing in.
- **Demo with a server (`/demo`):** there is a maximum of 200 visits at the same time. Someone with several internet addresses can take them all and keep others out. The published demo does not have this problem, because it uses no server.
- **Libraries with security warnings:** on 27 December 2026, `pnpm audit` reported 21 (1 critical, 8 high and 12 moderate), and the list will grow. Update them before use.
- **Passwords:** the minimum is 8 characters and the app does not check whether they have been leaked elsewhere.
- **Page scripts:** the Content-Security-Policy still accepts scripts written in the page itself (`'unsafe-inline'`).
- **Sample data:** the passwords in `.env.example` are public. Never run `pnpm db:seed` in a real installation.

The [hosting guide](docs/HOSTING.md) explains what is needed, the backups and how to restore them.

## How it is built

Next.js, TypeScript, PostgreSQL with Prisma, Better Auth, Tailwind CSS and shadcn/ui.

| Document | What it has |
| --- | --- |
| [Specification](docs/SPECIFICATION.md) | Rules, roles, calculations and decisions |
| [Architecture](docs/ARCHITECTURE.md) | Code rules and where everything is |
| [Design](docs/DESIGN.md) | Colours, typography and components |
| [Demo](docs/DEMO.md) | How it runs without a server |
| [Hosting](docs/HOSTING.md) | Putting the app online and backups |
| [Accessibility](docs/ACCESSIBILITY.md) | What is checked |

It was developed with the help of Claude, by Anthropic.

## Licence

[MIT](LICENSE): you can use, copy, change and sell it, as long as you keep the copyright notice. The code comes without any warranty. The parts by other authors are in the [third-party notices](THIRD-PARTY-NOTICES.md).
