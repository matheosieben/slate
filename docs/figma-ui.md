# Slate 2.0 – Figma-style UI (spec)

Goal: Slate should look and work like Figma's editor (reference screenshots: Figma dark UI with
bottom toolbar, right "Design" panel, top-left file pill, top-right zoom menu, pixel grid at high
zoom, blue "W × H" badge under the selection). Keep everything that exists: boards/sync, assets,
html shape, image pipeline nodes, agent bridge + CLI, capture mode (`?capture=1` hides ALL UI).
Do not hide or alter the tldraw license badge.

Decisions (by the user):
- **Dark by default** (Figma dark), light mode switchable in the main menu.
- **Background**: dot grid at normal zoom (exists: `src/dotGrid.ts`), crossfading into a
  **pixel grid** (1 page-px lines) from ~400 % zoom; both move/scale with the camera.
- **Figma shapes with hex values** (rectangle, ellipse, frame) in addition to tldraw's sketch tools;
  sketch tools default to clean lines (dash `solid`, no hand-drawn wobble).
- Extras: **layers panel left**, **export in the panel**, **Figma keyboard shortcuts**,
  **zoom menu top right**.

## Visual system (CSS variables, dark / light)
| token | dark | light |
|---|---|---|
| canvas | `#1E1E1E` | `#F5F5F5` |
| panel | `#2C2C2C` | `#FFFFFF` |
| panel border | `#383838` | `#E6E6E6` |
| input bg | `#383838` | `#F5F5F5` |
| text | `#FFFFFF` | `#1E1E1E` |
| text muted | `#B3B3B3` | `#757575` |
| accent (selection, active tool) | `#0D99FF` | `#0D99FF` |
UI font Geist (11–13 px like Figma, 500 weight for section titles), Geist Mono for numbers is NOT
used – Figma uses the UI font for inputs too. Panels: 12 px radius floating cards with subtle
border + shadow (as in the screenshots), 8 px gaps from the window edge. Icons: simple 1.5px
stroke icons (lucide-style, inline SVG, no new icon dependency unless tiny).

## 1. Canvas
- Pixel grid: lines every 1 page px, color `rgba(255,255,255,.06)` dark / `rgba(0,0,0,.06)` light,
  fades in between 400 % and 800 %; dots fade out over the same range. Extend `src/dotGrid.ts`.
- Selection Figma-like: accent `#0D99FF` outline + white square handles with blue border; hover
  outline blue; **size badge** "27 × 21" (rounded values, page units) centered under the
  selection bounds, blue pill, white 11 px text – also visible while creating/resizing.
- Snapping on by default (Figma always snaps), smart guides in accent color if feasible.
- Defaults: `DefaultDashStyle` solid, fill none; dark mode on unless the user switched it.

## 2. Figma shapes (new custom shapes + tools)
- `design-rect`: props `w, h, fill (hex|null), fillOpacity, stroke (hex|null), strokeWidth,
  radius`; shape `opacity` = layer opacity. Default fill `#D9D9D9` (like Figma), no stroke.
- `design-ellipse`: same minus radius.
- **Frame** Figma-like: hex fill (default `#FFFFFF`), name label above top-left (muted 11 px,
  editable on double-click), children clipped, size badge when selected. Prefer building on
  tldraw's frame-like base class (`BaseFrameLikeShapeUtil` or configure the default frame) so
  existing `frame` shapes, `add frame` and the bridge keep working – migrate, don't break.
- Tools: draw-to-create by dragging (click = 100×100), Shift = keep proportions, Alt = from center.

## 3. Bottom toolbar (replaces tldraw's toolbar visually)
Dark floating bar like Figma: 32 px buttons, active = accent background; groups with a small
chevron dropdown (last used tool shown):
- Move `V` / Hand `H`
- Frame `F`
- Shapes: Rectangle `R`, Ellipse `O`, Line `L`, Arrow `Shift+L`, Image `Shift+Cmd+K`
- Draw: Pen/Pencil `P` (tldraw draw), Highlighter
- Text `T`
- Note (sticky) `N` and Eraser `E` use the keyboard shortcuts. Existing notes remain editable.
- Generieren ▾: „Bild generieren“, „SVG generieren“, „Prompt-Karte“ (see section 9)
Tooltips with name + shortcut (global `[data-tooltip]` tooltip, `src/ui/Tooltip.tsx`).

## 4. Right "Design" panel (replaces tldraw's style panel)
Floating card like Figma, sections with 11 px titles, compact inputs (scrub-to-change on the
label like Figma if feasible, Enter/blur commits, arrow keys ±1, Shift ±10):
- Header: shape type name (Rectangle, Ellipse, Frame, Text, Image, Note, HTML, Node …) + count
  for multi-selection.
