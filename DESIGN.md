# ArthoVista Design System

This document describes the design system implemented in the code. Source of
truth: `app/globals.css` (tokens) and `components/ui/*` (primitives). Every value
below matches the current implementation.

## 1. Design Philosophy

ArthoVista is a B2B sales operations workspace used for a full shift. The design
is dense but calm: a fixed navy navigation rail, a quiet slate canvas, and white
work surfaces with hairline borders. Hierarchy comes from type weight, spacing
and one blue accent, not from gradients, shadows or decoration.

Principles:

- **Operations first.** Numbers, names and status are visible without extra
  clicks. Density is deliberate.
- **One accent.** Professional blue (`#2563EB`) marks focus, links, active
  navigation and primary data series. Everything else is navy, slate, white or
  a semantic status tint.
- **Hairlines over shadows.** Panels use a 1 px border and a whisper shadow
  (`0 1px 2px rgb(16 24 40 / 0.04)`). Elevation is reserved for overlays.
- **Stable chrome.** The sidebar and top bar never move. Only content scrolls.
- **Desktop first.** Layouts are built for 1280 px and above, then collapse
  cleanly to tablet and a 390 px phone.

## 2. Color Tokens

Tokens are CSS variables in `:root` and exposed to Tailwind through
`@theme inline` (for example `bg-surface`, `text-muted-foreground`,
`bg-sidebar`). Components never use raw hex values except chart series.

### Brand and surfaces

| Token | Value | Role |
| --- | --- | --- |
| `--primary` | `#12355B` | Deep navy. Primary buttons, brand surfaces. |
| `--primary-foreground` | `#FFFFFF` | Text on primary. |
| `--accent` | `#2563EB` | Professional blue. Focus ring, links, active data series. |
| `--accent-foreground` | `#FFFFFF` | Text on accent. |
| `--background` | `#F5F7FA` | App canvas, very light slate. |
| `--surface` | `#FFFFFF` | Cards, tables, top bar, dialogs. |
| `--secondary` | `#EEF2F7` | Hover fills, secondary buttons. |
| `--secondary-foreground` | `#1C2D47` | Text on secondary. |

### Text and lines

| Token | Value | Role |
| --- | --- | --- |
| `--foreground` | `#16233A` | Dark slate body and heading text. |
| `--muted` | `#EEF2F6` | Muted fills such as skeleton blocks. |
| `--muted-foreground` | `#5D6B80` | Secondary text, labels, table headers. |
| `--border` | `#E3E8EF` | Hairline borders and dividers. |
| `--input` | `#D9E0E9` | Input and outline-button borders. |
| `--ring` | `#2563EB` | Keyboard focus ring. |

### Semantic status

| Token | Value | Role |
| --- | --- | --- |
| `--success` | `#15803D` | Connected calls, available agents, positive trend. |
| `--warning` | `#B45309` | Follow-ups, busy, paused, high priority. |
| `--destructive` | `#B42318` | Failed calls, destructive actions. |
| `--info` | `#1D4ED8` | Informational states such as voicemail or medium priority. |

Status badges use a 10% tint of the token as background, a 20% tint as border
and the full token as text and dot.

### Sidebar (dark navigation)

| Token | Value | Role |
| --- | --- | --- |
| `--sidebar` | `#0B1C33` | Navy rail. |
| `--sidebar-foreground` | `#E6ECF5` | Sidebar text on hover. |
| `--sidebar-muted` | `#8B9BB4` | Idle navigation labels and icons. |
| `--sidebar-accent` | `#162C49` | Active and hover navigation fill. |
| `--sidebar-border` | `#1D3352` | Sidebar dividers and border. |

Active navigation text is white (`#FFFFFF`) with a 2 px `#7FA9FF` rail on the
left edge.

## 3. Typography

**Typeface:** IBM Plex Sans (Google Fonts via `next/font/google`), weights 400,
500, 600, 700. A technical, institutional face that suits scheme and finance
work, and holds up in dense tables. Numeric figures use tabular numerals
(`font-variant-numeric: tabular-nums`) through the `.text-numeric` utility.

| Role | Size / line-height | Weight | Tracking |
| --- | --- | --- | --- |
| Page title (`h1`) | 26 / 32 px | 600 | -0.02em |
| Panel title (`h2`) | 14 / 20 px | 600 | normal |
| KPI value | 28 / 36 px | 600 | -0.02em, tabular |
| Body | 14 / 24 px | 400 | normal |
| Table cell | 13 / 20 px | 400 (names 500) | normal |
| Small / helper | 12 / 16 px | 400 | normal |
| Micro label | 11 / 16 px | 500-600 | 0.04em (table headers) |
| Nav item | 13 / 20 px | 500 | normal |
| Nav group label | 10.5 / 16 px | 600 | 0.06em, uppercase |

