# KiranaPulse v4.0 — Design System & Operate-Mode Contract

> Grounded in **Khatabook** Indian SME Bahi-Khata familiarity, **Liquid Glass UI v3.1** tactile controls, **Impeccable** Operate-mode craft rules, **Hallmark** Floor gates, **Motion** spring physics, and **Magic UI** numeric telemetry.

## 1. Surface Mode & Visual World
- **Mode:** `Operate` (daily high-throughput counter POS, khata ledger, GST invoicing, local Digital Accountant).
- **Guiding rule:** Ambition shows as **precision, scan speed, and restraint** — never ornamental chrome that slows down a kirana cashier.
- **Visual architecture:**
  - **Navigation Rail (`.nav-rail`):** Deep Khatabook navy (`#0E182B → #0A1322`), plain high-contrast panel, gliding rounded active pill (`layoutId="nav-active-pill"`). Never use a one-sided inset accent bar on a rounded button.
  - **Topbar (`.topbar`):** Frosted porcelain glass (`rgba(255, 255, 255, 0.88)`, `blur(18px)`) holding a single 40px Liquid Glass control row (`GlassTabs`, `GlassButtonGroup`, Owner PIN `GlassButton`).
  - **Canvas & Surfaces:** Calm porcelain canvas (`--bg-canvas: #F6F8FB`) with subtle atmospheric warmth. Crisp plain panels (`.surface`) for dense forms, tables, and carts; Liquid Glass (`GlassCard`, `GlassButton`, `GlassTabs`, `GlassInput`, `GlassSlideToConfirm`) on controls and unboxed KPI strips.
  - **No nested card-in-card:** KPI `GlassCard` tiles sit directly on the canvas inside `.glass-hero-band` (borderless container), never inside a second bordered rainbow box.

## 2. Semantic Palette Tokens (`web/src/styles/tokens.css`)
| Role | Token | Value | Meaning |
|---|---|---|---|
| Primary Action | `--accent` | `#175CD3` | Cobalt blue — print/save/primary CTAs, bill numbers |
| Receivable / Paid | `--green` / `--green-vivid` | `#039855` / `#12B76A` | Cash/UPI collected, Khatabook "You'll Get", WhatsApp share |
| Brand / Udhaar / Danger | `--brand-red` / `--red` | `#D92D20` | KiranaPulse emblem, Udhaar debit, Credit Notes, DPDP erasure |
| Caution / Returns | `--amber` | `#B45309` | Pending reminders, partial returns, quiet-hours warning |
| High Contrast | `[data-contrast="high"]` | `#000000` on `#FFFFFF` | Countertop glare mode (sunlight-readable) |

## 3. Typography & Browser Surfaces
- **UI Sans:** `Plus Jakarta Sans`, `Source Sans 3`, `Noto Sans Devanagari` (bilingual Hinglish/Hindi/English).
- **Data / Currency Mono:** `JetBrains Mono` with `font-variant-numeric: tabular-nums` on every ₹ total, quantity, HSN code, and bill number.
- **Themed Browser Surfaces:** Custom `::selection`, `caret-color`, thin slate scrollbars, instant `:focus-visible` outlines, `overflow-x: clip` on `html, body`.
- **Table Fit:** Embedded split-pane tables use `.table-compact` so all columns render cleanly at `1280px` without horizontal overflow.

## 4. Action Hierarchy
- Never render four equal-saturation primary buttons side by side in an inspector panel.
- Standard order: **1 Primary tinted CTA** (cobalt) → **1 Positive contextual CTA** (emerald WhatsApp/UPI when relevant) → **Neutral clear secondary actions** → **Quiet crimson text/icon danger toggle** (escalating to solid red + `GlassSlideToConfirm` only when opened).

## 5. Motion Thesis (`motion` + Magic UI)
- **Global Guard:** Root wrapped in `<MotionConfig reducedMotion="user">` plus CSS `@media (prefers-reduced-motion: reduce)` fallback.
- **Timing Budget:**
  - Immediate feedback / cart line entry-exit: `OPERATE_EASE` (`160ms`) and `OPERATE_SPRING` (`stiffness: 520, damping: 36, mass: 0.72`).
  - Navigation continuity: shared `layoutId="nav-active-pill"` + subtle `160ms` view fade-lift.
  - Numeric telemetry: Magic UI `NumberTicker` (`en-IN` lakhs/thousands grouping, `tabular-nums`, fast spring) on KPI cards, POS Grand Total, UPI amount, and Cash Change Return.
  - Authored state moments: Magic UI `BorderBeam` **only** when (a) local Gemma 4 E2B is actively inferring (`sending === true`) or (b) an issued GST receipt / invoice modal opens. Never decorative when idle.

## 6. Verbatim Library Boundary
- Files inside `web/src/components/liquid-glass/` are installed verbatim from the Liquid Glass v3.1 shadcn registry and **must never be edited in place** — customize strictly through props and class names.
- Tailwind v4 cascade order is pinned via `@layer properties, theme, base, app-components, utilities;` in `web/index.html` and `web/src/index.css`.
