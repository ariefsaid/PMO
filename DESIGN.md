---
name: PMO Portal
description: >
  A cool-neutral operator workspace with clear canvas and work-surface roles,
  indigo actions, differentiated status colors, and a first-class dark theme.
  The reference design system is the visual target; WCAG AA, accessibility,
  Hanken Grotesk, and PMO's existing icon family take precedence.
colors:
  background: "hsl(210 40% 96.0784%)"
  surface-canvas: "hsl(210 40% 96.0784%)"
  foreground: "hsl(218.1818 12.3596% 17.451%)"
  card: "hsl(0 0% 100%)"
  surface-panel: "hsl(0 0% 100%)"
  panel-border: "hsl(217.5 12.9032% 87.8431%)"
  surface-table-head: "hsl(210 40% 96.0784%)"
  card-foreground: "hsl(218.1818 12.3596% 17.451%)"
  popover: "hsl(0 0% 100%)"
  popover-foreground: "hsl(218.1818 12.3596% 17.451%)"
  secondary: "hsl(220 11.1111% 94.7059%)"
  secondary-foreground: "hsl(216 10% 40%)"
  muted: "hsl(210 14.2857% 97.2549%)"
  muted-foreground: "hsl(216 10% 40%)"
  accent: "hsl(210 14.2857% 97.2549%)"
  accent-foreground: "hsl(218.1818 12.3596% 17.451%)"
  count-foreground: "hsl(216 10% 40%)"
  primary: "hsl(230.8966 67.4419% 57.8431%)"
  primary-foreground: "hsl(0 0% 100%)"
  primary-text: "hsl(230.8966 67.4419% 57.8431%)"
  nav-active-text: "hsl(230.8065 49.2063% 49.4118%)"
  ring: "hsl(230.8929 68.2927% 67.8431%)"
  border: "hsl(217.5 12.9032% 87.8431%)"
  input: "hsl(217.5 13.1148% 55%)"
  success: "hsl(155.1923 65% 31.3725%)"
  success-text: "hsl(154.4828 64.4444% 26.4706%)"
  success-foreground: "hsl(0 0% 100%)"
  warning: "hsl(25.0286 87.0647% 39.4118%)"
  warning-foreground: "hsl(25.2 87.2093% 33.7255%)"
  warning-icon: "hsl(25.0286 87.0647% 39.4118%)"
  destructive: "hsl(3.8028 57.2581% 48.6275%)"
  destructive-solid: "hsl(3.8028 57.2581% 48.6275%)"
  destructive-text: "hsl(3.9024 57.7465% 41.7647%)"
  destructive-foreground: "hsl(0 0% 100%)"
  status-open-text: "hsl(230.8065 49.2063% 49.4118%)"
  status-won-text: "hsl(154.4828 64.4444% 26.4706%)"
  status-lost-text: "hsl(3.9024 57.7465% 41.7647%)"
  status-violet-text: "hsl(250.7692 32.5% 47.0588%)"
  violet: "hsl(250.5495 39.738% 55.098%)"
  scrim-alpha: "0.8"
  status-neutral-surface: "hsl(220 11.1111% 94.7059%)"
  status-success-surface: "hsl(154.2857 36.8421% 96.2745%)"
  status-warning-surface: "hsl(46.875 88.8889% 92.9412%)"
  waiting-surface: "{colors.status-warning-surface}"
  status-danger-surface: "hsl(4 71.4286% 95.8824%)"
  status-violet-surface: "hsl(250.9091 64.7059% 96.6667%)"
  chart-1: "hsl(217.2067 81.7352% 57.0588%)"
  chart-2: "hsl(173.617 80.5714% 34.3137%)"
  chart-3: "hsl(250.0935 59.7765% 64.902%)"
  chart-4: "hsl(25.1887 86.8852% 47.8431%)"
  chart-5: "hsl(217.5 13.1148% 52.1569%)"
  chart-6: "hsl(4 73.991% 56.2745%)"
  chart-7: "hsl(83.913 80.2326% 33.7255%)"
  chart-8: "hsl(292.2581 68.8889% 55.8824%)"
typography:
  fontFamily: "\"Hanken Grotesk\", system-ui, -apple-system, Segoe UI, sans-serif"
  page-title: { size: "24px", weight: 600, lineHeight: 1.34 }
  heading: { size: "16px", weight: 600, lineHeight: 1.5 }
  group: { size: "16px", weight: 600, lineHeight: 1.5 }
  control: { size: "14px", weight: 400, lineHeight: 1.43, floor: "job text" }
  supporting: { size: "14px", weight: 400, lineHeight: 1.43, color: "muted-foreground", use: "captions, meta, table header labels" }
  metric: { size: "30px", weight: 600, lineHeight: 1.2, numeric: "tabular", use: "key figures" }
  record-id: { size: "14px", weight: 400, color: "muted-foreground", numeric: "tabular", use: "record numbers, codes, references" }
  code-font: "mono stack — rendered assistant answers only (.prose-pmo code/pre); no UI surface"
rounded:
  sm: "8px"
  control: "10px"
  lg: "10px"
  panel: "14px"
  overlay: "14px"
  full: "999px"
