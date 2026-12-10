---
name: slate-design
description: 'Design agency-grade visual work in code on the Slate canvas (http://127.0.0.1:7400): website concepts and sections, editorial layouts, slides, touchpoints, logos and icons as pure SVG. Enforces Brand Brain alignment, strict media separation (real generated + Effect Studio assets instead of fake SVG photography), Geist typography discipline, and visual shot verification.'
---

# Design in code on the Slate canvas (Agency Standard)

Our benchmark is boutique branding & product studios like **Motto®, PRODUX, and Uxerflow** — never generic AI agency templates.
That level comes from **strict media separation**: every tool in Slate does only what it does at 10/10 craft.

| Medium | Right tool in Slate | NEVER do this |
| :--- | :--- | :--- |
| **Photography, stone, wax, light, motion blur** | `Bild generieren` (GPT Image / Nano Banana 3, clean base photo without text) | Never hand-code fake photographic columns, shadows or textures in 400 lines of SVG! |
| **Dither, Edge-ASCII, Offset-Layer, Halftone, Grain** | `Effekt-Studio` (`add_node type:"effect"` + `effect_render`) | Never hope an image model guesses crisp pixel dithering or ASCII alignment |
| **Logos, monograms, icons, pure marks** | Pure standalone `.svg` placed via **`add_image`** (visual self-check on) | Never wrap an icon/logo in an HTML presentation card (`add_html`) with headers/footers |
| **Websites, sections, editorial pages, slides** | Self-contained HTML/CSS via `add_html` embedding real `<img src="/assets/…">` | Never use lorem ipsum, grey placeholder boxes or generic SaaS stock icons |

Tools: Slate MCP (`slate`) or CLI `npm run slate -- …` in the Slate repo (`<slate-repo>` below = its absolute path; MCP results list absolute `files`).
Always pass `board`. Talk to the user in German; write real, sharp German copy in the brand's voice.

## 1. Brand Brain first
- Call `brand` (or read the Brand Brain block in your card context):
  - **Identity & offers** (Positionierung, Zielgruppe, Angebote, Tonalität)
  - **Divisions / Sparten** (umbrella brand + sub-lines with their own accent colour) — respect colour discipline strictly!
  - **Motif family** — vary motifs thoughtfully instead of repeating the same one everywhere.
  - **Strict avoid list** — treat every boundary as non-negotiable.
- Read `notes` and `list` to see existing board assets (re-use existing approved marks, dithered visuals, and logos before generating anything new!).

## 2. Build cleanly
- **Standalone SVGs (logos, icons, monograms, marks):**
  - Pure self-contained `.svg` under `<slate-repo>/assets/<board>/`, placed via **`add_image`** (never `add_html`!).
  - Transparent background, **one clean solid colour** (unless multi-colour requested), tight balanced `viewBox`, crisp `<path>` outlines (never `<text>` relying on webfonts), ZERO framing chrome, cards, titles, captions or preview strips.
- **HTML pages & website sections:**
  - Save under `<slate-repo>/assets/<board>/<project>/` (e.g. `assets/brand/website/footer-a.html`).
  - Head MUST include:
    ```html
    <link rel="stylesheet" href="/fonts/geist.css">
    <link rel="stylesheet" href="/api/brands/<kit>/tokens.css">
    ```
  - Use **Geist Serif** (editorial display & authority), **Geist** (clean body/UI), and **Geist Mono** (restrained technical labels/metadata, uppercase tracking).
  - Embed real photographic or Effect-Studio assets via `<img src="/assets/<board>/<file>">` (or live Effect Studio snippets from `effect_export`).
  - Give `html, body` an explicit background. Place with `add_html` (`size`: desktop 1440×900, mobile 390×844, slide 1920×1080, a4, square) inside a named frame; variants side by side.

## 3. Inspect & polish before reporting
- After every meaningful edit (`html_write` / `reload`), **ALWAYS run `shot` with `real: true`** and inspect the screenshot with `Read`.
- Judge ruthlessly like a Creative Director (or invoke `slate-review`):
  - Does the first 3 seconds feel like a €30k European studio or a generic AI template?
  - Is there real typographic tension (scale contrast, tight negative tracking on Geist Serif display, generous whitespace, crisp 1 px hairlines)?
  - Is every line of copy sharp, human, and C-level — zero generic AI filler (*„Zukunft gestalten“, „auf das nächste Level heben“*)?
- Fix flaws BEFORE showing the result.

## 4. Rules
- Only Geist, Geist Serif, Geist Mono.
- Generate images (`run`) ONLY when explicitly asked by the user.
- Experiments go on throwaway boards (`x-…`), deleted afterwards (`board_manage`). Never touch the user's boards (`boards/*.json`) or assets unasked.
