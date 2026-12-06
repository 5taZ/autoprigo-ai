# Design System: AutoPrigon AI Minsk (Spec Dossier)

## 1. Visual Theme & Atmosphere
Swiss-German Automotive Homologation Dossier: a warm architectural titanium-chalk sheet (`#EDEBE6`) ruled by razor-thin 1px charcoal ink lines (`rgba(23, 24, 27, 0.16)`), anchored by one monolithic matte obsidian-graphite calculation ledger (`#17181B`) and a single seamless studio-lit European SUV specimen. Zero generic SaaS cards, zero emojis, zero neon glows.

## 2. Color Palette & Roles
- **Titanium Chalk** (`#EDEBE6`) — Primary architectural page ground
- **Titanium Subtle** (`#E4E1DA`) — Subtle hover ground on inactive segmented controls
- **Obsidian Graphite** (`#17181B`) — Primary ink, active segmented fills, monolithic calculation receipt, mobile sticky bar
- **Graphite Muted** (`#57595E`) — Secondary metadata and helper text on light ground (contrast ≥ 5.5:1)
- **Chalk Ink** (`#F5F4F0`) — Primary text and hero figures inside obsidian ledger
- **Slate Muted** (`#A4A6AE`) — Secondary captions inside obsidian ledger (contrast ≥ 7:1)
- **Hairline Rule** (`rgba(23, 24, 27, 0.16)`) — Structural 1px grid seams
- **Strong Rule** (`rgba(23, 24, 27, 0.78)`) — Borders on segmented controls, numeric inputs, and outline actions
- **Brand Signal Accent** (`var(--accent)`, default `#0F766E` Deep Emerald) — Reserved strictly for Decree №140 savings/toggle, primary CTA button, keyboard focus rings, and text selection. Swaps dynamically per Minsk client via `config/brands.json`.

## 3. Typography Rules
- **Display & UI Sans:** `Golos Text` (400, 500, 600, 700) — Purpose-built Russian/European geometric grotesque. Display headings use `-0.03em` tracking, `1.07` line-height, and `text-wrap: balance`.
- **Measurements & Money:** `JetBrains Mono` (400, 500, 600, 700) with `font-variant-numeric: tabular-nums` — Used exclusively for financial totals, customs duties, engine cc, phone numbers, and timestamps.
- **Banned:** `Inter`, emojis as icons, generic serifs, eyebrow/kicker labels above headings.

## 4. Component & Browser Surface Craft
- **Segmented Controls:** Joined architectural rows framed by 1px ink borders; active cell fills solid `#17181B` with `#F5F4F0` text.
- **Sliders:** Minimal 2px ink track with solid rectangular `14×26px` graphite thumb.
- **Browser Surfaces:** Custom `::selection` in `var(--accent)`, `caret-color: var(--accent)`, custom thin scrollbars, crisp `2px` `:focus-visible` outline, and `text-underline-offset: 4px`.
- **Mobile / Telegram Mini App (`≤ 960px`):** Single-column architectural collapse paired with a fixed obsidian bottom bar showing live USD/BYN turnkey total and primary CTA inside the first viewport.

## 5. Motion Grammar (Emil Kowalski)
- **Curves:** `--ease-out: cubic-bezier(0.23, 1, 0.32, 1)` for UI feedback and entrances; `--ease-in-out: cubic-bezier(0.77, 0, 0.175, 1)` for state transitions.
- **Tactile Feedback:** `transform: scale(0.97–0.985)` on `:active` (`120–140ms`). Explicit transition properties only (never `transition: all`).
- **Numeric Crossfade:** Subtle `filter: blur(1.5px); opacity: 0.72` (130ms) on `#totalUsd` during recalculation.
- **Modals:** Enter from `scale(0.96) translateY(6px); opacity: 0` (`220ms`); exit faster (`150ms`).
- **Touch Safety & Accessibility:** All hover states gated inside `@media (hover: hover) and (pointer: fine)`; full `@media (prefers-reduced-motion: reduce)` support.
