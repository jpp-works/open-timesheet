# Accessibility

Phase 10 check (DESIGN.md 9.6 and the interface rules in ARCHITECTURE.md). The automated part
runs on every push in CI; the manual part is done before each major release.

## Automated (CI)

| What | Where |
| --- | --- |
| axe, WCAG 2.1 A and AA rules, with no serious or critical errors: sign-in, Hours, Approvals, Dashboard (company and project), the four Management tabs and the developer panel (light mode only, since 16 Nov 2026) | `tests/e2e/a11y.spec.ts` |
| `Esc` closes panels, dialogs, menus and the tutorial | `management`, `dashboard`, `tutorial`, `notifications` |
| Focus on the first field when a dialog opens (close company) | `developer.spec.ts` |
| The chart can be read with the arrows, `Home`, `End` and `Esc`, and has a description and a table for screen readers | `dashboard.spec.ts` |
| "Reduce motion": instant transitions and animations, KPIs without counting up | `motion.spec.ts`, `dashboard.spec.ts` |
| The focus ring appears without animation | `motion.spec.ts` |
| No screen overflows from 360 to 1920 px | `shell`, `dashboard`, `developer`, `management`, `approvals` |

## Manual (before each release)

Fixes made in this check: read-only grid cell without `aria-label` on a `div` (the project and
the day come from the table headers); avatar initials decorative only (the button has the full
name); suspended companies in the developer panel without lowered opacity (the secondary text
lost contrast).

- [ ] **Keyboard:** on each screen, `Tab` goes through everything in visual order, without traps;
      the menus (Select, dropdown, popover) open with `Enter`/`Space` and are navigated with the
      arrows.
- [ ] **Grid:** type hours with the keyboard only (`Tab` between cells), add a line, copy the week
      and submit.
- [ ] **Visible focus:** the focus ring can be seen on every button, link, field and cell.
- [ ] **Panels:** on opening, focus goes to the first field; on closing, it returns to the button
      that opened them.
- [ ] **Screen reader** (NVDA or VoiceOver): sign in, record a week and approve; toasts are
      announced; the statuses (approved, rejected, traffic light) are stated in text and not only
      by colour.
- [ ] **200 % zoom:** the content stays readable and usable without cutting off text.
- [ ] **Contrast:** the tokens have already been validated (DESIGN.md); confirm by eye the text on
      `muted` and the traffic light's colour dots.