spacing:
  base: "4px"
  page-gutter: "24px desktop / 16px phone"
  section-inset: "24px where a group needs an inset"
  content-inset: "16px"
  panel-inset: "16px"
  panel-gap: "16px"
  group: "16px"
  section: "24px"
motion:
  ds-ease: "120ms cubic-bezier(0.16, 1, 0.3, 1)"
  ease-out: "cubic-bezier(0.16, 1, 0.3, 1)"
  press: "100ms (button active:scale-[0.97])"
  hover: "120ms (Tailwind default transition, --ease-out)"
  dialog: "150ms in / 120ms out"
  sheet: "220ms in / 176ms out"
  drawer: "200ms in / 160ms out"
  toast: "library-owned (Sonner); reduced-motion off"
  menu-in: "120ms (grows from its trigger)"
  menu-out: "96ms (instant when the keyboard opened it)"
  tooltip: "125ms; 400ms hover delay, neighbours instant"
  icon-swap: "180ms crossfade, scale 0.25 + blur 4px"
  save-pulse: "450ms"
elevation:
  xs: "0 2px 4px 0 + 0 0 2px 0"
  sm: "0 10px 15px -3px + 0 4px 6px -2px"
  lg: "0 25px 30px -10px + 0 15px 15px -10px"
  overlay: "none by default"
components:
  button-primary: { bg: "{colors.primary}", text: "{colors.primary-foreground}", radius: "{rounded.control}", height: "32px" }
  button-outline: { bg: "{colors.background}", text: "{colors.foreground}", border: "{colors.input}", radius: "{rounded.control}", height: "32px" }
  button-ghost: { bg: "transparent", text: "{colors.foreground}", radius: "{rounded.control}", height: "32px" }
  button-destructive: { bg: "{colors.destructive-solid}", text: "{colors.destructive-foreground}", radius: "{rounded.control}", height: "32px" }
  card: { bg: "{colors.surface-panel}", text: "{colors.card-foreground}", border: "{colors.panel-border}", radius: "{rounded.panel}", padding: "{spacing.panel-inset}" }
  input: { bg: "{colors.background}", text: "{colors.foreground}", border: "{colors.input}", radius: "{rounded.control}", height: "32px" }
  badge-status: { bg: "{colors.status-neutral-surface}", text: "{colors.count-foreground}", radius: "{rounded.full}", height: "20px" }
  table-head: { bg: "{colors.surface-table-head}", height: "40px", inset: "12px" }
  table-row: { min-height: "40px" }
  drawer: { width: "448px", body-inset: "16px" }
---
# Design System: PMO Portal

This file defines shared color, type, shape, elevation, and component tokens. The reference design system is the visual target. WCAG AA contrast, accessible interaction, the self-hosted Hanken Grotesk font, and PMO's existing icon family take precedence whenever they conflict. Composition remains governed by owner-approved rendered screens.

## 1. Overview

The visual language separates a cool slate workspace from elevated work surfaces. Indigo identifies actions and navigation; distinct status pairs communicate state; chart channels stay categorical. Hanken Grotesk remains the single UI face, figures use tabular numerals, and the PMO icon set remains unchanged. Both light and dark themes are first-class.

## 2. Colors — light | dark token tables

Colors use bare HSL triplets so Tailwind slash-alpha utilities continue to work. Light is the default; `.dark` redeclares every theme-dependent role. Values are canonical in `pmo-portal/index.css`.

### Surfaces and text
| Token | Light | Dark | Role |
|---|---|---|---|
| `--background` | `210 40% 96.0784%` | `205.7143 13.7255% 10%` | workspace canvas |
| `--surface-canvas` | `var(--background)` | `var(--background)` | main content canvas |
| `--foreground` | `218.1818 12.3596% 17.451%` | `211.2 20.6612% 76.2745%` | default text |
| `--card` / `--popover` | `0 0% 100%` | `210 12.1212% 12.9412%` | work surfaces |
| `--surface-panel` | `var(--card)` | `var(--card)` | framed panel surface |
| `--panel-border` | `var(--border)` | `var(--border)` | quiet panel hairline, paired with the canvas/panel surface step |
| `--surface-table-head` | `var(--background)` | `var(--background)` | table header follows the canvas |
| `--card-foreground` / `--popover-foreground` | `218.1818 12.3596% 17.451%` | `211.2 20.6612% 76.2745%` | text on work surfaces |
| `--secondary` | `220 11.1111% 94.7059%` | `210 13.7255% 20%` | quiet surface |
| `--secondary-foreground` | `216 10% 40%` | `211.0345 17.7914% 68.0392%` | alias of muted text |
| `--muted` | `210 14.2857% 97.2549%` | `206.6667 11.6883% 15.098%` | subdued surface |
| `--muted-foreground` | `216 10% 40%` | `211.0345 17.7914% 68.0392%` | only secondary text grey; AA on white and card surfaces |
| `--mark-neutral` | `216 12% 22%` | `211.0345 17.7914% 68.0392%` | neutral non-text marks (status dots, bars, switch); text never uses it |
| `--accent` | `210 14.2857% 97.2549%` | `207.2727 12.0879% 17.8431%` | hover wash |
| `--accent-foreground` | `218.1818 12.3596% 17.451%` | `211.2 20.6612% 76.2745%` | text on accent |
| `--count-foreground` | `216 10% 40%` | `211.0345 17.7914% 68.0392%` | alias of muted text |

