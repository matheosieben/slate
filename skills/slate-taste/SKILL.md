---
name: slate-taste
description: 'Study the UI design system of a real website or app reference (ibeIick extract-taste style: measured CSS tokens, type scale, spacing, hairlines, radii, buttons, cards, footer and motion rebuilt as live interactive HTML/CSS pieces on the Slate canvas). Use ONLY when studying a real website URL or UI screenshot to extract reusable UI components — for adapting visual mood/poster/campaign references to the user's brand, use slate-adapt instead.'
---

# Slate Taste · UI- & Design-System-Studie (extract-taste)

Use this skill specifically for what Julien Thibeaut's (`@ibelick`) `extract-taste` excels at:
**reverse-engineering a great website or UI reference** (e.g. PRODUX, Dabir, Opacity, Linear, Apple) into **real, measured, live interactive HTML/CSS study pieces** on the Slate canvas — never vague text boxes.

For adapting visual references, posters, motifs or effects onto the user's brand, use **`slate-adapt`** instead!

Tools: Slate MCP (`slate`: `taste`, `brand`, `add_html`, `shot`) and the measurement script `<slate-repo>/bin/taste-measure.mjs` (wraps `vendor/extract-taste/measure.mjs` with Playwright Chromium).

## Workflow (UI Study · `format: "canvas"`)

1. **Measure the real reference:**
   - **URL:** `node <slate-repo>/bin/taste-measure.mjs site <url> /tmp/taste-measure` → inspect screenshots & CSS digest (exact font sizes, line heights, tracking, borders, radii, hover timings, spacing ratios).
   - **UI Screenshot:** `node <slate-repo>/bin/taste-measure.mjs image <file> /tmp/taste-measure` → palette shares + pixel grid (`grid.png`) + `pick` for exact hex values.
2. **Create a v1 study canvas (`format: "canvas"`):**
   ```
   taste new <slug> --format canvas --source <url|image-id|file> --title "<prägnanter UI-Titel>"
   ```
3. **Write `assets/<board>/taste/<slug>/index.html`** following `vendor/extract-taste/SKILL.md`:
   - Exact `:root` CSS values (`--taste-ground`, `--taste-surface`, `--taste-ink`, `--taste-line`, `--taste-accent`, `--taste-radius`, `--taste-ease` …).
   - Crisp header rules (3–6 one-line rules with exact numbers & layout shares, e.g. `1px hairline`, `-0.03em tracking`, `45% text column`).
   - 6–12 **real live `<template>` pieces** using `/fonts/geist.css` (Geist / Geist Serif / Geist Mono) — and if the user wants it directly applied to the user's brand, combine the measured layout/rhythm/states with `/api/brands/brand/tokens.css` (brand colours & copy!).
   - Always include: `Palette`, `Fonts`, `Type scale`, `Signature` (rebuilt cleanly — never hand-coded fake photography SVGs; embed real generated/dithered `/assets/…` images if photography is part of the signature!), key interactive UI elements (`Button`, `Footer`, `Card`, `Nav`, `Motion`), and one `Application` piece for **the user's brand**.
4. **Verify & place:**
   - `taste check <slug>` — checks all pieces & renders them; inspect screenshots with `Read` and fix visual drift.
   - `taste place <slug>` — places every live interactive piece cleanly in a frame `Taste · <Titel>` on the Slate canvas.
5. **Report briefly in German** (under 8 lines): what UI mechanics were measured (ratios, tracking, hairlines, motion) and how to apply them to the brand (`taste kit <slug>` only after user OK).

## Rules
- **Fonts:** Geist, Geist Serif, Geist Mono (`/fonts/geist.css`).
- **Never** keep the reference's real copy, brand name, logos, or photos outside the `Source` piece.
- **Never** fake photographic imagery as complex hand-drawn SVG inside UI pieces; pair clean HTML/CSS with real assets from Slate's Generate + Effect Studio pipeline.
- Write into the Brand Kit (`taste kit`) only after user OK.
