# Hours and Projects Control App — Specification

2026-10-24 · João Pinto

> This is the project's working document, with the decisions in the order they were made. The "phases" are the construction stages. The `*.dc.html` names are the screen prototypes, which are not part of this repository. Texts in Portuguese between quotation marks are what the app shows in its Portuguese version.

## Goal

An online app where team members record the hours spent on each project, and where project managers (PMs) and administrators see, in real time, the financial situation of each project and of the whole company: accumulated cost, profit margin, hours that can still be spent and how many days are left, at the current pace, until the available hours run out.

- **Basis of the calculation:** the proposal value of each project and each team member's hourly cost.
- **Reliability:** hours only count after being approved by the project manager.
- **Context:** calendar of vacation, public holidays and absences built into the hour recording.

**Design principle:** simple, minimalist and quick to use; each screen must give the user something of value within a few seconds.

## Modules

The app is organised in four modules; everything else in this document serves one of them.

| Module | What it includes |
| --- | --- |
| Timesheet | Weekly grid (with the option of copying the previous week without submitting), submission and approval, locking and unlocking, vacation with calendar and balance, absences, public holidays, internal activities |
| Cost control | Projects and phases with budget, target margin, team and hourly cost per phase; dashboard (company, PM or project) with cost, margin, hours and days left, traffic light and user record; export to Excel |
| Management | Users, company calendar, absence types, settings, notifications, audit log |
| Planning (outside the MVP) | Planned hours per team member, phase and week; phase progress |

## Roles and permissions

Above every company is the developer, who creates each company and its first admin. Within each company there are three roles, admin, project manager and user; each project has at least one PM (someone with PM or Admin access), required on creation, to manage resources, and then users for the production work. Project managers also submit hours: those on their own projects are approved by the admin; those they do on another PM's projects are approved by that PM. The admin's hours are approved automatically on submission (with an audit log entry).

| Role | Can do | Cannot see |
| --- | --- | --- |
| Developer (platform) | Create, suspend, reactivate and close companies; create each company's first admin; see the active users per company | The companies' hours, costs and projects, except on a support request |
| User | Record and submit hours in the active phases of their team; record absences; request vacation and unlocks | Hourly costs, proposal values, margins |
| Project manager (access type; is PM on the projects they are assigned to; there can be several per project) | Approve or reject the team's hours and unlocks on the lines of their projects; manage each phase's team and the hourly cost per phase, and close and reopen phases, in Management › Projects and phases (their projects only; does not create projects or phases or change the margin); see the project's full financial status | Projects where they are not PM; the other Management tabs |
| Admin (per company) | Everything the PM does on any project; edit user data (job title, access, base hourly cost, vacation days); deactivate and anonymise accounts, never delete; manage projects, phases, calendar, absence types and settings; see the full dashboard of the company's situation or of individual projects and export data | Other companies |

**Privacy (GDPR):** for absences only the type is recorded (sick leave, parental leave, bereavement…), without details, visible only to the person, the PM and the admin. Every change is kept in an audit log (who, when, what).

**Access and accounts:**