### Action, focus, and navigation
| Token | Light | Dark | Role |
|---|---|---|---|
| `--primary` / `--primary-text` | `230.8966 67.4419% 57.8431%` | `231.25 68.5714% 72.549%` | indigo action and links |
| `--primary-foreground` | `0 0% 100%` | `210 12.1212% 12.9412%` | text on primary action |
| `--primary-hover` | `230.8065 49.2063% 49.4118%` | `231.5493 68.932% 79.8039%` | hovered primary action |
| `--primary-pressed` | `230.5714 49.2958% 27.8431%` | `230.9091 67.3469% 90.3922%` | pressed primary action |
| `--ring` | `230.8929 68.2927% 67.8431%` | `231.5493 68.932% 79.8039%` | focus indicator |
| `--nav-surface` | `214.2857 41.1765% 93.3333%` | `210 12.1212% 12.9412%` | navigation surface |
| `--nav-selected-surface` | `230.9091 67.3469% 90.3922%` | `230.5714 49.2958% 27.8431%` | selected navigation item |
| `--nav-active-text` | `230.8065 49.2063% 49.4118%` | `231.5493 68.932% 79.8039%` | active navigation text, AA on selection |

### Status and feedback
| Token | Light | Dark | Role |
|---|---|---|---|
| `--success` | `155.1923 65% 31.3725%` | `154.8649 39.7849% 63.5294%` | success indicator/fill |
| `--success-foreground` | `0 0% 100%` | `210 12.1212% 12.9412%` | text on success fill |
| `--success-text` / `--status-won-text` | `154.4828 64.4444% 26.4706%` | `154.8 39.6825% 75.2941%` | success text |
| `--warning` | `25.0286 87.0647% 39.4118%` | `46.2069 89.6907% 61.9608%` | warning marker/fill; light amber darkened for 3:1 |
| `--warning-foreground` | `25.2 87.2093% 33.7255%` | `46.2069 89.6907% 61.9608%` | warning text on status surface |
| `--warning-icon` | `25.0286 87.0647% 39.4118%` | `46.2069 89.6907% 61.9608%` | warning icon/marker |
| `--destructive` / `--destructive-solid` | `3.8028 57.2581% 48.6275%` | `4 74.0741% 68.2353%` | error and destructive fill |
| `--destructive-foreground` | `0 0% 100%` | `210 12.1212% 12.9412%` | text on destructive fill |
| `--destructive-text` / `--status-lost-text` | `3.9024 57.7465% 41.7647%` | `3.4483 74.359% 77.0588%` | error/status text |
| `--status-open-text` | `230.8065 49.2063% 49.4118%` | `231.5493 68.932% 79.8039%` | open status text |
| `--status-violet-text` | `250.7692 32.5% 47.0588%` | `249.8361 60.396% 80.1961%` | violet status text |
| `--status-neutral-surface` | `220 11.1111% 94.7059%` | `210 13.7255% 20%` | neutral status fill |
| `--status-success-surface` | `154.2857 36.8421% 96.2745%` | `155.7143 65.625% 12.549%` | success status fill |
| `--status-warning-surface` | `46.875 88.8889% 92.9412%` | `45.7895 54.2857% 13.7255%` | warning status fill |
| `--waiting-surface` | `46.875 88.8889% 92.9412%` | `45.7895 54.2857% 13.7255%` | soft amber surface for work waiting on the person |
| `--status-danger-surface` | `4 71.4286% 95.8824%` | `4.2105 57.5758% 19.4118%` | danger status fill |
| `--status-violet-surface` | `250.9091 64.7059% 96.6667%` | `250 32.7273% 21.5686%` | violet status fill |
| `--violet` | `250.5495 39.738% 55.098%` | `250.2439 59.4203% 72.9412%` | non-interactive category accent |
| `--scrim` | `217.5 18.6047% 16.8627%` | `210 20.4724% 49.8039%` | overlay color, paired with alpha |
| `--scrim-alpha` | `0.8` | `0.5` | light/dark overlay opacity |
| `--tooltip-muted` | `217.5 12.9032% 87.8431%` | `217.5 12.9032% 87.8431%` | supporting text on tooltip |

### Borders and interaction states
| Token | Light | Dark | Role |
|---|---|---|---|
| `--border` | `217.5 12.9032% 87.8431%` | `210 13.7255% 20%` | quiet divider only |
| `--border-subtle` | `220 11.1111% 94.7059%` | `206.6667 11.6883% 15.098%` | secondary divider |
| `--input` | `0 0% 54.9%` | `0 0% 42.35%` | standalone control boundary |
| `--input-subtle` | `222.8571 10.7692% 12.7451% / 16.0784%` | `209 50.8475% 76.8627% / 16.0784%` | stroke only when another cue defines the control |
| `--surface-hover` | `210 14.2857% 97.2549%` | `207.2727 12.0879% 17.8431%` | neutral hover |
| `--surface-pressed` | `220 11.1111% 94.7059%` | `210 13.7255% 20%` | neutral pressed |
| `--surface-selected` | `210 14.2857% 97.2549%` | `207.2727 12.0879% 17.8431%` | neutral selected |
| `--surface-disabled` | `222.8571 10.7692% 12.7451% / 3.9216%` | `210 63.4146% 83.9216% / 3.9216%` | disabled surface |
| `--text-disabled` | `222.8571 10.7692% 12.7451% / 32.1569%` | `210.5263 80.2817% 86.0784% / 27.8431%` | disabled text |
| `--surface-shadow` | `222.8571 10.7692% 12.7451% / 16.0784%` | `205.7143 13.7255% 10%` | shadow ink |

