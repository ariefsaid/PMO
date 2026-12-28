---
name: PMO Portal
description: A calm, information-rich workspace for contract and project operations.
colors:
  canvas: "hsl(220 14% 96%)"
  surface: "hsl(0 0% 100%)"
  ink: "hsl(240 10% 3.9%)"
  muted-ink: "hsl(240 4% 42%)"
  border: "hsl(240 5.9% 90%)"
  action: "hsl(230.8966 67.4419% 57.8431%)"
  link: "hsl(221 83% 45%)"
  success: "hsl(155.1923 65% 31.3725%)"
  warning: "hsl(25.0286 87.0647% 39.4118%)"
  danger: "hsl(3.8028 57.2581% 48.6275%)"
typography:
  page-title:
    fontFamily: "Hanken Grotesk, system-ui, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 600
    lineHeight: 1.34
  section-title:
    fontFamily: "Hanken Grotesk, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 600
    lineHeight: 1.5
  body:
    fontFamily: "Hanken Grotesk, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.43
  figure:
    fontFamily: "Hanken Grotesk, system-ui, sans-serif"
    fontSize: "1.875rem"
    fontWeight: 600
    lineHeight: 1.2
rounded:
  control-sm: "8px"
  control: "10px"
  panel: "14px"
spacing:
  group: "16px"
  content-inset: "16px"
  panel-gap: "24px"
  section: "32px"
components:
  primary-button:
    backgroundColor: "{colors.action}"
    textColor: "#ffffff"
    rounded: "{rounded.control}"
    height: "32px"
  panel:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.panel}"
    padding: "24px"
---

# Design System: PMO Portal

## Overview

PMO is a working surface for project and contract records. Its visual system makes exceptions,
figures, records and next actions easy to scan, while keeping everyday information readable and
available. The established typeface, semantic tokens and light neutral grey canvas come from the
application stylesheet; preserve them when composing shared patterns.

The owner-approved direction keeps the warm-grey canvas, useful information and all current
capabilities. Its current value is the application's `--surface-canvas`; any change to that hue needs
the product owner's decision.
ReUI examples are references for hierarchy and component composition. They do not replace the
application's identity or authorize removing existing information or actions.

**Key characteristics:**

- Quiet neutral surfaces with clear figure, heading and body levels.
- Colour marks a meaningful action, status or data series.
- Shared library parts carry consistent controls and interaction states.

## Colors

The semantic values below are extracted from `pmo-portal/index.css`. The light warm-grey canvas is
`--surface-canvas`; the page surface is white. The dark theme has its own mappings in that same
stylesheet. Use semantic roles in components so both themes remain legible.

### Primary
- **Action indigo** (`--primary`): the main filled action; keep it purposeful.
- **Link indigo** (`--primary-text`): readable inline links and the data series that uses this role.

### Neutral
- **Light canvas** (`--surface-canvas`): the page behind white content surfaces.
- **Surface** (`--card`): cards, panels and form surfaces.
- **Ink** (`--foreground`): primary text and figures.
- **Muted ink** (`--muted-foreground`): secondary text, still AA legible.
- **Border** (`--border`): quiet separation between related surfaces.

### Status
- **Success** (`--success`): completed or positive state.
- **Warning** (`--warning`): waiting or due soon.
- **Danger** (`--destructive`): overdue, rejected or otherwise exceptional.
- **Neutral** (`--status-neutral-surface`): ordinary states.

Status and chart role mappings for light and dark themes live in `pmo-portal/index.css`; do not
restate or locally approximate their values.

## Typography

**Display and body font:** Hanken Grotesk, with system UI and sans-serif fallbacks.

### Hierarchy
- **Page title** (600, 24px, 1.34): the page's identity.
- **Key figure** (600, 30px, 1.2): the largest item in its figure group.
- **Section title** (600, 16px, 1.5): names a content region.
- **Body and table values** (400, 14px, 1.43): readable content and data.
- **Labels and metadata:** use the semantic type roles in `pmo-portal/index.css`; the screen rules
  reserve 12px for chart ticks, count badges, shortcut hints, timestamps and version text.

Use tabular numerals for comparable numbers and right-align numeric table columns. The hierarchy
and permitted small text are specified in `docs/ux/screen-rules.md`.

## Layout

The app uses a page gutter and a measured spacing rhythm. Current shared tokens include a 24px page
gutter and panel gap, 16px group and content insets, and 32px section spacing. Let the screen's job
and real data determine its grid. Sparse content should occupy only the space it needs; busy lists
should keep their useful columns, actions, filters and return path.

At phone width, preserve the task and its primary action first. Adapt tables, filters and decision
bars using the patterns in the screen rules and UI catalog. Do not shrink readable text to imitate
a desktop density.

## Elevation & Depth

Surfaces are primarily distinguished by the light canvas, white panel and quiet border. Shadows are
reserved for floating overlays and use the theme tokens. A resting panel does not need a heavy shadow.

## Shapes

The established scale uses 8px and 10px control radii, 14px panels and a separate overlay radius.
Keep nested surfaces on that scale. Use the tokenized 32px control height for compact desktop
controls and the screen rules' larger touch targets on phones.

## Components

Use `docs/ui-catalog.md` as the inventory of supported parts, blocks and templates. Use the semantic
theme tokens for every component.

### Actions and controls
- Buttons use the shared variants, focus treatment and disabled/loading states.
- Use a short fixed-choice select, a searchable picker for a growing record set, and the shared
  date and amount fields for their governed values.
- Keep row actions beside the record and evidence they affect. Use a menu for secondary actions;
  preserve every current action and its access rules.

### Cards and tables
- Panels use the shared surface, border, radius and spacing tokens.
- Tables align names and related facts, right-align comparable numbers and retain sorting, search,
  filters, paging, selection and row actions that the screen currently supports.
- A chart encodes a real comparison or trend with labels and units; it does not use colour alone to
  communicate status.

### Navigation
- Keep the existing shell and navigation identity. A neutral selected state identifies the current
  route; icons remain distinct and accessible.
- Make each menu group heading a full-row button (32px, weight 600, foreground colour) with the arrow
  on the right: down when open, right when closed. Items stay weight 400. Show a "More below" button
  over the foot of the list while it continues, and leave a partly visible item as the cue.

### Shared layouts and feedback
- Keep the page and sidebar on separate panels. Use an underline for section tabs and a
  segmented control for alternate views of the same content.
- Keep coloured icons on summary tiles. Join a list’s figure strip to the table and show
  the label above the value and its context. Keep the value readable at phone width.
- Use a light fill and a thin border for status badges. Include a label for the state.
- Show a skeleton while loading activity. Once the request completes, show entries, an
  empty message or a retry action. Preserve the page and the user’s position on failure.
- Anchor menus to their triggers. Keep movement interruptible, respect reduced motion
  and leave frequently repeated keyboard actions immediate.

## Do's and Don'ts

### Do:
- **Do** use semantic tokens from `pmo-portal/index.css` and the hierarchy in the screen rules.
- **Do** build screens from the shared parts and templates listed in `docs/ui-catalog.md`.
- **Do** compare relevant ReUI patterns while keeping PMO's established canvas and behaviour.
- **Do** treat loading, error, empty, restricted and real-zero states as distinct states.

### Don't:
- **Don't** add a screen-local copy of an existing shared visual or interaction pattern.
- **Don't** infer missing data from zero, hide a current action or make a comparison ambiguous.
- **Don't** load a shared visual treatment on every route when only a route or interaction needs its
  code; follow `docs/ux/screen-workflow.md` and the performance contracts in #3526 and #3534.