- Each client company has its own separate area, with its own admin; data never crosses between companies.
- The email is unique across the platform: each person belongs to a single company.
- The developer creates the company and the first admin, who receives a temporary password; from then on the admin creates the colleagues' accounts (name, email, job title, access), also with a temporary password. The developer sees how many active users each company has.
- On first sign-in, users have to set their own password.
- On the profile page, users change their password and basic data.
- Forgotten password: users ask for a recovery link on the sign-in screen and receive it by email (Resend); the link is single-use and expires after 1 hour. The message on screen is always the same, whether or not the email exists, so as not to reveal which accounts exist. The admin can still reset a temporary password.
- Passwords from 8 to 128 characters (decided on 22 Nov 2026). While the temporary password has not been changed, the only thing possible is choosing the new one: pages, actions and the export refuse until then. Choosing the new one ends the person's other open sessions.
- People who leave the company are deactivated, not deleted; their hours stay on record.
- Two-step verification mandatory for everyone: after the password, the app sends a 6-digit code by email (Resend), valid for 10 minutes. Users can tick "Confiar neste computador durante 30 dias" (trust this computer for 30 days).
- Attempt limit: 5 failed sign-ins per email in 15 minutes (blocked until 15 minutes after the last one); 5 wrong codes and the code stops being valid (another has to be requested); resending the code at most 3 times in 10 minutes.
- Limits per person and per email (decided on 22 Nov 2026): at most 4 codes sent per person in 10 minutes (the sign-in one and the 3 resends, counting all of that person's sign-ins) and 10 per day; above that, "Foram pedidos demasiados códigos. Tente outra vez mais tarde." (too many codes requested, try again later). Recovering the password through the link allows codes to be requested again. At most 5 recovery requests per email per hour (the message stays the same whether or not the account exists). Limits per IP (decided on 22 Nov 2026, after confirming in production that the IP given by the host cannot be forged): at most 20 failed sign-ins per IP in 15 minutes (a correct sign-in does not use up the limit; above that, "Demasiadas tentativas seguidas. Aguarde um pouco e tente outra vez.", too many attempts in a row) and 10 recovery requests per IP per hour. The limits count from the last accepted request, except the 10 codes per day (24 hours) and the two IP limits, which count from the first request in the window. The IP is not stored: only a digest that cannot be reversed; IPv6 counts per network (/64).
- 7-day session, renewed whenever the person uses the app. "Confiar neste computador" skips the code for 30 days, but not the password when the session ends.
- No sign-in with Microsoft 365 or Google. Language: Portuguese or English, chosen in the profile and stored per user; the sign-in screen has a PT/EN switcher, which follows the browser language by default. Dates, numbers and emails follow the chosen language.

## Data model

Linked tables, all separated by company; everything else (costs, margins, hours and days left) is calculated from them. The tables marked as future are described here, but are not in the MVP schema; they are added later with a migration.

| Table | Main fields |
| --- | --- |
| Companies | Name, logo, currency (EUR in the MVP), status (in setup, active, suspended, closing), date the data is deleted when closing |
| Company settings | Hours per working day (8 h by default, with an effective date), traffic light limits, weekend recording allowed (yes/no), weekend hours count as overtime (yes/no, no by default), overtime allowed (yes/no), maximum hours per day |
| Working times (effective date) | Company or team member, hours, valid from; each week uses the working time in force on that date, so that changing it does not alter past weeks |
| Team members | Name, email (unique on the platform), job title, base hourly cost (in cents; cost to the company, without profit; visible only to admin and PM), access (User, PM, Admin), hours per week (empty = company working time; filled in for part-time; with an effective date), base vacation days per year, notification emails (on/off), language (PT/EN), status (invitation sent, active, inactive, anonymised) |
| Teams (future) | Name, members |
| Projects | Code (free text, set by the company), client, name, target margin (%, set on creation and editable), responsible PMs (one or several), status, dates; proposal value = sum of the phases |
| Project team | Calculated from the phase teams: everyone in at least one phase of the project |
| Phases (commissions) | Project, free-form name, phase budget, status (active, closed), creation date |
| Hourly cost per phase | Phase, team member, applied hourly cost (suggested automatically, editable by the PM or admin); it is also the phase team: only people here see the phase in the grid |
| Planned hours (future) | Phase, team member, week, planned hours |
| Time entries | Team member, phase or internal activity, date, hours (multiples of 0.5 h), overtime (yes/no), note, status, rejection note (required when rejecting), approved by and approval date, hourly cost stored on approval |
| Internal activities | Name (non-billed hours, training…), configurable by the admin |
| Expenses (future) | Team member, phase, date, type, description, amount (without VAT), receipt, status (submitted, approved, rejected, paid), payment date |
| Unlock requests | Team member, phase, period (dates), reason, status, who decided |
| Vacation unlock requests | Team member, approved vacation days to unlock, reason, status, who decided, reason for refusal; the admin's direct unlock is also stored here, already approved |
| Absences | Team member, date, hours, absence type, status (withdrawn or unlocked vacation days become "cancelled": they are not deleted and stop counting) |
| Absence types | Name (vacation, day off in lieu, bereavement, sick leave, parental leave, external training…); every absence needs the admin's approval |
| Absence requests | Team member, type, period (dates), status, who decided, reason for refusal (groups the days of a vacation or absence request for approval) |
| Vacation balance | Team member, year, base days, days carried over from the previous year (calculated at year close, editable by the admin), date of the close that saved them; taken and pending days are calculated from the absences |
| Company calendar | Date, type (national public holiday, municipal public holiday, company day), description; each company sets its own |
| Notifications | Recipient, type, related record, creation date, read/unread, resolved (yes/no) |
| Audit log | Who, when, changed record, previous and new value |

The hourly cost must be **stored in each entry at the moment of approval**. This way, a future pay rise does not change the cost of projects already carried out.

Each phase is a **commission** with a free-form name (preliminary study, licensing or any other), created as needed: 2026-002-Estudo prévio, 2026-002-Licenciamento, 2026-002-Execução, 2026-002-Assistência em obra, 2026-002-Fase adicional 01. Extra work comes in as new additional phases.

**Suggested hourly cost:** when a team member is added to a phase, the app suggests the hourly cost they have in the last phase of that project they were in; if it is the first, it suggests the base hourly cost. The PM or admin can always change it.

## Financial calculations

All indicators use only approved hours; pending hours are shown separately, as a scenario.

The calculations are made **per phase** (V = phase budget) and the project shows the sum of the phases. The target margin m is the project's, c_i is the team member's hourly cost in that phase and all amounts are without VAT.

**Aggregation rules** (phase → project → company):

- The **real values, with their sign**, are always shown: a phase or project over budget has a negative B, which enters the project and company sums as it is (it is never cut to 0).
- The project's **C, V and B** add up every phase, including closed ones.
- The project's **H** is the sum of the H of the active phases, each with its own c̄; closed phases no longer accept hours and do not count. It is an approximation.
- The project's **D** = sum of B of the active phases ÷ sum of r of the active phases. With B ≤ 0 it shows "esgotado" (used up).
- Money in cents; hourly costs can have cents and rounding happens only in the totals.

**Accumulated cost** (approved hours × hourly cost; when there are expenses, they are added here):

```latex
C = \sum_i h_i \cdot c_i
```

**Current margin**, with V = proposal value:

```latex
M = \frac{V - C}{V}
```

**Available budget**, with m = target margin:

```latex
B = V \cdot (1 - m) - C
```

**Hours left**, with c̄ = the team's weighted average hourly cost:

```latex
H = \frac{B}{\bar{c}}
```

The team's average cost (c̄) is calculated like this:

1. **Weighted by the phase's history**: weight = % of the hours done by each team member so far. This is the default mode.
2. **Simple average** of the phase team, while the phase has no recorded hours yet.

The project detail also shows the hours left per team member (B ÷ that person's hourly cost).

**Days until it runs out**, with r = the phase's average daily cost over the last 4 weeks (cost approved in that period ÷ working days):

```latex
D = \frac{B}{r}
```

With no hours in the last 4 weeks, the app shows "sem ritmo" (no pace). It is like predicting when a tank will empty from the recent flow.

"Last 4 weeks" are the 4 full ISO weeks before the current week (on 3 Dec 2026: W45 to W48), and working days leave out weekends, public holidays and company days. D is counted in working days. Hours left can be negative (phase over budget) and are shown with their sign.

**Budget usage** = C ÷ (V × (1 − m)): the part of the available budget, with the target margin already deducted, that has been spent.

**Traffic light** (by budget usage): green below 75 %, amber from 75 % to 100 %, red above 100 % (the target margin is no longer met). These are default values; the admin changes them in the settings. When there is planning, the traffic light will compare usage with the phase's progress.

**Company overview:** sum of the active projects: proposal value (with the average target margin, weighted by value, as a subtitle; there is no actual margin KPI), total cost, available budget and number of projects in each traffic light colour. The pending cost is shown separately and is always calculated from the pending hours (submitted hours × the phase's current hourly cost).

**Occupancy rate** (outside the MVP) per team member = hours on projects ÷ available hours (expected hours − absences − public holidays).

## Flows

```mermaid
stateDiagram-v2
  [*] --> Draft
  Draft --> Submitted: team member submits the week
  Submitted --> Approved: PM approves (hourly cost stored)
  Submitted --> Rejected: PM rejects a line with a note
  Rejected --> Submitted: team member corrects and submits again
  Submitted --> Draft: approved unlock (specific days)
  Approved --> Draft: approved unlock (those hours become pending again)
```

The team member submits the week; the PM approves everything or rejects lines with a comment, and the rejected entry goes back to the team member to correct.

**Hour recording rules:**

- Minimum recording step: 0.5 h; the daily maximum, weekend recording and permission for overtime are set by the admin. With overtime allowed, users can record above the expected daily hours, up to the daily maximum, and those hours are marked as overtime. Weekend hours only count as overtime if the admin says so.
- It is allowed to record hours in advance (future days) and submit the week before it ends, as long as the total is complete.
- Hours can only be recorded in active phases whose team the person is in; the PM or admin manages each phase's team and hourly cost.
- A closed phase stops accepting hours; the PM or admin can close and reopen it. Only a phase with no hours pending approval can be closed.
- On submission, the entries are locked.
- To correct, the team member asks in the app for specific days to be unlocked, with a reason and the phase concerned; that phase's PM or the admin decides. The unlock frees the whole days (every line), so that the person can move hours from one phase to another. Refusing an unlock, vacation or an absence also requires writing the reason, which goes to the team member.
- Approval is done per week, in a separate approvals area, with rejection of specific lines and a required note from the PM explaining why; any PM of the project or the admin can approve. Who approved the hours and when must be recorded.
- Each pending request (hours, vacation, unlock) appears in the notification centre of whoever approves it with its creation date, and stays there until approved or rejected.

**Who approves what** (a week can have several projects and several PMs):

- Each PM approves only the lines of their own projects; the week is approved when every line is approved.
- Vacation, absences and internal activities do not belong to any project: the admin approves them.
- PMs' own hours on their projects are approved by the admin; on another PM's projects, by that PM.
- The admin's hours are approved automatically on submission, with an audit log entry.
- The admin's vacation and absences are approved automatically on request, also with an audit log entry.

**Vacation:** requested in advance by the team member, approved by the admin. Approved days appear blocked in the grid. There is a separate vacation area, with a calendar that also shows colleagues' vacation to detect overlaps; in the future, filtered by team. The yearly balance = base days + days carried over from the previous year − approved days (including future ones) − pending days, tracked from year to year. The days carried over are calculated at year close and the admin can correct them. **It is not possible to request more days than the balance:** the team member talks to the admin, who adjusts that person's vacation days.

**Year close** (decided on 14 Nov 2026): from 1 January, the admin carries over the previous year's vacation in Management › Users ("Transitar férias de 2026"). The panel shows one row (base days, taken, pending, what is left) per person who was in the company that year, without deactivated or anonymised people, and the field for the days to carry over (0 to 60), already filled with what is left (never below 0). In the person's first year in the app the field comes at 0, with a notice: vacation taken before the app is not recorded and the admin writes the real value. The row warns if the person still has pending requests for that year and, once carried over, if what is left changed afterwards. Saving stores the carried-over days in the new year's balance; it can be repeated during the year; each person goes into the audit log. Until the close, the new year only has the base days. A year without a saved balance uses the base days of the most recent earlier year with a balance (changing a person's days does not change past years). No deadline or limit for using the carried-over days, for now.

**Withdrawing and unlocking vacation** (as with hours; decided on 13 and 14 Nov 2026):

- The team member withdraws a request that is still pending, in full and without approval: the days return to the balance.
- The team member asks for approved, consecutive vacation days to be unlocked, with a reason; the admin decides, in the "Férias e ausências" (vacation and absences) tab of Approvals (approve or refuse with a reason). The admin's request for their own vacation is approved at once.
- The admin directly unlocks, with a reason, the approved vacation of one day, in Management › Calendar: when setting a company day is refused only because of vacation, the app shows who has it and unlocks the approved vacation all at once (all or nothing); pending vacation is decided in Approvals; the day is set afterwards. Each person is notified with the reason.
- Unlocked days are cancelled (not deleted) and return to the balance. In an already submitted week, those days (past or future) open for recording hours and close on submitting again; the same happens when the admin refuses pending vacation in that week. Meanwhile the week stays in Approvals.
- Only vacation from the current year on can be unlocked. Each step goes into the audit log.

**Public holidays and company days:** national ones are loaded automatically every year; the admin adds the municipal ones and company days in the calendar; they appear blocked in everyone's grid (each company sets its own, including municipal ones).

**Other absences:** the team member adds an absence line in the grid (day off in lieu, bereavement, parental leave…), also in future weeks. Every absence needs approval: when the week is submitted, those hours go to the admin, in the "Férias e ausências" tab of Approvals. In a future week, an absence line can be requested on its own ("Pedir" button on the line), without waiting for the week to be submitted. Absences do not enter project cost, but count towards completing the week's hours.

**Internal activities:** non-billed hours and training appear as lines in the grid, follow the same submission and approval flow, count towards the week's hours and do not enter any project's cost.

**Expenses (2nd stage):** the team member submits the expense in a phase, with a receipt; the PM approves or rejects; approved ones go to finance, which marks them as paid. Approved expenses enter the project cost.

**Notifications:** in the app, in a notifications area. Optionally, a short email says there are new notifications, without details; each user can turn these emails off in the profile. They cover approved and rejected hours, comments on entries, vacation and unlock requests and their decisions; pending ones show the creation date and stay visible until resolved.

**Quick notices (toasts):** each user action gets immediate confirmation in a notice in the bottom right corner, which disappears after 4 to 5 seconds and can be closed. Four types: success (green), warning (amber), information (blue) and error (red, for example "Não foi possível guardar. Tente outra vez."). Examples: signed in and signed out, week submitted, week incomplete (does not allow submission), lines copied, vacation request submitted, unlock request sent, hours approved or rejected by the PM, language changed, password changed. Notices complement notifications: the notice confirms what the person did; the notification tells them what someone else did.

## Screens

Each role sees the minimum number of screens: the user 1, the PM 4 (Management with only Projects and phases, for their projects), the admin 4. Notifications and profile are not screens: they open as panels from the bell and the avatar, at the top of any screen.

| Screen | Who | Content |
| --- | --- | --- |
| Hours and vacation | User, PM, admin | Weekly hours grid and yearly vacation calendar on the same screen. Grid: lines added by the user (phase of a project in their team, internal activity or absence type) or copied from the previous week, without hours and without submitting; 0.5 h steps; totals per day and week; warning if hours are missing; blocked days in colour with the reason; submit week; request unlock. Calendar: select and submit vacation, withdraw a pending request, ask for approved days to be unlocked (with a reason), see colleagues' vacation to detect overlaps, the year's balance. |
| Approvals | PM, admin | Pending weeks per team member, with the submission date; approve everything or reject lines with a required note (the same for refusing unlocks, vacation and absences); unlock requests; vacation unlock requests (in the "Férias e ausências" tab, admin only). The PM sees only the lines of their projects; the admin also sees vacation, absences, internal activities and the PMs' hours. |
| Dashboard | PM, admin | A single screen with a view selector. PM: "Os meus projetos" (my projects: overview of the projects they are assigned to) or a specific project. Admin: the whole company, any project, or a PM (overview of that PM's projects). Overview: cost, margin, budget usage and traffic light per project, approved vs. pending cost, with sorting options (most critical first, days until it runs out, budget used, proposal value, PM, name). Project view: cost, margin, hours and days left per phase, chart of cumulative cost against the budget, hours per team member, team and hourly cost in each phase. Clicking a team member opens their record (projects and phases where they recorded hours, with the applied hourly cost). Export to Excel. |
| Management | Admin; PM only in Projects and phases, for their projects (team, hourly cost, close and reopen phases) | Four tabs. Users: name, email, job title, access (User, PM, Admin), base hourly cost, hours per week (part-time), base vacation days, status, reset password, deactivate and anonymise; carry over the previous year's vacation (from 1 January). Projects and phases: list of projects and detail with target margin, PMs, phases (value, close and reopen) and each phase's team with hourly cost. Calendar and absences: national public holidays (automatic), municipal ones and company days (with the unlock of that day's approved vacation, when that is what prevents setting it); absence types (all with approval); internal activities. Settings: company name and logo, hours per working day, overtime and daily maximum, weekend recording and whether it counts as overtime, traffic light limits. Create a project in a single step: code, name, client, target margin, PM and first phase with value and team. |
| Developer panel | Developer | Table of companies with status (active, in setup, suspended, closing), active users and pending invitations. Create a company and its first admin; resend invitation; suspend (nobody gets in, data kept) and reactivate; close with confirmation by name (data deleted 30 days later, can be reactivated until then). No access to hours, costs or projects. |

**Guided tutorial (tour):** on first sign-in, the app darkens the screen, highlights one button at a time and shows a short balloon with the explanation, with Next, Previous and Skip. The steps depend on the role. It can be seen again at any time from the avatar menu ("Ver tutorial"). Library: Driver.js.

| Role | Steps |
| --- | --- |
| User | 1. Current week and arrows for changing week · 2. Add project · 3. Type hours in a cell · 4. Public holiday and vacation lines filled in by themselves · 5. Copy previous week · 6. Week total · 7. Submit week · 8. Vacation calendar and team members' dots · 9. Submit vacation · 10. Notification bell |
| PM | The user's steps, plus: tabs · Approvals (approve the week or reject lines with a note) · Dashboard and "Os meus projetos" / project selector · traffic light and days until it runs out |
| Admin | The PM's steps, plus: company / PM / project selector · Management (users, projects and phases, calendar, settings) |

## Shared components

These elements are the same on every screen and are built only once. The Hours and vacation screen (desktop) is the reference for their behaviour.

| Component | Behaviour |
| --- | --- |
| Top bar | App and company logo; tabs according to role (user: none; PM and admin: Hours and vacation, Approvals, Dashboard and Management, which for the PM only has Projects and phases); bell and avatar. |
| Notifications (bell) | Panel with the list, unread ones highlighted, "Marcar todas como lidas" (mark all as read); clicking opens the related record and marks it as read; red dot on the bell when there are unread ones |
| Avatar menu | Name and email; PT/EN language; notification emails (on/off); Change password; View tutorial; Sign out |
| Notices (toasts) | Bottom right corner, 4 to 5 s, maximum 3; success, warning and information |
| Panels and menus | Only one open at a time; they close on clicking outside or with Esc |
| Add line | Menu with three groups: team projects, internal activities and absences; only shows what is not in the week yet |
| Moving between weeks | Previous/next arrows; approved or submitted weeks are read-only |

## Demo mode

A public demo, in the same app, without signing in.

- **Entry:** the `/demo` address opens the app directly on the admin's dashboard of a **demo company**, with the prototypes' sample data.
- **Also on the sign-in screen:** a discreet "Ver demonstração" (view demo) link under the sign-in card opens `/demo` (decided on 8 Nov 2026, because after "Entrar" in the demo the browser's back button no longer returns to it).
- **Isolation:** each visitor gets their own copy of the demo company, marked as a demo; the same data isolation applies, so visitors never see real companies or what other visitors did.
- **Banner at the top:** "Modo demonstração" (demo mode), with the **Ver como: Utilizador / PM / Admin** (view as) selector, which switches the visitor's role and tabs.
- **Real sign-in:** in the top right corner, instead of the avatar, an **Entrar** (sign in) button leading to the real sign-in (with two-step verification).
- **Everything can be changed**, but nothing is kept: the visitor's copy is deleted by itself shortly after they leave.
- **Blocked in the demo:** sending emails, changing passwords, creating real accounts and access to the developer panel. Exporting to Excel works with the sample data.
- **Request limit** per visitor, to prevent abuse.
- **Address:** `/demo` (also `/pt/demo` and `/en/demo`).

## Outside the MVP

The MVP does one thing: it records hours, multiplies them by the hourly cost and compares them with each phase's budget. Left for later, with the structure already prepared:

- Planning (planned hours per team member, phase and week; phase progress; alert when the planning does not meet the margin)
- Timer
- Occupancy rate
- Several currencies
- Expenses
- Teams (vacation and dashboard filters)
- Sign-in with Microsoft 365 or Google

Ideas that were not carried out, by priority:

- **First:** backups outside Railway (today they stay in the same region: they protect against mistakes, not against a failure of Railway itself) and an email alert when the app stops responding (`/api/health`; Sentry only catches errors, not outages).
- **Later:** export of all of a company's data (leaving and portability, GDPR).
- **Later (8 Nov 2026, a year of load in the trial):** archive project. Today only phases are closed: a finished project stays active forever, on the dashboard and in the Management list. Archiving takes it off the dashboard and puts it in an "Archived" section in Management (with its numbers kept).
- **Phone:** left out of the MVP; since 23 December 2026 the screens adapt to the phone (because of the demo).

## Technical requirements

- Stack: Next.js, shadcn/ui (React + Tailwind), PostgreSQL, Better Auth (sign-in and 2FA), Zod + React Hook Form (forms), Sentry (error monitoring), Resend (warning emails, verification codes and password recovery), Driver.js (guided tutorial), Sonner (quick notices, already included in shadcn/ui), next-intl (Portuguese and English, with every text in translation files from the start); everything else hosted on Railway.
- Design system: DESIGN.md (colours, typography, CSS for shadcn/ui, motion and loading). Section 9 defines the "premium feel": durations and curves, skeletons instead of spinners, optimistic updates, autosave, animated numbers and bars and respect for "reduce motion". Extra library: Motion.
- MVP for the computer only: a single desktop version, responsive across window sizes (from laptop to wide monitor). Since 23 December 2026, the same version adapts to the phone (DESIGN.md 8).
- Hosting on servers in the European Union (GDPR): Railway's EU West region, in Amsterdam.
- Daily backups.
- Data separated by company from the database up; each company has its own users, public holidays and settings.
- Currency per company already provided for in the data model; the MVP works only in euros.
- No Excel import: everything is created in the app, with quick flows (e.g. creating a project with phases and team in a single step). Exports in Excel (.xlsx). Projects start from zero in the app, without earlier costs.
- Generic approval flow (submitted → approved/rejected), reused by hours, vacation, unlocks and, later, expenses; extra statuses such as "paid" are added without redoing the flow.
- Configurable permissions by role, to add a "finance" role later without touching the existing code. Structure prepared for teams and planning in the future.
- Full export and deletion of a company's data, for when it leaves; periods agreed in the contract with each company.
- File storage in the EU (Railway Buckets) prepared from the start, for expense receipts; the buckets have no automatic copies, so they need their own.

## Decisions made

- MVP for the computer only: one responsive desktop version, instead of two versions that do not work well. The phone was left for after the MVP and was done on 23 December 2026.
- Target margin set project by project on creation, editable afterwards.
- The PM sees everything on their projects, including hourly costs.
- Each phase has its own budget.
- Each company sets its own public holidays, including municipal ones.
- Base vacation days set per team member, with the balance tracked from year to year.
- Exports in Excel.
- Weekends, overtime and maximum hours per day configurable by the admin.
- Projects start from zero in the app.
- The hourly cost is the cost to the company, without profit; the dashboard margin is the real profit.
- Planning, timer and expenses stay outside the MVP.
- PM is an access type (User, PM, Admin). Only people with PM access can be assigned as PM of a project, and the access is not removed from someone who is still PM of a project.
- The base hourly cost is only the suggested value when the person joins a phase. Changing the base does not alter the phases they are already in; changing the cost in a phase only counts for hours approved from then on.
- Users are never deleted: they are deactivated. On request (GDPR), a deactivated account can be anonymised (it becomes "Ex-colaborador N", former team member N), keeping the hours and costs in the projects.
- National public holidays calculated automatically, including the movable ones based on Easter; municipal ones repeat every year; company days apply only to the year they are created in.
- The admin manages the absence types and internal activities. Vacation is a system type; removing a type takes it out of the grid but keeps the old records.
- Working time: the company's hours per working day (8 h by default, 40 h a week) apply to everyone, except people with their own hours per week (part-time). The person's hours set the total for submitting the week, what public holidays and vacation fill in (weekly hours ÷ 5 per day) and from when hours count as overtime; overtime up to a daily maximum; weekend blocked by default.
- Closing a company deletes the data 30 days later; until then it can be reactivated.
- Public demo without signing in, in a copy of the demo company just for each visitor and deleted afterwards (nothing is kept), with a role selector and an Entrar button for the real sign-in.

**Also decided:** warning emails through Resend are in the MVP; overtime is an admin option in the company settings; the dashboard includes the cost chart; the occupancy rate is left for later.

## Decisions of 29 Oct 2026

Made in the review before development; already reflected in the rest of this document.

- **Calculations:** per phase; the project adds up the phases. Real values with their sign (a negative B enters the sums). The project's H = sum of the H of the active phases, each with its own c̄ (approximation). The project's D = B of the active phases ÷ r of the active phases.
- **Dashboard:** no actual margin KPI; shows the average target margin as a subtitle of the proposal value. The pending cost is always calculated from the pending hours.
- **Future tables** (planning, expenses, teams) stay out of the MVP schema.
- **Project PM:** PM or Admin access; at least one per project, required on creation.
- **Management for the PM:** only the Projects and phases tab, only their projects: team, hourly cost, close and reopen phases.
- **Approvals:** the admin's hours approved automatically on submission; a PM's hours on another PM's project approved by that PM.
- **Absences:** all need the admin's approval; they are recorded in the grid, also in advance.
- **Unlock:** frees the whole days; the PM of the indicated phase or the admin decides.
- **Vacation:** carried-over days calculated at year close (by the admin, from 1 January, in Management › Users) and editable by the admin; taken = all approved days, including future ones; it is not possible to request above the balance.
- **Working times with an effective date** (company and part-time), so as not to change past weeks.
- **Weekend:** two settings, "recording allowed" and "counts as overtime" (no by default).
- **Hours in advance** allowed; the week can be submitted before it ends, if the total is complete.
- **Unique email** on the platform: one person, one company.
- **Hourly cost with cents**, rounding only in the totals.
- **Create a project in a single step**, with PM and first phase.
- **Permissions** in a map of capabilities in the code (`server/auth/permissions.ts`).
- **Translated URLs** per language (`/pt/horas`, `/en/hours`).
- **Toasts:** four types, including error.
- **Pace (r):** the 4 full ISO weeks before the current week; D in working days.
- **Negative hours left** are shown with their sign.
- **An absence in a future week** can be requested on its own ("Pedir" button on the line).
- **Absence requests** group both calendar vacation and the grid's absence lines.
- **Authentication:** attempt limits (5 sign-ins in 15 min, 5 wrong codes, 3 resends in 10 min) and a 7-day session renewed with use. Recover password: the link opens the "Definir password nova" (set new password) screen, with the first access layout.
- **The admin's vacation and absences** are approved automatically on request, with an audit log entry (nobody decides on their own work and there may be only one admin).
- **Theme:** light mode only, even with the system in dark mode (decided on 16 Nov 2026: one thing less to maintain).
- **Card titles** (entry screens, panels) use the `h2` style (18 px) from DESIGN.md; the prototypes' 20 px are brought to the scale.
- **Shared structure (Phase 3):** without an uploaded logo, the top bar shows the company name in discreet text; Change password opens a side panel (current password, new and confirm, with the first access rules); "Ver tutorial" only appears with the tutorial (Phase 9); neutral sign-in toast ("Sessão iniciada · Olá, Ana.") and "Sessão terminada" on signing out; the counter on the Approvals tab comes with the screen (Phase 5); the developer has a simplified bar (logo, "Developer" and avatar).
- **Hours and vacation (Phase 4):**
  - **Today:** in development and in the tests, the app can fix today's date (`APP_TODAY=2026-12-03`, the day of the prototypes and the seed); in production it always uses the real date.
  - **Overtime:** allowed by default, up to the daily maximum (10 h). A day's excess over the expected hours is shown in that day's total and that day's entries are marked as overtime (weekend ones too, if the setting asks for it). If the admin turns overtime off, each day is limited to the person's expected hours. Weekends blocked by default; the admin can open them in the settings.
  - **Submitting:** the week's total has to be equal to or above the person's hours and no day can go over the daily maximum; each day does not have to be complete.
  - **Pending vacation** blocks those days for project hours and appears as "Férias · em aprovação" (vacation · pending), but only counts towards the total once approved.
  - **Lines without hours** can be removed (×) in a week not yet submitted.
  - **Vacation calendar:** arrows to change year; working days from today on can be selected; the team members' dots show only vacation (approved and pending) of the company's active colleagues, never other absences.
  - **Notifications:** the submitted week goes to the PMs of each project with lines in that week (to the admins, when the person is PM of that project) and to the admins for internal activities and absences; an unlock goes to the PMs of the indicated phase's project (to the admins, when the person asking is PM of that project).
  - **Copy previous week** copies the project and internal activity lines still available, without hours; absences are not copied.
  - **Note per entry** is left out of this phase.
  - **Narrow windows:** the grid scrolls sideways inside the card (as in the prototype); below 768 px one day is shown at a time (DESIGN.md 10).
  - **Page titles** stay inside the area protected by role; to be reviewed when every screen exists.
- **Approvals (Phase 5):**
  - **Emails:** in this phase only in-app notifications; the short warning email ("there are new notifications", can be turned off in the profile) comes in Phase 9, for all notifications at once.
  - **Approved week:** whoever submitted is notified when the whole week is approved ("approved by" whoever made the last approval); a rejection notifies at once, with the note.
  - **Hourly cost of internal activities:** on approval the person's base hourly cost is stored (they do not enter any project's cost).
  - **Rejecting every line** one can see: the card disappears without an approve button and the week becomes "Com linhas rejeitadas" (with rejected lines) for whoever submitted it.
  - **Unlocks:** seen and decided by the PMs of the indicated phase's project and by any admin; when the person asking is PM of that project, only by the admins.
  - **Admin who is also a PM:** sees and decides everything, except their own hours (already approved on submission).
  - **Order:** from oldest to most recent (submission date), in every tab.
- **Management (Phase 6):**
  - **Absence types:** no "Approval" switch (they all need the admin's approval); the prototype shows it, the specification wins.
  - **Create a project in a single step**, in a side panel: code, name, client, target margin, PM and first phase with value and team.
  - **Effective date of the working time** (a person's hours per week, the company's hours per working day): "A partir de" (from) field, which starts on the following Monday; does not accept dates that affect already submitted weeks.
  - **Days carried over** from the previous year editable in the user panel, under the vacation days per year.
  - **Logo:** stored through an S3-compatible interface (Railway Buckets); in development and tests, in a local folder. PNG or SVG up to 1 MB.
  - **Safeguards:** there is always at least one active admin; admins cannot deactivate themselves; PM access is not removed from someone who is still PM of a project; deactivating a person ends their sessions.
  - **Audit log:** everything is recorded (who, when, previous and new value); the screen for viewing it is left for when it is asked for.
  - **Saving:** Projects and phases and Settings gather the changes in one save button, with "Há alterações por guardar" (there are unsaved changes); the calendar lists (days, absence types, activities) save at once.
  - **Logo in the demo:** turned off on the server (the public demo does not keep files from passers-by).
  - **Removing** days, absence types and internal activities archives them: they leave the grid and the menu, the old records stay. Vacation is a system type and cannot be removed.
- **Dashboards (Phase 7):**
  - **View selector:** admin Company | By PM | Project; PM My projects | Project. "Project" opens the list of visible projects; the project view has its own address (`/dashboard/projetos/<id>`) and keeps "Todos os projetos" (all projects). View, PM and order stay in the address.
  - **By PM:** whoever is PM of at least one active project, in alphabetical order; the first by default.
  - **Order:** "Ordenar por" (sort by) with the six options; by default "Mais crítico primeiro" (most critical first): red, amber and green; within the colour, whichever runs out first and, if tied, the highest usage. In days until it runs out, used-up ones first and those with no pace at the end.
  - **Pending cost per project:** small line under the cost, only when there are pending hours.
  - **Project team:** people with approved hours on the project and people in a team with no hours yet. "Hourly cost in the current phase" is that of the most recent active phase the person is in; the cost is the actual one (hourly cost stored on approval).
  - **Team member record:** the admin sees every project; the PM only the lines of their projects. One row per project and phase (and per hourly cost, if it changed during the phase); approved hours only.
  - **Chart:** from the first week with approved hours to the current week; the current week's pending hours in a final dashed segment; tip on hover and with the keyboard, and a description for screen readers.
  - **Excel:** overview in one "Projetos" sheet with totals; project with "Resumo", "Fases", "Equipa", "Custo por semana" and "Horas aprovadas". Formatted numbers, in the session language; downloaded from a read-only address.
  - **Animations:** the KPIs count up only the first time they open in each browser session; the traffic light pulses when a project's colour has changed since the last time the browser saw it in that session.
- **Developer panel (Phase 8):**
  - **Dates:** the company stores when it was suspended ("Desde 28 nov 2026") and each person when they last signed in; the company's last activity is the most recent among its users.
  - **Status:** the company goes from "Em configuração" (in setup) to "Ativa" (active) when the first admin sets their password on first access.
  - **New company:** default settings (8 h per working day), Vacation as a system type and the sample's absence types and internal activities (removable). First admin with the job title "Administrador", base hourly cost of 0 € and 22 vacation days, to be completed in Management. Email with a temporary password in the language the developer is using the app in.
  - **Suspended or closing:** the sign-in screen refuses after the right password ("O acesso a esta empresa está suspenso. Fale com o suporte.", access to this company is suspended, contact support); suspending and closing end the open sessions.
  - **Actions:** "Reenviar convite ao admin" (resend invitation to the admin) only in setup (new temporary password); "Reativar" (reactivate) returns to "Ativa" if someone has already signed in, otherwise to "Em configuração"; closing asks for the company's name and schedules the deletion for 30 days later.
  - **Deletion:** a script deletes the company and all its data (people, sessions and audit log included) once the date has passed; it runs once a day as a scheduled job on Railway. The demo company cannot be closed and appears with the "Demonstração" mark, without actions.
  - **Developer account:** `pnpm developer:create` reads `DEVELOPER_EMAIL` (and `DEVELOPER_NAME`, optional), creates or updates the account and shows a temporary password once in the terminal; on first access it asks for a new one.
  - **Table:** from the most recent company to the oldest. All the developer's actions go into the company's audit log.
- **MVP extras (Phase 9):**
  - **Warning emails:** sent when a notification is created, at most one per person every 15 minutes; only to people with the emails turned on and active, never in the demo. They only say how many notifications are unread, with the "Abrir o Timesheet" (open Timesheet) button and how to turn them off in the avatar menu, in the person's language. They go out after the action responds.
  - **Tutorial:** a single route per role that changes screen by itself (Hours → Approvals → Dashboard → Management) and continues where it was; "Saltar" (skip) or finishing closes it. It appears once per person (stored in the account) and can be seen again in "Ver tutorial". Steps whose element is not on screen are skipped, except the one about public holidays and vacation, which in a week without them highlights the grid (5 Nov 2026: the counter jumped from 3 to 5). Balloon with the DESIGN.md tokens, "Anterior", "Seguinte", "Saltar" and "3 de 12"; no animation with "reduce motion". The developer has no tutorial.
  - **Motion:** review of every screen against section 9 of DESIGN.md and `Movimento.dc.html`, including new rows with fade and height, cross-fade when switching tab or view, the grid sliding 8 px when changing week and the pressed button at 98 % scale.
- **Launch (Phase 10):**
  - **Release:** with the GitHub repository connected to Railway, each push to `main` releases after CI (lint, typecheck, tests and end-to-end tests) passes. Migrations (`prisma migrate deploy`) before each release and a health check at `/api/health`.
  - **Railway (Hobby plan, EU West):** configured through the CLI, with each command shown beforehand; app, PostgreSQL with daily copies, a bucket with a second copy bucket (daily copy of the files in the same scheduled job as the company deletion), if the plan allows it.
  - **Database copies:** the Hobby plan has no copies of the PostgreSQL disk, so the daily job makes a `pg_dump` (client 18, in its own image, `Dockerfile.jobs`) to the `base-de-dados-copia` bucket, keeping 14 days. Since 22 Nov 2026 the copies are encrypted, with a key kept outside the repository. They stay in the same Railway region: they protect against mistakes and damaged data, not against a failure of Railway itself. How to restore: `docs/HOSTING.md`.
  - **Sentry:** errors only, without session recording, EU region (free Developer plan). Source maps sent at build time (`SENTRY_AUTH_TOKEN`, organisation token). No personal data: in the app, all `dataCollection` turned off (IP, cookies, headers, bodies and parameters; `sendDefaultPii` no longer exists in Sentry 11), no performance tracing (`tracesSampleRate: 0`) and the password recovery token filtered out (`lib/sentry-scrub.ts`; 22 Nov 2026); and, in Sentry, "Prevent Storing of IP Addresses" and the default data filters turned on.
  - **First access:** no seed or sample data in production; the developer account is created once with `pnpm developer:create` and the first real company in the panel.
  - **Tests:** the end-to-end ones do not run against production (they create data); against production, only a read-only check (sign-in and `/api/health`). Accessibility with automated axe (no serious errors) on the main screens, plus a manual list.
- **Demo mode (Phase 11):**
  - **One copy per visitor:** `/demo` creates a copy of the sample company (the same as the seed's, with the prototypes' dates) just for that visit, in 2 to 3 seconds; the specification said a shared company reset every night, changed on 5 Nov 2026 so that nothing a visitor does is kept or seen by others. The copy is deleted 2 hours after last use (checked on each new entry and in the daily job). At most 200 copies at the same time; above that, "the demo is full, try again shortly". The copies do not appear in the developer panel.
  - **Visitor session:** normal Better Auth sessions for the copy's three people, Carlos Mendes (Admin), Pedro Matos (PM) and Ana Ribeiro (User), without a password; "Ver como" switches person and "Entrar" ends the session and opens the real sign-in. It starts as admin, on the dashboard.
  - **People's emails:** `@exemplo.example`, with a mark of the copy (e.g. `ana.ribeiro+k3f9@exemplo.example`), because each email can only exist once.
  - **Tutorial:** does not open by itself; "Ver tutorial" is in the banner, because the avatar menu gives way to the Entrar button.
  - **Banner:** below the top bar (since 30 December 2026, like in the other apps): "Demonstração", a sentence saying the data is made up and is not kept, "Ver como" and "Ver tutorial"; `status-tint` background.
  - **Limits per IP:** 10 new copies in `/demo` per hour (above that, the card says "Demasiadas demonstrações abertas a partir daqui. Tenta daqui a pouco.", too many demos opened from here) and 60 actions per minute (above that, the action is refused and the screen shows its usual error, such as "Não foi possível guardar"; changed on 5 Nov 2026 instead of a separate toast, which meant touching every screen). Navigating does not count. Kept in memory (a single app instance); since 9 Dec 2026 the app sleeps when there are no visits and the counters restart when it wakes up (the cap of 200 copies is in the database and still applies).
  - **Language:** `/demo` follows the browser language, like the root; `/pt/demo` and `/en/demo` fix it.
  - **Blocks on the server:** besides emails, passwords, new accounts, logo and developer panel, a person's email does not change in the demo ("email already exists" would reveal which accounts are on the platform); and the email sending itself refuses any recipient in a demo copy.
- **Fixes from the production trial (6 Nov 2026):** a fictitious company ("Ensaio Arquitetura") used through the real interface, with 6 people, 3 projects and 5 weeks of hours; the dashboard calculations matched and the problems found were fixed one by one. Decided:
  - **Working times with an effective date:** a new working time on the same Monday as another replaces it; a change that does not alter the working time warns instead of saying "updated"; when creating a person there is an "A partir de" field, as when editing.
  - **Approved unlock:** the week leaves Approvals until the person submits again (the PM does not approve hours they have just returned for correction).
  - **Rejected line:** the rejection also opens the other lines on the days of the rejected line, like the unlock, so that the person can move hours from one phase to another.
  - **Dashboard table:** the PM column shows the first name and "+1" (all of them on hover) and the budget usage bar has a minimum width.
  - **Verification code:** each new code cancels the previous one. This was already so (Better Auth keeps one code per attempt and replaces it on resending); confirmed in the app, no change.
  - **Developer panel:** suspending asks for confirmation, like closing; and suspending, reactivating and closing ask for a new code by email before going ahead (a check at that moment, besides the sign-in one).
  - **Date picker:** the browser's native one stays (it follows the browser's language, not the app's).
  - **Language on signing in (7 Nov 2026):** the one stored for the person applies (avatar menu); the sign-in screen's switcher only changes that screen. The sign-in screen's language is only stored when the person still has to choose a password (first access, or after the admin resets it). Changing language keeps the rest of the address (the open week, the tab).
  - **Visual details (8 Nov 2026):** the user list shows a working time change already scheduled ("20 h a partir de 7 dez"); in a submitted week, hours that can no longer be changed appear only as a number, without a box (the prototype shows them as disabled fields); in the vacation calendar, past days appear faded, like the weekend.
- **Logic bugs (13 Nov 2026):** decided:
  - **Phase team:** people with undecided hours in the phase (draft, submitted or rejected) are not removed from the team; the app refuses with a notice.
  - **Calendar:** a municipal public holiday or company day is not added on a day where someone already has hours or vacation; the app refuses with a notice.
  - **Part-time:** hours per week are multiples of 2.5 h (20, 22.5, 25, 30…), so that the day (week ÷ 5) fits in half hours.
  - **Carried-over days:** to be done after this batch of fixes, before 31 Dec 2026.
  - **Vacation year close (14 Nov 2026):** the admin carries over in a panel in Management › Users, only the previous year and only from 1 January; in the person's first year in the app the field comes at 0, with a notice; no new deadline or limit (maximum of 60, as in the user panel); no notice in the calendar before the close; withdrawing or deciding vacation in a year already carried over is still possible, and the panel warns when what is left has changed. Deactivated people do not appear; once reactivated, they appear again (15 Nov 2026). The button only appears when there is someone from that year who is not deactivated. Saving a person without touching the carried-over days does not save them again.
  - **Visual adjustments, batch 1 (16 Nov 2026):** in the hours grid, the days are aligned to the right, above the numbers (as in the Approvals grid); the calendar legend says "Colaboradores de férias" (and the tutorial "colaboradores"); in Approvals the PM's sentence at the top is removed (the admin's stays, and so do those at the bottom of each card).
  - **No dark mode (16 Nov 2026):** the app always stays light, even with the system in dark mode; the "Tema" (theme) option leaves the avatar menu, and so does `next-themes`. Only the tab icon keeps the variant for dark browsers. Reason: one thing less to maintain.
  - **Unlock:** on reopened days a new line can be added (another phase of the team, internal activity or absence); the line only accepts hours on those days and the rest of the week stays closed.
  - **Budget usage:** shown with one decimal ("100,4 %"), so that the number and the traffic light colour always say the same; it is never rounded to hide spending.
  - **Vacation with the same flow as hours:** the team member withdraws a still pending request without approval; asks for approved vacation days to be unlocked, with a reason, and the admin approves or refuses with a reason; the admin also unlocks directly, with a reason, and the person is notified. Unlocked days leave the vacation and return to the balance; past days become normal days in the grid again. This is how a company day is set where someone already had vacation.
  - **Vacation: details (14 Nov 2026):** the whole request is withdrawn; the unlock is for consecutive days, as with hours; the admin's direct unlock is in the Management Calendar, only for company days and from the current year on; the request card is in "Férias e ausências"; only vacation from the current year on can be unlocked; the days stop counting ("cancelled"), without being deleted; refusing pending vacation in an already submitted week also opens those days.