### Chart channels
| Token | Light | Dark |
|---|---|---|
| `--chart-1` | `217.2067 81.7352% 57.0588%` | `217.0286 91.623% 62.549%` |
| `--chart-2` | `173.617 80.5714% 34.3137%` | `173.625 76.1905% 41.1765%` |
| `--chart-3` | `250.0935 59.7765% 64.902%` | `250 60% 68.6275%` |
| `--chart-4` | `25.1887 86.8852% 47.8431%` | `25.125 80% 60.7843%` |
| `--chart-5` | `217.5 13.1148% 52.1569%` | `218.5714 13.0841% 58.0392%` |
| `--chart-6` | `4 73.991% 56.2745%` | `3.8849 73.545% 62.9412%` |
| `--chart-7` | `83.913 80.2326% 33.7255%` | `83.7805 80.3922% 40%` |
| `--chart-8` | `292.2581 68.8889% 55.8824%` | `291.9018 84.456% 62.1569%` |
| `--chart-status-fill-tint` | `100%` | `100%` | solid chart status marks, adapted to meet 3:1 non-text contrast |
| `--chart-neutral-mid` | `217.5 13.1148% 44%` | `218.5714 13.0841% 56%` | second neutral data-mark step (stacked bars); opaque so its label ink is measurable — `--background` ink at 4.79:1 light / 5.08:1 dark |

## 3. Typography

Hanken Grotesk; root 16px; preference zoom 1 / 1.125 / 1.25. Figures use tabular numerals.

| Role | Size / line height | Weight |
|---|---|---|
| Page title | 24px / 32.16px | 600 |
| Card, section, group title | 16px / 24px | 600 |
| Job text, controls, secondary, table labels, record id | 14px / 20.02px | 400 |
| Key figure | 30px / 36px | 600 |
| Restricted micro text | 12px / 16.08px | 400 |

Job-text floor: 14px. Micro: chart ticks, count badges, shortcuts, timestamps and version only. Record ids: muted, tabular, normal family. Mono: assistant code only.

## 4. Geometry, motion, and elevation

| Token | Value |
|---|---|
| `--radius` / `--radius-lg` | 10px |
| `--panel-radius` | 14px |
| `--control-radius` / `--radius-md` | 10px |
| `--control-radius-sm` / `--radius-sm` | 8px |
| `--overlay-radius` / `--radius-overlay` | 14px |
| Full radius | 999px |
| `--control-height` / `--control-height-sm` | 32px / 28px |
| `--button-inset` / `--button-gap` | 10px / 6px |
| `--table-head-height` / `--table-row-min-height` | 40px / 40px minimum |
| `--table-cell-inset` | 12px |
| `--space-page-gutter` | 24px desktop / 16px phone |
| `--space-section-inset` | 24px |
| `--space-content-inset` | 16px |
| `--panel-inset` / `--space-panel-gap` | 16px / 16px |
| `--space-section` / `--space-group` | 24px / 16px |
| `--rail-w` / `--header-h` | 256px / 56px; rail rows 32px with 16px icons (44px on touch screens) |
| `--drawer-width` / `--drawer-body-inset` | 448px / 16px |
| Coarse-pointer hit target | 44px minimum |

Motion: existing `--motion-*` durations; `--ease-out: cubic-bezier(0.16, 1, 0.3, 1)`. Reduced motion disables movement. Resting panels and overlays: flat. Elevation roles: `--shadow-xs`, `--shadow-sm`, `--shadow-lg`; `--shadow-overlay: none`.

## 5. Components

| Component | Geometry / token roles |
|---|---|
| Button | 32px minimum; small/icon 28px; control radius; 10px horizontal inset; default 4px vertical, small 2px; 6px icon gap |
| Input, select, combobox | 32px minimum; compact 28px; 12px horizontal inset; control radius |
| Card | 14px radius; 16px inset and gap; 1px `panel-border`; `surface-panel`; no rest shadow |
| Table | 40px header and minimum row; 12px cell inset; 1px `border`; `surface-table-head`; wrapping grows rows |
| Tabs | Table-header height; 44px coarse-pointer target; control text |
| Status pill | 20px; full radius; 14px label; semantic status text/surface pairs |
| Overlay | 14px radius; 16px body inset; `popover`, `border`; existing focus ring |
| Focus | 2px `ring` outline; 2px offset; compact control radius |
| Navigation | 256px expanded rail; 32px standard item; existing muted/active colour roles; 44px coarse-pointer target |

## 6. Do's and Don'ts

### Do:
- **Do** hold `--primary` to the ONE primary action + ring + active-nav; keep it under ~10% of any screen.
- **Do** render status with a marker and label using the matching status surface and AA text tokens.
- **Do** define structure with the single 1px `border` + surface-tone contrast; use a card where it
  groups one job's content, never a card inside a card.