Rules: sentence case everywhere except table headers and nav group labels.
No display font. Line length for descriptions stops at `max-w-2xl` (about 80
characters).

## 4. Spacing

Base unit is 4 px (Tailwind spacing scale).

| Use | Value |
| --- | --- |
| Page padding | 16 px mobile, 24 px tablet, 32 px desktop |
| Section gap | 20 px (`space-y-5`, grid `gap-5`) |
| Panel padding | 20 px horizontal, 12-16 px vertical |
| Table cell | 16 px horizontal, 12 px vertical |
| Top bar height | 64 px |
| Sidebar width | 264 px expanded, 76 px collapsed |
| Content max width | 1440 px, centered |

## 5. Radius

| Token | Value | Use |
| --- | --- | --- |
| `--radius-sm` | 6 px | Small badges, secondary buttons |
| `--radius-md` | 8 px | Inputs, menu items, icon buttons |
| `--radius-lg` (default) | 10 px | Buttons, cards, panels, dialogs |
| `--radius-xl` | 14 px | Dialog content |

Badges use 6 px, not full pills, for a precise enterprise look. Avatars are
circular.

## 6. Elevation

| Token | Value | Use |
| --- | --- | --- |
| `--shadow-panel` | `0 1px 2px 0 rgb(16 24 40 / 0.04)` | Cards, buttons, inputs |
| `--shadow-overlay` | `0 16px 40px -12px rgb(16 24 40 / 0.18), 0 2px 6px -2px rgb(16 24 40 / 0.08)` | Dialogs, dropdowns, mobile navigation |

No elevation on the page canvas or table rows.

## 7. Icons

Lucide React. Sizes: 14 px in inline helpers, 16 px in badges and KPI icons,
18 px in sidebar navigation and top-bar actions, 20 px in empty states. Stroke
width 1.8-2.1. Icons are decorative unless they sit alone in a control, in
which case the control has an `aria-label`.

## 8. Components

### Buttons (`components/ui/button.tsx`)

- Height 36 px (default), 32 px (`sm`), 28 px (`xs`), 40 px (`lg`), 36 px icon.
- Radius 8 px; padding 14 px horizontal; 8 px gap; 14 px font, 500.
- Variants: `default` navy fill, `accent` blue fill, `outline` white with input
  border, `secondary` slate fill, `ghost` transparent, `destructive` red fill.
- Hover darkens fill by 10%. Focus shows a 2 px blue ring at 40% with 1 px
  offset. Disabled is 50% opacity with no pointer events.

### Inputs (`components/ui/input.tsx`)

- Height 36 px, radius 8 px, white fill, `--input` border, 14 px text.
- Hover keeps the border; focus turns the border accent and adds a 2 px blue
  ring at 25%. Invalid state uses the destructive token.

### Cards and panels (`components/shared/panel.tsx`)

- White surface, 1 px `--border`, 10 px radius, `shadow-panel`.
- Header is 57 px minimum: 14 px semibold title, optional 12 px description,
  optional right-side action (legend, badge, count).
- Body is unpadded for tables and padded for charts and lists.

### Tables (`components/ui/table.tsx`, `components/shared/data-table.tsx`)

- Full-width, horizontally scrollable on narrow screens.
- Header row 36 px: 11 px uppercase, 600, 0.04em, muted text.
- Cell padding 12 px vertical, 16 px horizontal; 13 px text.
- Rows separated by 1 px borders; hover is a 50% muted fill. Numeric values and
  timestamps align right and use tabular numerals. No zebra stripes.
- The reusable wrapper takes typed column definitions, a row key and an
  accessible caption. Empty data renders a centered message.

### KPI cards (`components/dashboard/kpi-card.tsx`)

- One bordered strip split by 1 px gaps, not four floating cards.
- Label 13 px medium muted; icon in a 32 px tinted square (blue 8% or amber 10%).
- Value 28 px semibold tabular. Trend row 12 px: arrow plus change in
  success/destructive, or an amber dot for overdue counts.
- Grid: 1 column mobile, 2 columns from 640 px, 4 columns from 1280 px.

### Status badges (`components/shared/status-badge.tsx`)

- 6 px radius, 12 px text, 500, 2 px/8 px padding.
- Tones: `success`, `warning`, `danger`, `info`, `neutral`, `accent`.
- A 6 px dot precedes the label by default. Badges are never the only signal:
  the label carries the meaning.

### Dialogs and sheets