- **Position**: 6 alignment buttons (align selection; single shape → align to parent frame),
  X / Y (relative to parent frame like Figma), Rotation (deg), flip H/V.
- **Layout**: W / H, lock aspect ratio toggle.
- **Appearance**: Opacity %, Corner radius (rect/frame).
- **Fill**: swatch (Slate's Figma-style picker, `src/ui/ColorPicker.tsx`: SV area, hue, alpha,
  eyedropper, hex + %, brand-kit palettes, colours on this page) + hex input + opacity %,
  add/remove (design shapes & frames). tldraw shapes (note, text, draw, arrow, geo) get the same
  picker; any hex is registered as a theme colour `c<hex>` (`src/colors.ts`). The adaptive
  tldraw palette (follows light/dark) stays below it.
- **Stroke**: hex + width, add/remove (design shapes).
- **Typography** (text/note): font Geist / Geist Serif / Geist Mono, size, alignment.
- **HTML shape**: src, title, "Neu laden".
- **Export**: format PNG / SVG, scale 1x / 2x / 3x, "Exportieren" → browser download AND saved to
  `exports/<board>/<name>@<scale>x.<ext>` via a new server endpoint (gitignore `exports/`).
- Nothing selected: "Seite" section with canvas background info + board name.
Multi-selection: mixed values shown as "Mixed".

## 5. Top-left file pill + layers panel
- Pill: Slate icon (opens main menu: boards list/switch, new board, light/dark, undo/redo,
  export, keyboard shortcuts) + board name + layers-panel toggle icon. Replaces the current
  centered board switcher (`.boards` in App.tsx) – keep its logic.
- **Layers panel** (left, below the pill, collapsible): tree of the current page (frames with
  children), type icons, select on click (Shift/Cmd multi), rename on double-click (frame name,
  html title, `meta.name` for others), hover highlights on canvas, eye toggle (hidden via
  `meta.hidden` + tldraw `getShapeVisibility`), lock toggle (`isLocked`), drag to reorder or at
  least move up/down (z-order / reparent into frames).

## 6. Top-right zoom menu
Zoom % button with menu: Zoom in (Cmd +), Zoom out (Cmd −), Zoom to 100 % (Shift 0), Zoom to fit
(Shift 1), Zoom to selection (Shift 2).