- **Do** apply `tabular-nums` to every figure (currency, %, counts, deltas, ages).
- **Do** use 38px default and 30px compact controls, with 6px and 4px control radii; retain 44px coarse-pointer targets.
- **Do** render every record number, code or reference as the shared `record-id` role — normal family, 14px, regular, muted-foreground, tabular figures (a Copy button carries exactness, not a second typeface). The mono family stays only in rendered assistant answers (`.prose-pmo` code/pre).
- **Do** expose the global `:focus-visible` ring on every focusable element; keep `role`/`aria-*` on tabs,
  checkboxes, nav, dialogs.
- **Do** reserve violet/status hues for non-interactive meaning — never as action colors.
- **Do** route every status/severity/category pill through `src/lib/status/statusVariants.ts`.
- **Do** open every primary entity as a routable `/x/:id` page (The Record-Open Rule, §7).
- **Do** give every item of a responsive `grid`/`flex` layout an explicit `min-w-0` the moment ANY
  descendant is intrinsically wide and un-wrappable (a `LifecycleStepper`-style scroll row, a record id,
  `whitespace-nowrap`): the CSS default `min-width: auto` floors the shared track/item at that
  descendant's content-based minimum, overflowing a narrow viewport, even when a nested
  `overflow-hidden` sits several levels further down (AC-RAM-003, #688 — `PipelineLens`'s two-card
  grid panned to 618px at 390px before this).

### Don't:
- **Don't** ship the "AI SaaS marketing" aesthetic (dark+purple-gradients, neon, glassmorphism, hero
  type, floating-card soup).
- **Don't** put a drop shadow on a static card — give it a border (Flat-By-Default).
- **Don't** use `rgba(0,0,0,…)` at high opacity for shadows; desaturated near-black at low alpha only.
- **Don't** invent colors outside the defined semantic roles or add another font family.
- **Don't** color body text with a fully saturated status hue, or fill a status pill solid.
- **Don't** make default/compact controls taller or shorter than 38px/30px or invent radii outside the 4/6/8/999 scale.
- **Don't** assign the action-blue (`open` variant) to any status/severity/category pill.
- **Don't** build a record as a URL-less drawer, leave a list row inert, or build a second
  stepper/KPI-tile/project-card/list-toolbar grammar — reuse the §7 molecule.
- **Don't** invent a per-feature create verb. Use **"New &lt;Entity&gt;"**; keep a domain verb only where
  the domain uses it, and make button + modal title + submit all say the same phrase.

---

## How to use these tokens (implementers)

The source ships these as **shadcn-HSL bare triplets on `:root`** (light) + `.dark` (dark), consumed via
`hsl(var(--token))` and `hsl(var(--token) / <alpha>)`. Tailwind v4 `@theme inline` maps utilities to them.

1. **Bare `H S% L%` triplets only** — no `hsl()` wrapper on the `:root`/`.dark` declarations. This is
   load-bearing: slash-alpha tints (`bg-primary/10`, `border-border/70`, `bg-success/12`) only work on
   bare triplets.
2. **`@theme inline` maps each `--color-*` to a resolved color** — `@theme inline { --color-background:
   hsl(var(--background)); --color-primary: hsl(var(--primary)); … }` — and `--radius-lg: var(--radius);
   --radius-md: calc(var(--radius) - 2px); --radius-sm: calc(var(--radius) - 4px)`. **Do NOT append the v3
   `/ <alpha-value>` placeholder** — v4 does not substitute it and emits invalid CSS the browser discards.
   v4 generates `/<alpha>` modifiers automatically via `color-mix()` from the bare color.
3. **Redeclare in `.dark`** every color/semantic token (index.css does). `@theme inline` resolves `var()`
   at use-time, so redeclaring the base vars cascades through every utility — no per-utility dark variant.
4. **Alpha tints** come from slash-alpha syntax. Prefer named semantic surface tokens for statuses and
   interaction states; use alpha for authored overlays and accents, and check contrast against the
   final composited surface.
5. **Numbers:** apply `.tabular`/`.tnum` to every metric.
6. **Focus:** keep the global `*:focus-visible { outline: 2px solid hsl(var(--ring)); outline-offset: 2px;
   border-radius: var(--control-radius-sm) }` rather than per-component focus styles.
7. **Charts (recharts):** theme via `chartTheme` (`src/components/ui/chartTheme.ts`) — axis/grid in
   `muted-foreground`/`border`, single-series bars in the primary channel, status series in
   success/warning/destructive, and multi-series charts in ordered `chart-1`…`chart-8` channels with a
   matching legend. Time-series use a time/value axis (`type='number'` +
   `scale='time'`, `dataKey` = epoch-ms), never a categorical index; date math via date-fns (UTC-stable).

## Accessibility posture

Text uses at least 4.5:1 contrast (3:1 for large text); interactive control boundaries and meaningful chart marks use at least 3:1. Panel borders are quiet grouping cues paired with the canvas/panel surface step; they never define an interactive boundary. Disabled text and controls are exempt, but disabled styling never carries essential information. Check the actual foreground, rendered surface, and alpha together.