- Dialog: max width 448 px, 14 px radius, 24 px padding, overlay
  `rgb(11 28 51 / 0.45)` with a 2 px blur. Title 16 px semibold, description
  14 px/24 muted. Footer buttons right-aligned.
- Sheet: 288 px wide, left or right, dark navy surface, no radius, slide
  animation. Used for mobile navigation.
- Both close on Escape, trap focus and restore focus to the trigger (Radix).

### Sidebar and navigation

- Navy rail, 64 px brand header, grouped links, 36 px rows, 8 px gap.
- Active: `--sidebar-accent` fill, white text, 2 px accent rail.
- Hover: 70% accent fill and lighter text.
- Collapsed: 76 px, icons centered, Radix tooltips on the right. The footer
  toggle expands and collapses the rail.
- Group labels are hidden when collapsed; groups separate with a hairline.
- Below 1024 px the rail is replaced by the mobile sheet, opened from the top
  bar and closed on navigation or Escape.

### Top bar

- 64 px, sticky, white at 95% opacity with a 6 px backdrop blur, 1 px border.
- Left: mobile menu, breadcrumb (desktop) or page title (mobile).
- Right: search field (hidden below 768 px), availability dropdown, notification
  dropdown, profile avatar menu.
- Availability shows a colored dot and label; the menu offers Available, Paused,
  On break and Offline.

### Empty states

- Centered icon in a 36 px bordered white square, 14 px semibold title, 13 px
  description capped at 384 px, optional action and stage chip.
- Module placeholders add a very light radial blue wash at the top center.

### Loading skeletons

- `components/ui/skeleton.tsx`: muted fill, 6 px radius, pulse.
- The dashboard route has a layout-matched skeleton for the header, KPI strip,
  chart, follow-ups, table and agent list.

## 9. Data Visualization

Recharts composed chart on the dashboard:

- 14 daily points; total calls as pale navy bars (`#C3D2E5`, 12 px, 2 px top
  radius), connected as a 2 px professional blue line (`#2563EB`), unsuccessful
  as a 2 px warm brown line (`#C2833A`).
- Grid is horizontal only, `#E9EEF4` dashed 3/4. Axes have no lines, 11 px muted
  ticks. The chart fills its panel and has a custom white tooltip with dots and
  tabular values.
- A text legend sits in the panel header, with color dots.
- The plot is wrapped in `role="img"` with a descriptive label.

## 10. Motion

- Navigation width and background changes: 150-200 ms ease.
- Overlays: fade and 95% zoom, 150-200 ms.
- Respects `prefers-reduced-motion`: animations and transitions collapse to
  near zero.
- No hover lift, no entrance animations on content, no decorative loops.

## 11. Responsive Breakpoints

Default Tailwind breakpoints:

| Breakpoint | Width | Behavior |
| --- | --- | --- |
| base | < 640 px | One-column KPIs, stacked panels, scrollable tables, sheet navigation |
| `sm` | 640 px | Two-column KPIs, inline availability label, status badges in agent rows |
| `md` | 768 px | Breadcrumb and search field appear |
| `lg` | 1024 px | Desktop sidebar replaces the sheet |
| `xl` | 1280 px | Chart and follow-ups share a 3-column grid; profile name shows |

## 12. Interaction States

| State | Treatment |
| --- | --- |
| Hover | Subtle `--secondary` or 70% sidebar fill; no size or position change |
| Focus | 2 px blue ring, 2 px offset; sidebar uses white at 40% |
| Active/pressed | Fill darkens; nav keeps the accent rail |
| Disabled | 50% opacity, no pointer events, no focus ring |
| Selected | Availability check mark; navigation active fill and rail |

## 13. Accessibility

- Targets WCAG 2.1 AA contrast: `#16233A` on `#F5F7FA` (about 14:1),
  `#5D6B80` on white (about 5.3:1), white on `#12355B` (about 10:1), status
  text on the 10% tint meets 4.5:1 for these shades.
- One `main` landmark, labelled sidebar and navigation, breadcrumb list,
  skip-to-content link.
- Active navigation uses `aria-current="page"`.
- Table has a `caption` (visually hidden) and real header cells.
- Chart has a text label and legend; color is never the only carrier of status.
- Menus, dialogs, tooltips and sheets come from Radix and handle keyboard,
  focus trap and Escape.
- Search and icon buttons have explicit labels.
- Motion respects the reduced-motion preference.

## 14. Light and Dark Mode

Stage 1 supports light mode only. The sidebar is a dark navy surface by design,
not a dark theme. Tokens are isolated in `:root`, so a dark theme can be added
later with one token block and no component changes. This is intentional: a
half-finished dark mode is worse than a finished light one.
