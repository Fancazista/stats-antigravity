# Design system for Antigravity Stats

The project ID is `stats-antigravity`. It targets the Antigravity App `global` sidebar view and `aux_pane` side panel, with future CLI and IDE parity.

## 1. Visual theme

Antigravity Stats matches the flat visual style of the native Antigravity App pages for Settings, Models and Usage, and the Auxiliary Pane.

- Separate sections with `1px` hairline dividers instead of nested filled boxes.
- Every background, text color, border, focus ring, and chart series binds to host CSS variables injected by Antigravity: `--color-background-*`, `--color-text-*`, `--color-border-*`, `--color-ring-*`, and `--font-sans`.
- Switching the Antigravity theme preset updates Stats without a reload. Supported presets include Default Dark, Default Light, Catppuccin, Nord, Dracula, Tokyo Night, Vesper, Gruvbox Material, Everforest, and custom `/theme` plugins.

## 2. Color palette and roles

Runtime colors resolve from host-injected Antigravity tokens first. Outside the host, neutral fallback values match the Antigravity Default Dark and Default Light palettes.

### Backgrounds

Each entry lists the host token followed by its dark and light fallback values.

- `--color-background-primary` uses `#121316` in dark mode and `#ffffff` in light mode for the page background, resting table background, and slide-over drawer background. Do not wrap the page in a tinted container.
- `--color-background-secondary` uses `#181a1f` in dark mode and `#f7f7f8` in light mode for KPI cells, card containers, the filter bar strip, the table header row, and the drawer header.
- `--color-background-tertiary` uses `#22252c` in dark mode and `#ededf0` in light mode for button hover fills, active list rows, segmented control wells, and neutral pill backgrounds.
- `--color-background-info`, `--color-background-success`, `--color-background-warning`, and `--color-background-danger` are low-opacity translucent fills reserved for status banners, resolution badges, and inline warnings.

### Text and foreground

- `--color-text-primary` uses `#e8eaed` in dark mode and `#18191d` in light mode for headings, KPI figures, primary table labels, active tabs, and active controls.
- `--color-text-secondary` uses `#a2a8b4` in dark mode and `#555b66` in light mode for body descriptions, inactive tabs, filter labels, table headers, and metadata.
- `--color-text-tertiary` uses `#707784` in dark mode and `#7d838e` in light mode for timestamps, previews, axis tick labels, and placeholder text.
- `--color-text-info`, `--color-text-success`, `--color-text-warning`, and `--color-text-danger` mark status dots, the active tab underline, error counts, pricing freshness state, and unpriced warnings.

### Borders and hairlines

- `--color-border-secondary` uses `rgba(255, 255, 255, 0.08)` in dark mode and `rgba(0, 0, 0, 0.08)` in light mode as the default `1px` divider for cards, table rows, filter strips, and header separators.
- `--color-border-primary` uses `rgba(255, 255, 255, 0.14)` in dark mode and `rgba(0, 0, 0, 0.14)` in light mode for outlined buttons, select dropdowns, the search input, focus boundaries, and the drawer edge.

### Chart palette

Every chart series derives from active Antigravity theme tokens instead of hardcoded hex colors:

- `--chart-input` maps to `var(--color-text-info)` for input tokens.
- `--chart-cache` maps to `color-mix(in srgb, var(--color-text-success) 78%, transparent)` for cache read tokens.
- `--chart-output` maps to `color-mix(in srgb, var(--color-text-primary) 55%, transparent)` for output tokens.
- `--chart-cost` maps to `var(--color-text-info)` for the API cost series.
- Source series variables `--chart-app`, `--chart-cli`, `--chart-ide`, and `--chart-unknown` use `--color-text-info`, `--color-text-success`, `--color-text-primary`, and `--color-text-tertiary` in that order.

## 3. Typography

- Primary font inherits `var(--font-sans)` from Antigravity App, with fallback `system-ui, -apple-system, 'Segoe UI', sans-serif`.
- Monospace font uses `ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace` for model IDs, conversation IDs, and pricing rates.
- Set `font-variant-numeric: tabular-nums` on KPIs, table numbers, rates, and chart labels so digits align vertically.
- Type scale and weights:
  - Page title is `16px`, weight `600`, and tracking `-0.015em`.
  - Section and card titles are `13px` and weight `500`.
  - KPI values are `22px`, weight `600`, tracking `-0.02em`, and line-height `1.2`.
  - Body and table text is `12.5px` to `13px`, weight `400`, and line-height `1.45`.
  - Micro-labels and badges are `11px` and weight `500`. Use sentence case and avoid bold uppercase labels.

## 4. Components

- Buttons use a `6px` border radius. Default buttons have a `transparent` or `--color-background-secondary` fill and a `1px` hairline border. Hover changes the fill to `--color-background-tertiary` with no lift or drop shadow. Primary actions use a translucent accent fill with matching text color.
- Segmented controls use a `6px` border radius inside `--color-background-secondary` with a `1px` hairline border. The active option uses `--color-background-primary` with a hairline ring and no shadow.
- Tabs use horizontal underline navigation over a full-width `1px` hairline border. The active tab uses primary text and a `2px` underline tinted with `--color-text-info`.
- Cards and KPI cells use an `8px` border radius, a flat fill on `--color-background-secondary` or `--color-background-primary` for tables, a `1px` border using `--color-border-secondary`, and no resting drop shadow.
- Inputs and selects are `28px` tall with a `6px` border radius and a `1px` `--color-border-primary` border. Their focus-visible outline uses `--color-ring-primary`, with fallback `--color-text-info`.
- Badges are pill-shaped indicators at `10.5px` and weight `500`. They use a translucent semantic background fill and matching text color instead of opaque saturated fills.
- The slide-over drawer is a full-height right-aligned sheet on `--color-background-primary` with a left hairline border, a `rgba(0, 0, 0, 0.36)` translucent backdrop, and an elevation shadow only while open.

## 5. Layout

- The centered container has a `1200px` maximum width in the `global` full-page view and uses fluid full-width padding in the `aux_pane` side panel at `820px` or narrower.
- Spacing uses `12px` grid gaps, `14px` section stacking, `14px 16px` card padding, and `8px 12px` table cell padding.
- Separate sections with whitespace or a single horizontal rule instead of wrapping a bordered card inside another bordered card.
- Responsive breakpoints:
  - Above `820px`, show a 4-column KPI strip, a 2-column model and tool breakdown, and a 5-column pricing status strip.
  - At `820px` or narrower, show a 2-column KPI strip, single-column stacked breakdowns, and compact padding for `aux_pane`.
  - At `480px` or narrower, show full-width filter controls and a single-column metadata grid.
- Transitions run for `120ms ease` on color and background changes, `160ms ease-out` for drawer entrance, and an opacity pulse during background sync. Respect `prefers-reduced-motion: reduce`.