`--input` is the strong standalone control boundary. `--border` and `--input-subtle` are quiet separators only and must not be the sole cue for an interactive control. Status text uses its matching status surface. `--warning-icon` is the legible marker role; `--warning-foreground` pairs with `--status-warning-surface`. The `--primary-text` role is for canvas/card text, while active navigation uses `--nav-active-text` against `--nav-selected-surface`.

Primary and destructive fills pair with their theme-specific foreground tokens. The eight chart channels are checked against both card and canvas surfaces in both themes. Chart status fills use solid marks so the data graphics retain at least 3:1 contrast. Detailed text, boundary, status, and chart pair measurements are kept in the private token verification report.
A data mark that carries its own label (a stacked bar segment) uses an **opaque** token fill, never an alpha tint: a translucent segment composites to the surface behind it, so the label's contrast cannot be measured or proved. The neutral ramp's second step is `--chart-neutral-mid` for that reason, and its ink is the theme's `--background` token.

**Focus:** single source of truth — global `:focus-visible` = `2px solid hsl(var(--ring))` at 2px offset.
**Semantics:** `aria-current="page"` on active nav, `role="tablist"/"tab"/"aria-selected"` on segmented filters, `role="checkbox"/"aria-checked"/tabindex` on custom checkboxes, `aria-label` on icon-only buttons and landmarks. **Keyboard:** tab order follows DOM; overlays add focus management + `Esc`-to-close.
**Coherence-Wave invariants:** every new record page carries a focus-managed heading + breadcrumb + Back;
`RecordActionZone` keeps the primary action in the keyboard path and above the fold; status pills stay
dot+label (never color-only).

**Scrollable regions (2026-09-28):** a horizontally scrolling region with no focusable children gets
`role="group"`, a label, and `tabIndex={0}` — otherwise a keyboard user has no way to reach its overflow
(axe `scrollable-region-focusable`). Skip this when the region already contains its own focusable
children (e.g. `Funnel` stages rendered with `onSelect`); adding it there would only insert a redundant
tab stop ahead of the first real control.