## 7. Shortcuts (Figma)
V, H, F, R, O, L, Shift+L, P, T, N, E, Shift+0/1/2, Cmd+G group, Cmd+Shift+G ungroup,
Cmd+D duplicate, Cmd+]/[ bring forward/backward, Shift+A? (skip auto layout). Space = pan.

## 8. Agent bridge / CLI
- `add rect|ellipse [--fill #hex --stroke #hex --stroke-width n --radius n --opacity 0-1]`,
  `add frame "name" [--fill #hex]`, `update <id> --fill --stroke --radius --opacity --rotation`,
  `export <id|frame> [--format png|svg] [--scale 2] [-o file]`.
- `list` shows hex props for design shapes.

## 9. Brand workshop (Slate 2.1)
Decisions (by the user, 2026-12-05): keep floating panels (no sidebars); the file pill, the zoom
pill and the Design panel share one width (`--slate-panel-width`, 256 px); menus left-aligned
with the shortcut right-aligned; rounded icons like the Acme project.
- **Side panel** under the file pill. The active pill icon stays pressed and the panel has a 36 px title row with a close button.
- **Generate card** (`pipeline-node`, kind `generate`): header with Bild/SVG switch; sections
  Prompt (green port), Referenzen (purple port, thumbnails, „+“ menu), Preset/Palette selects,
  format + count segments, footer status + run button, results with history. Wires can be dropped
  anywhere on the card; the compatible input is chosen. A round handle next to a single selected
  image/text starts a wire; dropping on empty canvas opens a picker.
- **Selection actions** bar below selected images/texts (Als Referenz, Farben, Ins Marken-Kit,
  Als Logo / Als Prompt).
- **Pinterest** group in the Marken-Kit panel; images land in a 4-column masonry frame.
- Every action exists for agents too (CLI/bridge: `generate`, `node`, `ref`, `brand`,
  `inspiration`, `color`, `place-palette`, `apply-color`, `chain`).

## 10. Chains, lightbox, chat (Slate 2.2)
- **Results**: click selects (accent ring + index badge), double-click / ⤢ opens the lightbox
  (full-screen, prompt as sent, ← →, Esc, same actions + refine field). Hover row: Weiter (→),
  Varianten (↻), Platzieren, Vergrößern – icon-only in the 2-column grid.
- **Refine row** below the grid: thumbnail of the selected result + „Was soll sich ändern?“ +
  send button; Enter creates a chained card and runs it.
- **Chains**: a chained card sits 120 px right of its source (moved down past obstacles), wired
  from the result port to Referenzen with the picked result as a 30 px thumbnail on the wire;
  header shows „Schritt n“ (accent). Reference tiles from cards get a purple border + ✦ badge;
  results that feed other cards get a purple branch badge.
- **Chat tab** in the side panel (pill icon „Chat mit T3“): the left stack widens to 352 px while
  it is open. Thread picker (status dot, grouped by project), status line (project · status ·
  model), log (user bubbles right, agent Markdown left), composer (Enter sends, Shift+Enter new
  line) with the „Kontext“ chip and send button.
- Layers list hides pipeline wires; cards are named by their prompt.

## 11. Transparency, cut-out, briefing (Slate 2.3)
- **Transparent switch** in the generate card between format and count (checkerboard icon,
  accent when on, `props.transparent`, migration v3). Status line adds „· freigestellt“; results of
  transparent runs sit on a checkerboard (`--slate-checker`). A finished run that stayed opaque
  shows „Nicht transparent“ in warning colour (`--slate-warning`), the fix in the tooltip.
- **Freistellen** (scissors) in the selection actions of a single image: menu „Einfarbigen
  Hintergrund entfernen“ (local) / „Mit KI freistellen“ (new transparent card, runs at once).
- **Erst besprechen**: 28 px chat button left of „Generieren“ (hidden while running). It opens the
  chat tab with a briefing chip above the composer (✦, „Briefing: <prompt>“, refs · preset ·
  palette · transparent, × removes) and a prefilled draft; the context chip reads „Kontext: Karte“.
  After sending, the card footer shows the accent pill „Briefing läuft“ (opens the thread) + ×
  (`props.briefing = { thread, at }`, cleared by any run). Sent briefings show „Briefing einer
  Generator-Karte“ above the bubble.

## 12. „Bilder“ tab (Slate 2.4)
- Fourth side-panel tab (file pill: images icon, title „Bilder: Zwischenablage und Pinterest“),
  wide like the chat (352 px). Segmented switch „Zwischenablage n | Pinterest n“ (remembered).
- Zwischenablage: status line with dot (green „Beobachtet · 7 Tage“, hollow „Pausiert“, red
  „Nicht verfügbar“, grey „Startet …“), pause/play icon button, „Leeren“ (second click confirms). Pinterest:
  board select „Alle Boards (n)“, „+ Board“ for an inline public board URL and ↻ sync.
- 3-column grid of square tiles (`object-fit: cover`, panel background behind transparency).
  Click toggles selection (accent ring + index badge 1…n), double-click places, hover shows ×
  (clipboard) or ↗ (pin link). Tiles drag onto the canvas; over a generate card they become refs.
- Action bar at the bottom when something is selected: „n ausgewählt“ + „Aufheben“, then
  Platzieren · **Generieren** (primary) · Besprechen · Zur Karte (only with one generate card
  selected). Empty states explain how to copy images / connect a board via „+ Board“.

## 13. Inspector refresh (Slate 2.5)
- Typography without dropdowns: „Schrift“ = three „Aa“ buttons set in Geist / Geist Serif /
  Geist Mono, „Größe“ = S · M · L · XL, „Ausrichtung“ = three text-align icons
  (`SegmentField` in `src/ui/Fields.tsx`, 64 px label column, segmented control on `--slate-input`).
- The fixed 12-swatch tldraw palette under „Farbe“ is gone. Below colour fields (text/sketch colour
  and shape fill) sits the collapsible „Passende Farben“ (chevron + up to six swatches when
  closed). The segmented „Zu dieser Farbe | Marken-Kit“ remembers its choice in localStorage
  and appears when both views are available. „Zu dieser Farbe“ shows seven tones, six tinted
  neutrals and five accents computed in OKLCH (±30°, 180°, 150°, 210°). „Marken-Kit“ shows up to
  four palettes with ellipsized names. Clicking applies a colour, hovering shows its hex; these
  swatches can be dragged onto layers as well (one drop handler for the whole UI, `installColorDrop`).
- In the left Marken-Kit panel, palette swatches wrap in a responsive grid. Dragging a swatch onto
  a canvas shape applies its fill or style colour with one undo step. Image selection → „Farben“
  opens the kit, scrolls to the saved palette and highlights it for two seconds.
  Extracted palettes get readable names („Aus Pinterest-Bild“, „Aus generiertem Bild 2“) instead
  of file hashes. Locked layers ignore colour drops. Toasts close with „Schließen“.

## Verification
typecheck + build; headless screenshots (dark + light): empty canvas, rectangle selected with
panel + size badge, zoom 800 % pixel grid, layers panel open, a toolbar dropdown open, frame with
children; bridge/CLI regression (add/list/shot/update/rm, pipeline nodes still work); board with
old `frame`/`geo`/`note` shapes still loads.
