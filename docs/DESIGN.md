# Timesheet — Design System

Sober, technical and quick to use. A single accent colour (teal #0B5563) on a warm background (#F6F6F4). Light mode only.

This file is the source of truth for any project that follows this design system (the Timesheet app and others). The token names follow the CSS variables of **shadcn/ui**, so the CSS block below can go straight into `globals.css`.

**Light mode only (16 Nov 2026):** dark mode was removed from the Timesheet app, to have fewer things to maintain. The old prototypes (`*.dc.html`, outside this repository) still had dark mode.

---

## 1. Principles

1. **Simple before complete.** Each screen answers one question. The rest is one click away.
2. **Numbers first.** Numeric values align to the right, use the mono font (fixed-width digits) and are never decorated.
3. **One accent colour.** `primary` marks the main action and what is selected. Everything else is neutral. At most one `primary` action per screen or section.
4. **Colour with meaning.** `success`, `warning` and `destructive` are reserved for statuses. They always come with text or an icon, never colour alone.
5. **Flat surfaces.** Cards with a `border` outline, without shadows or gradients. Hierarchy comes from space and font weight. Only what floats above the page (menus, side panels, dialogs, toasts) has a soft shadow, to show that it is in front.
6. **Motion with a purpose.** Short, discreet and always explaining something: what opened, what changed, what is loading. See section 9.

---

## 2. Colours

| Token | Light | Use |
| --- | --- | --- |
| `background` | #F6F6F4 | Page background |
| `foreground` | #14181F | Main text |
| `card` | #FFFFFF | Cards, tables, panels |
| `card-foreground` | #14181F | Text on `card` |
| `popover` | #FFFFFF | Menus, popovers, tooltips |
| `popover-foreground` | #14181F | Text on `popover` |
| `primary` | #0B5563 | Main action, links, active selection |
| `primary-foreground` | #FFFFFF | Text on `primary` |
| `secondary` | #E9E9E4 | Secondary buttons, neutral chips |
| `secondary-foreground` | #0B5563 | Text on `secondary` |
| `muted` | #EFEFEB | Supporting areas, alternate rows, blocked states |
| `muted-foreground` | #5C626E | Secondary text: captions, dates, units |
| `accent` | #EFEFEB | Hover of menu items and rows |
| `accent-foreground` | #14181F | Text on `accent` |
| `border` | #DCDCD6 | Dividers and card outlines |
| `input` | #8C919B | Outline of form fields |
| `ring` | #0B5563 | Focus ring |
| `success` | #2E7A4E | Positive status (approved, green traffic light) |
| `warning` | #8F5C00 | Attention (submitted, amber traffic light) |
| `destructive` | #B23A30 | Error, rejected, delete actions |
| `status-tint` | #DEEFF2 | Soft highlight background (selection, unread) |
| `shine` | #F7F7F4 | Shine that crosses the loading skeletons |
| `shadow-float` | 0 8px 24px · 12 % | Soft shadow of what floats: menus, panels, dialogs, toasts (prototype value) |
| `overlay` | #0F1420 · 40 % | Background that darkens behind side panels and dialogs (prototype value) |

**Contrast:** every text pair meets at least 4.5:1. `input` and `ring` meet 3:1 on `card`.

---

## 3. Typography

- **Sans (interface):** Inter, weights 400, 500 and 600.
- **Mono (numbers):** JetBrains Mono, weight 500. Only for values in tables, grids and indicators.
- No italics.
- Only weights 400, 500 and 600; never bold (700). The strongest emphasis (e.g. today) uses 600.

| Style | Size / line height | Weight | Family |
| --- | --- | --- | --- |
| `display` | 32 / 38 px | 800 | Sans |
| `h1` | 24 / 32 px | 600 | Sans |
| `h2` | 18 / 26 px | 600 | Sans |
| `body` | 14 / 20 px | 400 | Sans |
| `body-strong` | 14 / 20 px | 500 | Sans |
| `small` | 12 / 16 px | 400 | Sans |
| `figure` | 14 / 20 px | 500 | Mono |

In Tailwind: `display` = `text-[32px] leading-[38px] font-semibold`, `h1` = `text-2xl font-semibold`, `h2` = `text-lg font-semibold`, `body` = `text-sm`, `small` = `text-xs`, `figure` = `font-mono text-sm font-medium tabular-nums`.

Card titles (entry screens, panels) use `h2`. The prototypes have some sizes outside this scale (20, 15 and 13 px); in the app they are brought to the nearest style below (`h2`, `body`, `small`).

---

## 4. Spacing and radii

**Spacing (4 px grid):**

| Token | Value | Tailwind | Use |
| --- | --- | --- | --- |
| `space-1` | 4 px | `1` | Icon and text, inside chips |
| `space-2` | 8 px | `2` | Between elements of a group |
| `space-3` | 12 px | `3` | Padding of fields and buttons |
| `space-4` | 16 px | `4` | Card padding, gutter on the phone |
| `space-6` | 24 px | `6` | Between sections, card padding on desktop |
| `space-8` | 32 px | `8` | Page margins on desktop |

**Radii:**

| Token | Value | Tailwind | Use |
| --- | --- | --- | --- |
| `radius-sm` | 4 px | `rounded-sm` | Chips, checkboxes, cells |
| `radius-md` | 10 px | `rounded-md` | Fields and menu items |
| `radius-lg` | 18 px | `rounded-lg` | Cards, panels, dialogs |
| `radius-full` | 9999 px | `rounded-full` | Buttons, tabs, switchers, avatars, circular indicators |

---

## 5. CSS for shadcn/ui (Tailwind v4)

Paste into `app/globals.css`, replacing the colour variables generated by shadcn:

```css
@import "tailwindcss";
@import "tw-animate-css";

/* Light mode only (16 Nov 2026). The variant is tied to a .dark class that never exists:
   without this line, `dark:` classes (e.g. from new shadcn components) would follow the
   system's dark mode. */
@custom-variant dark (&:is(.dark *));

:root {
  --radius: 18px;

  --background: #F6F6F4;
  --foreground: #14181F;
  --card: #FFFFFF;
  --card-foreground: #14181F;
  --popover: #FFFFFF;
  --popover-foreground: #14181F;
  --primary: #0B5563;
  --primary-foreground: #FFFFFF;
  --secondary: #E9E9E4;
  --secondary-foreground: #0B5563;
  --muted: #EFEFEB;
  --muted-foreground: #5C626E;
  --accent: #EFEFEB;
  --accent-foreground: #14181F;
  --destructive: #B23A30;
  --border: #DCDCD6;
  --input: #8C919B;
  --ring: #0B5563;

  --success: #2E7A4E;
  --warning: #8F5C00;
  --status-tint: #DEEFF2;
  --shine: #F7F7F4;
  --shadow-float: 0 8px 24px rgb(15 20 32 / 0.12);
  --overlay: rgb(15 20 32 / 0.4);

  --chart-1: #0B5563;
  --chart-2: #3F8A99;
  --chart-3: #86BAC4;
  --chart-4: #2E7A4E;
  --chart-5: #8F5C00;

  --sidebar: #FFFFFF;
  --sidebar-foreground: #14181F;
  --sidebar-primary: #0B5563;
  --sidebar-primary-foreground: #FFFFFF;
  --sidebar-accent: #EFEFEB;
  --sidebar-accent-foreground: #14181F;
  --sidebar-border: #DCDCD6;
  --sidebar-ring: #0B5563;
}

@theme inline {
  --font-sans: var(--font-inter), system-ui, sans-serif;
  --font-mono: var(--font-jetbrains-mono), ui-monospace, monospace;

  --radius-sm: 4px;
  --radius-md: 10px;
  --radius-lg: var(--radius);

  --color-background: var(--background);
  --color-foreground: var(--foreground);
  --color-card: var(--card);
  --color-card-foreground: var(--card-foreground);
  --color-popover: var(--popover);
  --color-popover-foreground: var(--popover-foreground);
  --color-primary: var(--primary);
  --color-primary-foreground: var(--primary-foreground);
  --color-secondary: var(--secondary);
  --color-secondary-foreground: var(--secondary-foreground);
  --color-muted: var(--muted);
  --color-muted-foreground: var(--muted-foreground);
  --color-accent: var(--accent);
  --color-accent-foreground: var(--accent-foreground);
  --color-destructive: var(--destructive);
  --color-border: var(--border);
  --color-input: var(--input);
  --color-ring: var(--ring);
  --color-success: var(--success);
  --color-warning: var(--warning);
  --color-status-tint: var(--status-tint);
  --color-shine: var(--shine);
  --shadow-float: var(--shadow-float);
  --color-overlay: var(--overlay);
  --color-chart-1: var(--chart-1);
  --color-chart-2: var(--chart-2);
  --color-chart-3: var(--chart-3);
  --color-chart-4: var(--chart-4);
  --color-chart-5: var(--chart-5);
  --color-sidebar: var(--sidebar);
  --color-sidebar-foreground: var(--sidebar-foreground);
  --color-sidebar-primary: var(--sidebar-primary);
  --color-sidebar-primary-foreground: var(--sidebar-primary-foreground);
  --color-sidebar-accent: var(--sidebar-accent);
  --color-sidebar-accent-foreground: var(--sidebar-accent-foreground);
  --color-sidebar-border: var(--sidebar-border);
  --color-sidebar-ring: var(--sidebar-ring);
}

@layer base {
  * { @apply border-border outline-ring/50; }
  body { @apply bg-background text-foreground font-sans antialiased; }
}
```

**Fonts (Next.js), in `app/[locale]/layout.tsx`:**

```tsx
import { Inter, JetBrains_Mono } from "next/font/google";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });
const mono = JetBrains_Mono({ subsets: ["latin"], weight: ["500"], variable: "--font-jetbrains-mono" });

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-PT" suppressHydrationWarning>
      <body className={`${inter.variable} ${mono.variable}`}>{children}</body>
    </html>
  );
}
```

No dark mode: there is no `.dark` class or `next-themes` (removed on 16 Nov 2026).

---

## 6. Content and tone

- The Portuguese texts are in European Portuguese, in short sentences.
- Buttons with verbs in the infinitive: **Submeter semana** (submit week), **Aprovar** (approve), **Guardar** (save).
- Units always visible: `7,5 h`, `12 450 €`, `28 %`. Decimal comma, space as the thousands separator.
- No emoji in the interface.

---

## 7. Iconography

- **Lucide** (the shadcn/ui set), 1.5 px stroke.
- 16 px next to text, 20 px in navigation.
- Always in `foreground` or `muted-foreground`; in `primary-foreground` inside `primary` buttons.
- On a main action, the icon goes with the label, never replaces it.

---

## 8. Responsiveness

- Mobile first. Tailwind breakpoints: `sm` 640, `md` 768, `lg` 1024, `xl` 1280 px.
- Side gutter: `space-4` on the phone, `space-8` from `lg`.
- Wide tables become stacked cards below `md`.
- Touch areas of at least 40 × 40 px on the phone.
- **Timesheet app:** made for the computer (from 1280 px to wide monitors) and, since 23 December 2026, adapted to the phone below `md`: the tabs at the bottom of the screen with an icon each, tables as cards (`data-stack` and `data-label`, in `globals.css`), one day at a time in the hours grid and fields with 16 px text (otherwise the iPhone zooms the page). The company name and logo show in the top bar from `sm`, where they fit: with tabs in the bar they leave between `md` and `lg`, and between `lg` and `xl` they take up to 112 px (a long name ends in "…").

---

## 9. Motion and loading

Motion serves three purposes: showing where an element comes from, confirming that an action worked and saying that something is loading. It is never decorative and never forces anyone to wait. If someone notices an animation, it is too slow.

### 9.1 Tokens

| Token | Value | Use |
| --- | --- | --- |
| `duration-fast` | 120 ms | Hover, focus, pressed button, checkbox, switch |
| `duration-base` | 180 ms | Menus, popovers, tooltips, content switching (tabs, weeks) |
| `duration-slow` | 260 ms | Side panels, dialogs |
| `duration-data` | 600 ms | Numbers counting up, bars filling, chart line |
| `ease-out` | `cubic-bezier(0.2, 0, 0, 1)` | Everything that enters |
| `ease-in` | `cubic-bezier(0.4, 0, 1, 1)` | Everything that leaves |
| `ease-in-out` | `cubic-bezier(0.4, 0, 0.2, 1)` | What changes place or size |

**Rules:** exits are faster than entries (about 70 % of the duration). Toasts (400 ms to enter) and the traffic light pulse (1 s) are deliberate exceptions: they are notices and should be seen. Movement is at most 24 px. Nothing jumps or bounces, no spring effect.

Add to `app/globals.css`:

```css
:root {
  --duration-fast: 120ms;
  --duration-base: 180ms;
  --duration-slow: 260ms;
  --duration-data: 600ms;
}

@theme {
  --ease-out: cubic-bezier(0.2, 0, 0, 1);
  --ease-in: cubic-bezier(0.4, 0, 1, 1);
  --ease-in-out: cubic-bezier(0.4, 0, 0.2, 1);
  --animate-shimmer: shimmer 1.5s linear infinite;

  @keyframes shimmer {
    from { background-position: 200% 0; }
    to { background-position: -200% 0; }
  }
}

@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
  }
}
```

### 9.2 Elements

| Element | Entry | Exit |
| --- | --- | --- |
| Menus and popovers (avatar, bell, "Adicionar projeto", "⋯" actions) | Fade + scale from 96 % to 100 %, from the button that opened them · `base` | Fade · 120 ms |
| Side panel (user, new company) | Slides 24 px from the right + fade; the background darkens to 40 % · `slow` | Reverse · 180 ms |
| Confirmation dialog (close, anonymise) | Fade + scale from 98 % to 100 % · `slow` | Fade · 150 ms |
| Toast | Rises 16 px + fade · 400 ms; the other toasts reposition smoothly | Fade + 8 px to the right · 260 ms |
| Tabs and view switching | Cross-fade of the content · `base`; the top bar never moves | — |
| Previous / next week | The grid content slides 8 px in the arrow's direction + fade · `base` | — |
| New row (grid, tables) | Fade + height from 0 to the final value · `base` | Reverse · 150 ms |
| Hover on rows, items and buttons | Background colour only · `fast` | — |
| Pressed button | Scale 98 % · `fast` | — |
| Focus ring | Appears without animation, to be immediate on the keyboard | — |

### 9.3 Loading

- **Nothing is shown for the first 300 ms.** This avoids a flickering screen when the data arrives quickly.
- **After 300 ms, a skeleton:** blocks in `muted` with the exact shape of the final content (table rows with the same height, KPI cards, chart area) and the same radius. A shine crosses them (`animate-shimmer`). The page does not jump when the data arrives.
- **One skeleton per area, not per page:** the top bar and titles appear at once; only the areas with data load. In Next.js, one `loading.tsx` per route and `<Suspense>` per section.
- **Navigation bar:** 2 px in `primary` at the top of the screen, only if the page change takes more than 300 ms.
- **Buttons that wait for the server** (Submeter semana, Aprovar, Exportar Excel, Guardar): 16 px spinner on the left, label saying what is happening ("A submeter…", submitting) and the button disabled until it finishes. The width does not change.
- **Never:** a full-page spinner, a splash screen, or blocking the whole page while one part loads.

### 9.4 Perceived speed

- **Optimistic updates** when typing hours, approving or rejecting lines, marking notifications as read and turning switches on or off: the screen changes at once and the server confirms in the background (`useOptimistic`). If it fails, the value goes back to the previous one and a `destructive` toast appears: "Não foi possível guardar. Tente outra vez." (could not save, try again).
- **Autosave in the grid** 800 ms after the person stops typing. Next to the total, "A guardar…" (saving) appears and then "Guardado" (saved), in `muted-foreground`, which disappears after 2 s.
- **Preloading:** the tabs and the dashboard's project rows use Next.js `<Link>`, which preloads when it appears on screen.

### 9.5 Live data

- **KPIs:** the numbers count from 0 to the value in `duration-data`, with `ease-out`, only the first time the screen opens in the session. On changing the filter they cross-fade instead of counting again.
- **Usage bars:** the width grows from 0 to the value in `duration-data`, with a 40 ms delay between rows (at most 8 animated rows).
- **Cumulative cost chart:** the budget line appears first and the cost line is drawn from left to right in `duration-data`.
- **Traffic light:** when a project changes colour, the colour changes in 300 ms and the dot pulses once, with a ring that grows and disappears in 1 s.
- **Submitted week:** a tick drawn in 400 ms inside the success toast. It is the app's only moment of "celebration".

### 9.6 Accessibility

- With "reduce motion" turned on in the system, everything is instant: no movement, no numbers counting up, skeletons without the shine.
- Motion is never the only way of communicating: the status is also in the text or the icon.
- When a panel or dialog opens, focus goes to the first field; on closing, it returns to the button that opened it. `Esc` always closes.

### 9.7 Tools

- **tw-animate-css** (already included in shadcn/ui): entries and exits of menus, popovers, panels and dialogs through the `data-[state=open]:animate-in` and `data-[state=closed]:animate-out` classes, with the durations and curves above.
- **Skeleton** from shadcn/ui, with `animate-shimmer`: gradient `linear-gradient(90deg, var(--muted) 25%, var(--shine) 37%, var(--muted) 63%)` with `background-size: 400% 100%`.
- **Sonner** for the toasts: bottom right corner, 4.5 s, at most 3 visible. Four types: success (`success`), warning (`warning`), information (`primary`) and error (`destructive`).
- **Motion** (`motion`): numbers counting up, rows entering and leaving (`AnimatePresence`), repositioning of the toasts and the chart line.

---

## 10. Timesheet app patterns

Specific to the app.

- **Weekly grid:** hour cells in `card` with a `border` outline and `radius-sm`; blocked days (public holidays, weekend, vacation) in `muted`, with the reason in `muted-foreground`; today marked with `primary` in the header; totals in the `figure` style. Below `md`, it shows one day at a time.
- **Entry statuses:** `radius-sm` chip with text and a colour dot. Draft (neutral), Submitted (`warning`), Approved (`success`), Rejected (`destructive`).
- **Traffic light:** colour dot and word together: "Dentro do orçamento" (within budget, `success`), "Atenção" (attention, `warning`), "Excedido" (exceeded, `destructive`). Limits set by the admin (75 % and 100 % by default).
- **Dashboard:** four KPIs in cards at the top and a table of projects with a budget usage bar, hours left and days until it runs out in `figure`, and the traffic light in the last column.
- **Shared look (30 December 2026):** the top bar, the demo banner below it, the tabs, the logo and the corners are the same in Open Timesheet, Open Transcriber and Open Timelogger. Since 31 December 2026 each one has its own accent colour, to tell them apart: teal here, navy blue in Transcriber and purple in Timelogger.
- **Logos:** a `primary` square with a timesheet and a tick, and the name in lower case (`AppLogo`). Each client company's logo appears at the top of the navigation, up to 32 px high.
- **App icon (browser tab):** a straight-stroke "T" on a `primary` square with rounded corners, with the "T" in `primary-foreground`. It follows the browser theme, to be visible on a dark tab bar: #0B5563 and white in light, #8CC7D1 and #0F1420 in dark (`app/icon.svg`). It is the only dark variant left after dark mode was removed (16 Nov 2026). For the home screen, `app/apple-icon.png` (180 px, light only, without rounded corners, which the system rounds).