**Milestone card, narrow-card readability — CLOSED (AC-RAM-004, #688, round 3, 2026-09-29).** A
grid of secondary metric cards (e.g. `MilestoneStrip`'s `milestone-card-grid`) must size its
columns off the grid's OWN rendered width, not a viewport breakpoint — a card embedded in a
narrower record-layout column (e.g. `ProjectDetail`'s two-column `lg:grid-cols-[minmax(0,1fr)_340px]`)
can be far narrower than the viewport implies, and a fixed column count (`xl:grid-cols-4`) will
squeeze the title until it has no readable width left. Prefer CSS `auto-fit`/`minmax` (a
content-driven floor per card) over a viewport-keyed column count; keep the title on one column
and its secondary metric (the effective %) in a reserved column beside it, sized so the floor
covers both plus the card's own padding and any corner affordance (the `⋯` menu) — narrow cards
should drop a column before a title runs out of room, never squeeze the title to fit one.

**Status dots** are graphical (≥3:1) and always paired with a text label (WCAG-exempt); light
success-dot 3.92 / warn-dot 3.17 / neutral-dot 4.22 on canvas; dark dots already clear 3:1 at the vivid
hues (success 8.75 / warn 11.01 / neutral 3.12).

**Standalone-control boundaries — CLOSED (2026-07-28 Discover-pass → fixed same day).** A control
whose ONLY visual indication is its `border-input` outline (no fill, no icon, no adjacent text
until it's checked) must clear WCAG 1.4.11's 3:1 non-text floor against the surface it actually
renders on. Dark `--input` (`240 4% 30%`) measured **2.13:1** on dark `--background` — an empty
outline that was, in practice, invisible. Fixed by raising dark `--input` to `240 4% 42%` (see the
"Lines / fields" table above) — a token-level fix, so **any other bordered-only control in dark
theme likely inherited the same gap**; don't assume a border-only control is visible in dark just
because it renders in light. (WCAG 1.4.11 exempts `disabled` controls — a dimmed/`opacity-45`
control is a different, exempt case, not covered by this note.) Deterministic gates:
`checkboxBorderContrast.test.ts` (token math, `AC-A11Y-CHECKBOX-001`) +
`AC-VISUAL-CHECKBOX-001-dark-contrast.spec.ts` (rendered computed-style, e2e).

**Focus:** single source of truth — global `:focus-visible` = `2px solid hsl(var(--ring))` at 2px offset.
**Semantics:** `aria-current="page"` on active nav, `role="tablist"/"tab"/"aria-selected"` on segmented
filters, `role="checkbox"/"aria-checked"/tabindex` on custom checkboxes, `aria-label` on icon-only
buttons and landmarks. **Keyboard:** tab order follows DOM; overlays add focus management + `Esc`-to-close.
**Coherence-Wave invariants:** every new record page carries a focus-managed heading + breadcrumb + Back;
`RecordActionZone` keeps the primary action in the keyboard path and above the fold; status pills stay
dot+label (never color-only).

**Scrollable regions (2026-09-28):** a horizontally scrolling region with no focusable children gets
`role="group"`, a label, and `tabIndex={0}` — otherwise a keyboard user has no way to reach its overflow
(axe `scrollable-region-focusable`). Skip this when the region already contains its own focusable
children (e.g. `Funnel` stages rendered with `onSelect`); adding it there would only insert a redundant
tab stop ahead of the first real control.
**When the scroll viewport already carries `role="list"` (2026-09-29, `LifecycleStepper` bar variant,
AC-RAM-004):** don't put `role="group"` on that same element — a `listitem` child requires a `list`
ancestor, so swapping the role breaks `aria-required-parent`. Add a wrapping `role="group"`/`tabIndex={0}`
div one level OUT, and drop `aria-label` from it (leave the label on the inner `role="list"`) — an
`aria-label` on both would give `getByLabel(label)` two matches for one component.

**Bottom-aligned row indicators (2026-09-28, `Funnel` bars):** a fixed top margin and a bare
`margin-top: auto` each solve only half of "pin an indicator to the bottom of every card in a
stretched row, with a guaranteed minimum gap above it": a fixed margin loses cross-row alignment the
moment one sibling's content wraps taller, and `margin-top: auto` alone collapses to a 0px gap
whenever every sibling's natural height is already equal (the common case, since a flex column with
no imposed extra height gives an auto margin nothing to consume). Use both together — a fixed
padding-floor (e.g. `pt-2`) on a transparent wrapper for the minimum gap, plus `mt-auto` on that same
wrapper for the cross-row alignment — and never put the padding on the indicator's own visible/filled
element, or the fill color paints through the gap.

**Focus ring inside a scrolling ancestor (2026-09-28, `Funnel` stages):** the global outward
`:focus-visible` ring (2px width, 2px offset) assumes its element's nearest scrolling ancestor has
`overflow: visible`. Setting only `overflow-x: auto` on an ancestor still computes `overflow-y` to
`auto` too (the CSS overflow spec forces the paired axis once either axis leaves `visible`), so that
ancestor clips the ring's top/bottom edge along with everything else it clips. A focusable element
whose nearest scrolling ancestor is itself the clip boundary (not a further-out page scroller) must
draw its ring INWARD instead — `focus-visible:outline-offset-[-2px]` with the same width/color
token — so the ring never crosses into the ancestor's own clip region on any side.

---

## Icons — the `<Icon name=…>` monoline facade (ADR-0068, locked look)

The app renders every icon through ONE facade: `<Icon name=…>` (`src/components/ui/icons.tsx`) backed by
the `ICON_PATHS` registry (`src/components/ui/iconPaths.tsx`). The facade is the locked monoline look:
`viewBox="0 0 24 24"`, `fill="none"`, `stroke="currentColor"`, `strokeWidth={2}`, round caps/joins,
`width/height="1em"` (sized by font-size), and `aria-hidden` unless an `aria-label`/`title` is passed.

**One licensed geometry family.** UI glyph geometry comes from a pinned Lucide
release, copied into the typed icon registry with source provenance and the
distributed license/attributions. `<Icon name=…>` is the public facade; legacy
named icon exports delegate to it. Do not mix independent 1.5px/2px families.
Keep 24×24 / stroke 2 / round caps and joins / currentColor. Keep existing
rendered sizes: about 17px rail, 15px controls; icons remain decorative unless
explicitly named. Vendor marks and charts are not UI-glyph substitutions.

**Entity semantics stay stable.** Projects uses FolderKanban; Procurement uses
ShoppingCart; Pipeline uses SquareKanban; Companies Building2; Contacts
ContactRound; Approvals ListChecks; My Tasks ListTodo; Expenses Receipt;
Incoming Payments Banknote; Management pack FileSpreadsheet. Use Menu for
the phone drawer trigger, never the Board/Columns glyph. Rail, Navigate and
record-search metadata agree for the same entity. Preserve old icon aliases
until callers are deliberately mapped; do not repurpose financial chart keys
globally to fix a navigation metaphor.

---

## A2 · AssistantPanel design additions (ADR-0040)

### Layout tokens
| Token | Value | Why |
|---|---|---|
| `--agent-panel-w` | `400px` | Fixed desktop drawer width (a layout constant alongside `--rail-w: 224px` / `--header-h: 56px`). |
| `--agent-panel-breakpoint` | `1024px` | The panel's modal-sheet threshold — distinct from the 920px rail-collapse and 768px table-reflow. |

### `AssistantPanel` (persistent companion drawer)
A right-side companion drawer mounted as a sibling of `<main>` (NOT a grid column). `card` bg + left
`border` + overlay shadow on desktop; full-screen modal sheet below `--agent-panel-breakpoint`.

**Dual focus contract (D-A2-1):**
- **Desktop (≥ breakpoint):** `role="complementary" aria-label="Agent assistant"`. NON-modal: no focus-
  trap, no background `inert`, no scrim. Tab exits freely to `<main>`. Focus into composer on open;
  restores to trigger on close.
- **Mobile (< breakpoint):** `role="dialog" aria-modal="true"`. Full modal: focus-trap, background
  `inert`, scrim (`bg-foreground/40`), body-scroll-lock. Mirrors the AppShell mobile rail drawer.

**Do:** open with ⌘J (toggle), the Rail "Assistant" button (non-destination, `aria-pressed` MUST track
the real `open` state from `AgentRuntimeContext`), or Close ×. Esc always closes. Stop cancels.
**Don't:** trap focus or scrim the background on desktop — a companion drawer is non-modal. Keep-mounted +
`inert` when closed (transcript survives route changes).

### `ChatBubble` (user message)
Right-aligned, `secondary` bg, `foreground` text, `lg` radius (one corner squared), max-width ~85%, body
type, SR-only "You said: " prefix. **Must be `secondary` (quiet grey) — NEVER `primary` blue** (a sent
message is not an action; One-Blue Rule). Blue is reserved for the Send button only.

### `ToolCallCard` (agent evidence)
Recessed card deriving the label from `payload`: `payload.entity` → "Looked up &lt;entity&gt; · N rows"
(count `tabular`); else "Checking your data…". `card` bg + 1px `border`, `lg` radius, 12px
`muted-foreground` label. Leading status glyph is `aria-hidden`; never renders raw JSON; never blue.

### `ApprovalChip` (write-action approve/deny widget) — A3 graduation
- **Token rule (Blocker-6):** the "Approved ✓" paragraph MUST use `text-[hsl(var(--success-text))]`.
  Never a hard-coded green literal; the semantic token preserves the paired light/dark status color.
  Enforced by a Vitest test.
- **Control-height rule (Blocker-9):** Approve/Deny buttons use the 38px default control height.
- **Shape:** `overlay` radius border, `secondary` bg. Approve = `primary`/`primary-foreground`; Deny
  = `input` outline `foreground`. Resolved states remove buttons; "Approved ✓" in `success-text`,
  "Denied" in `muted-foreground`.
- **A11y (NFR-AW-A11Y-001/003):** container `aria-live="assertive"`; when `phase==='needs-approval'`,
  AssistantPanel renders a distinct `role="status" aria-live="polite"` "A write action awaits your
  decision" region; the composer textarea carries `aria-disabled` via `needsApproval`.
- **Per-chip state keyed by `pendingId` (Blocker-8):** `ChipStateMap = Record<string, ApprovalChipState>`
  keyed by `pendingId` — NOT a single global atom (a global corrupts earlier chips on sequential
  proposals). See `docs/decisions.md` OD-A3-CHIP.

### Budget editor scroll containment (2026-10-05, #804)

The existing DataTable positioned-scroller rule also applies to budget editor tables: `overflow-x-auto` wrappers must be `relative`, so absolutely positioned accessible labels remain clipped at375px. AC-CAT-007 retains this regression.

### Finance filters and narrow record cards (2026-10-05)

Status filters that exceed a narrow page use a width-capped horizontal scroll region with a label, keyboard focus, and the shared focus-ring token. Budget table scroll regions are keyboard reachable and remain positioned for label containment. On a wrapping version-card header, keep a visible gap between status and total and reserve the total's width. In narrow invoice cards, the tax-basis note takes its own full-width line alongside the amount group. Text on dark primary surfaces uses the existing `primary-text` AA token.

### Project classification filters (2026-10-05, #770)

Project classification filters stay available to Engineers as well as managers. At phone width,
Engineers use a separate Classification disclosure; customer and project-manager controls remain in
the manager Filters disclosure. Clearing a classification restores the role's default project scope.
Filter-clearing text uses the existing `primary-text` AA token in both themes. The shared project
form keeps all five classification fields in its scrollable body with the save footer visible.
Read-only setup lists pair each term with its definition; explanatory helper text sits outside the
definition list so assistive technology receives valid list semantics.

### Tax detail disclosure (S-39, 2026-10-18)

Keep a record’s saved inclusive/exclusive tax basis beside its amount. Selected record surfaces disclose the saved rate and base through a labelled keyboard/touch control; unknown facts stay unknown. Escape closes the disclosure and restores focus to its trigger. The shared control keeps its ordinary inline default and explicit basis-only aggregate mode. Disclosure does not activate a surrounding card or approve an invoice, and genuine billing prerequisites keep their existing remedy. Use the shared 44px coarse-pointer target with the 38px visual control.

### Reference search identities (2026-10-18, S-40)

Command-palette results retain canonical reference tokens on one line while allowing the surrounding label to wrap. Keep cached navigation available during reference loading or retry; each result opens its canonical detail screen. A bounded result list asks the user to refine a broad query. The reference search component and persisted Finance journey retain these checks.

### Daily purchasing rows (S-19, 2026-10-18)

Daily request lists show the shared current-state name and a descriptive next step; the full lifecycle stays on the request detail screen. Preserve the approval gate and quote-selected stage. Import/export tools live behind the labelled More disclosure while search, status and request creation remain immediate. Executive purchasing charts describe the PMO request register and distinguish it from ERP-native purchasing.

### Recoverable expense capture (S-29, 2026-10-19)

Place the first receipt and expense line before secondary claim details. Leave the expense type unknown until chosen; any started line requires its date, type, description and positive amount. A filename or description may suggest the title until the claimant edits it. Suggest only that claimant’s newest explicit category for the selected project and show its source. After a partial receipt failure, keep the saved draft and original inputs, explain what remains, and offer retry or the saved draft. Long forms scroll above their visible save footer in both themes and languages.
