# Architecture and code rules

The rules the code follows. The comments refer to them by number.

## Architecture rules

1. **Isolation between companies.** Every client data table has `companyId`. No query reads or writes without filtering by the session's company; `companyId` never comes from the client. All data access goes through `server/data/*`, which receives the session and applies company and permissions.
2. **Permissions by role, in one place**, `server/auth/permissions.ts` (User, PM, Admin, Developer). The PM only acts on the projects where they are PM. The Developer has no access to hours, costs or projects.
3. **Money in cents** (integers). **Hours in tenths**, validated in multiples of 0.5. Never `float` for money.
4. **The hourly cost is stored in the entry at the moment of approval.** The calculations use that value, not the current cost.
5. **Financial calculations in pure functions** in `lib/calc/*`, with unit tests (e.g. Ponte pedonal do Freixo: V = 48 000 €, m = 25 %, C = 21 400 € → B = 14 600 €, usage 59 %).
6. **Generic approval flow** (submitted → approved/rejected), reused by hours, vacation, absences and unlocks. Refusing or rejecting always requires a reason.
7. **Audit log** of every relevant write (who, when, record, previous and new value).
8. **Demo mode:** each visitor gets their own copy of the demo company (`isDemo`), deleted after the visit; in it, emails, passwords and account creation are turned off on the server, not just hidden in the interface.
9. **Nothing is deleted:** users are deactivated or anonymised; removed types and activities stay on record. Exception: retention periods and erasure requests under the GDPR.
10. **Server Actions** for mutations, with Zod validation and a permission check at the start of each one.

## Interface rules

- Only the tokens in [DESIGN.md](DESIGN.md) (shadcn CSS variables), with no hand-written colours, radii or shadows.
- shadcn/ui components whenever they exist. Lucide icons, 1.5 stroke.
- Desktop first, from 1280 px to wide monitors. Below 768 px the screens adapt to the phone.
- No interface text in the code: everything in `messages/pt.json` and `messages/en.json`.
- Accessibility: visible focus, keyboard navigation, `Esc` closes panels, labels on every field.
- Numbers in `font-mono tabular-nums`, aligned to the right. pt-PT formats: `7,5 h`, `12 450 €`.

## Where everything is

| Folder | What it has |
| --- | --- |
| `app/[locale]` | Pages: sign-in, hours, approvals, dashboard, management and developer panel. The folder names are the Portuguese addresses (`horas`, `gestao`); the English ones are set in `i18n/routing.ts` |
| `components` | Interface; `components/ui` has the shadcn/ui components |
| `server/auth`, `server/data`, `server/actions` | Session and permissions, reads, writes |
| `server/jobs`, `scripts` | Scheduled jobs and commands |
| `lib/calc`, `lib/dates`, `lib/format` | Calculations, dates and public holidays (Europe/Lisbon time zone), formats |
| `prisma` | Schema, migrations and sample data |
| `demo` | The demo without a server ([DEMO.md](DEMO.md)) |
| `tests` | End-to-end tests and setup of the integration tests |
