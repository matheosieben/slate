#!/usr/bin/env node
// Slate MCP server (stdio, JSON-RPC 2.0, newline-delimited) – gives Claude Code, Codex and other
// MCP clients native Slate tools. Every tool maps 1:1 to a Slate CLI command (bin/lib/client.mjs).
// Without an open Slate tab it works in an invisible headless tab and never opens the user's browser.
import { readFile } from 'node:fs/promises'
import { createInterface } from 'node:readline'
import { createSlate, SlateError } from './lib/client.mjs'
import { assetPath, BASE, DEFAULT_BOARD, imageDimensions, ROOT, shrinkImage } from './lib/files.mjs'
import { Headless } from './lib/headless.mjs'

const VERSION = '1.0.0'
const PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']

const log = (msg) => process.stderr.write(`[slate-mcp] ${msg}\n`)
// stdout carries the protocol only.
console.log = (...args) => log(args.map(String).join(' '))
console.info = console.log

const headless = new Headless({ log })

const INSTRUCTIONS = `Slate is the user's local design canvas (tldraw, ${BASE}) for brand identity work and website design. Default board: "${DEFAULT_BOARD}" – pass \`board\` for others; experiment on throwaway boards (e.g. "x-test") and delete them afterwards.
- Read: \`list\` (shapes, ids, frames), \`node\` (a generator card), \`brand\` (palettes, presets, type, logos). See: \`shot\` returns an image (real rendering by default).
- Change: add_*, update, color, rm – saved like user edits, the user sees them live.
- Generate only when asked. Images: Codex / GPT Image (default GPT-6.2 Astra, medium, ChatGPT subscription) or Antigravity / Nano Banana 3 (\`model: "gemini-4-neon"\` or \`"nano-banana-3"\`, Google subscription); SVGs: Claude Opus 5.5 (medium, Claude subscription) or a Codex model draws the vector code – minutes per run. Cards keep a memory (\`memory\`): the next run continues the agent session, so a short follow-up prompt refines the last result. \`history\` shows past runs with the brief the agent actually used. Cards: \`add_node\` → \`ref\`/\`connect\` → \`node_set\` → \`run\`. \`chain\` develops a result further. \`generate\` does all in one call. \`transparent: true\` requests a PNG with alpha or SVG without a background. \`remove_background\` cuts out existing images.
- Asset URLs /assets/<board>/<file> are local files under ${ROOT}/assets/<board>/<file> (results also list \`files\`) – read them to look at images.
- Bereiche: \`area\` lists the board's working areas (e.g. "Name", "Logo") – big frames; work inside the one the user means (\`frame: <area name>\` on add_*).
- Notepads: \`notes\` reads/extends the board's brainstorming notes (main notepad plus one per Bereich or topic – \`pad\`); add ideas as separate notes with by "Claude", change or delete the user's notes only when asked.
- Briefings: a message whose first lines start with "[Slate]" may brief a card (references as file paths, prompt, settings). Look at the references, ask questions, propose prompt/preset/palette – and generate only after the user's OK: then \`node_set\` (prompt etc.) and \`run\` on that card.
- Without an open Slate tab this server uses an invisible browser tab (never the user's browser); Slate itself is started in the background if it is not running.`

// ── Schema helpers ───────────────────────────────────────────────────────────
const str = (description, extra = {}) => ({ type: 'string', description, ...extra })
const num = (description, extra = {}) => ({ type: 'number', description, ...extra })
const int = (description, extra = {}) => ({ type: 'integer', description, ...extra })
const bool = (description) => ({ type: 'boolean', description })
const strings = (description) => ({ type: 'array', items: { type: 'string' }, description })
const oneOf = (values, description) => ({ type: 'string', enum: values, description })

const BOARD = { board: str(`Board name (default "${DEFAULT_BOARD}").`) }
const PLACE = {
  frame: str('Put it into this frame (frame name or id); without x/y it is laid out in rows inside the frame.'),
  x: num('Page x (inside a frame: relative to the frame). Needs y.'),
  y: num('Page y. Needs x.'),
}
const COLOR = str('Colour: any #hex, or a tldraw name (black, grey, white, blue, light-blue, violet, light-violet, red, light-red, orange, yellow, green, light-green).')
const CARD_SETTINGS = {
  prompt: str('Prompt text of the card.'),
  mode: oneOf(['image', 'svg'], 'image = PNG via GPT Image (Codex) or Nano Banana 3 (Antigravity), svg = vector SVG drawn by an agent (logos, icons).'),
  division: str('Brand Brain division id (e.g. "umbrella", "consulting", "premium") – applies division colours, mood and guardrails. "none" clears.'),
  preset: str('Brand preset id (see `brand`); its palette, format, output and transparency apply unless given. "none" clears.'),
  palette: str('Brand palette id; "none" = free colours.'),
  compare: bool('Generate card, image only: run BOTH GPT Image and Nano Banana 3 in parallel on the same brief to compare results side by side.'),
  aspect: oneOf(['square', 'landscape', 'portrait'], 'Format: square 1:1, landscape 3:2, portrait 2:3.'),
  n: int('Number of variants (1–4).', { minimum: 1, maximum: 4 }),
  transparent: bool('Transparent background: a cut-out PNG with alpha channel (image) or an SVG without background shapes.'),
  model: oneOf(['claude-opus-5-5', 'claude-sonnet-5-5', 'gpt-6.2-sol', 'gpt-6.2-astra', 'gemini-4-neon', 'gpt-image', 'nano-banana-3'], 'Generate card: agent for the output – image: GPT Image via Codex (gpt-6.2-astra / gpt-6.2-sol / gpt-image, default gpt-6.2-astra) or Nano Banana 3 via Antigravity (gemini-4-neon / nano-banana-3); svg: Claude or Codex draws the vector code (default claude-opus-5-5). Agent card: model of its T3 thread (Claude, Codex, or Antigravity gemini-4-neon).'),
  effort: oneOf(['low', 'medium', 'high', 'xhigh', 'max'], 'Reasoning effort of that model (generate card default medium, agent card default high; gemini-4-neon supports low–xhigh).'),
  briefingMode: oneOf(['enhance', 'direct'], 'Generate card, image only: "enhance" (default: Art Director mode enriches short ideas with natural optics, lighting, materials and real variant diversity) or "direct" (passes the prompt nearly verbatim to the image tool).'),
  memory: bool('Generate card: continue the agent session of the last run, so a new prompt refines the last result (default true).'),
  selfCheck: bool('Generate card (image & SVG): inspect rendered results (for SVG: renders a PNG contact sheet at hero, 64 px and 24 px!) and refine once if they miss the craft bar (default true).'),
  refRoles: { type: 'object', additionalProperties: { type: 'string', enum: ['auto', 'subject', 'style', 'composition', 'edit', 'texture'] }, description: 'Generate card: map source shape id → explicit visual role (subject, style, composition, edit, texture).' },
  project: str('Agent card: T3 Code project name or folder path (e.g. "my-site").'),
  thread: str('Agent card: link to an existing T3 thread id ("none" unlinks).'),
}
const WAIT = {
  wait: bool('Wait until the images are ready (default true; up to ~15 min for chains). false returns runId + tab at once – check with run_status.'),
  preview: bool('Attach the result images so you can look at them (default true, max. 4, scaled to 768 px).'),
}
const schema = (properties, required = []) => ({ type: 'object', properties: { ...BOARD, ...properties }, required, additionalProperties: false })

// ── Content helpers ──────────────────────────────────────────────────────────
const json = (value) => ({ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) })

/** Images an agent can look at: rasters scaled with sips, SVGs rendered in the headless browser. */
async function previews(srcs, max = 4) {
  const out = []
  for (const src of srcs.slice(0, max)) {
    // Asset URLs of the board, or absolute files (clipboard history).
    const file = src.startsWith('/assets/') ? assetPath(src) : src
    if (!file) continue
    try {
      if (/\.svg$/i.test(file)) {
        const size = imageDimensions(await readFile(file)) ?? { w: 1024, h: 1024 }
        out.push({ type: 'image', data: (await headless.render(src, size)).toString('base64'), mimeType: 'image/png' })
      } else {
        const image = await shrinkImage(file, 768)
        if (image) out.push({ type: 'image', ...image })
      }
    } catch (error) {
      log(`preview ${src}: ${error.message}`)
    }
  }
  return out
}

/** Text result plus result previews for generate/run/chain. */
async function runResult(result, preview = true) {
  const content = [json(result)]
  if (preview !== false && result.images?.length) content.push(...await previews(result.images))
  return content
}

const placeArgs = ({ frame, x, y }) => ({ frame, x, y })
const settingsOf = (args) => Object.fromEntries(Object.keys(CARD_SETTINGS).filter((key) => args[key] !== undefined).map((key) => [key, args[key]]))

// ── Tools ────────────────────────────────────────────────────────────────────
const readOnly = { readOnlyHint: true }
const TOOLS = [
  // Canvas
  {
    name: 'boards', description: 'List the boards (CLI: boards).', annotations: readOnly,
    inputSchema: schema({}), run: (s) => s.boards(),
  },
  {
    name: 'history', annotations: readOnly,
    description: 'The board history („Verlauf“ panel), newest first (CLI: history): generate runs with prompt, model, settings and the brief the agent actually sent to the image tool (or its SVG design notes), taste extractions, and agent work via MCP/CLI (HTML designs, images, cut-outs, palettes, notes). Use it to see what was tried and which prompts worked.',
    inputSchema: schema({ limit: int('At most n entries (default 30).', { minimum: 1, maximum: 500 }), kind: oneOf(['generate', 'taste', 'agent'], 'Only this kind.') }),
    run: (s, args) => s.history({ limit: args.limit, kind: args.kind }),
  },
  {
    name: 'board_manage',
    description: 'Manage Slate boards (CLI: board …). info: boards with size/images/Pinterest sources/last change plus the trash. '
      + 'rename/duplicate: `name` → `to` (images, brand-kit and Pinterest references move along). delete: into the trash – only when the user asks; '
      + 'the default board "brand" is protected. restore: `id` from the trash (optional `to` as new name). purge: delete a trash entry (`id` or "all") for good – only when the user asks.',
    inputSchema: schema({
      action: oneOf(['info', 'rename', 'duplicate', 'delete', 'restore', 'purge'], 'What to do.'),
      name: str('Board (rename, duplicate, delete).'), to: str('New name (rename, duplicate; restore: optional).'), id: str('Trash entry id (restore, purge) or "all" (purge).'),
    }, ['action']),
    async run(s, args) {
      switch (args.action) {
        case 'info': return s.boardInfo()
        case 'rename': return s.boardRename(args.name, args.to)
        case 'duplicate': return s.boardDuplicate(args.name, args.to)
        case 'delete': return s.boardDelete(args.name)
        case 'restore': return s.boardRestore(args.id, args.to)
        case 'purge': return s.boardPurge(args.id)
      }
    },
  },
  {
    name: 'notes',
    description: 'The board\'s notepads (Notizen panel / Notizblock cards, saved with the board): brainstorming notes with text and images, shared with the user (CLI: notes). '
      + 'A board has a main notepad and further ones, often one per Bereich (e.g. "Name", "Logo"); `pad` = notepad id or name, default the main one. '
      + 'list: the notepads (id, name, note count, cards) and the notes of `pad` oldest first (id, text, by, images with files – view them with Read); pad "all" = notes of every notepad. '
      + 'add: new note in `pad` – `text`, `images` (files, /assets/ URLs, clip:n or canvas shape ids; shapes that are no image are rendered as PNG), `by` = author label shown on the note (use "Claude"; default "Agent"). One idea per note. '
      + 'attach: `images` to note `id`. update: `text` of note `id`, `pad` moves it, remove: note `id` – only when the user asks; update with only `collapsed` folds a note to its first line (true) or opens it (false). '
      + 'card: show the card of `pad` or put one on the canvas (outputs Notizen → prompt, Bilder → references; wire with connect, toPort "refs" for the images). '
      + 'generate: note `id` → a generate card (text as prompt, images as references; `card` = existing generate card, else a new one) – it does not run. '
      + 'pad_new (`name`), pad_rename (`pad`, `name`), pad_remove (`pad`: deletes its notes and cards – only when the user asks).',
    inputSchema: schema({
      action: oneOf(['list', 'add', 'attach', 'update', 'remove', 'card', 'generate', 'pad_new', 'pad_rename', 'pad_remove'], 'Default list.'),
      pad: str('Notepad id or name (default: the main notepad; list: "all" for every notepad).'),
      id: str('attach/update/remove/generate: note id.'), text: str('add/update: note text.'),
      images: strings('add/attach: files, /assets/ URLs, clip:n or canvas shape ids.'), by: str('add/update: author label, e.g. "Claude".'),
      card: str('generate: existing generate card id.'), name: str('pad_new/pad_rename: notepad name.'),
      collapsed: bool('update: fold the note to its first line (true) or open it (false).'),
    }),
    async run(s, args) {
      switch (args.action) {
        case 'add': return s.notesAdd({ text: args.text ?? '', images: args.images ?? [], by: args.by ?? 'Agent', pad: args.pad })
        case 'attach': return s.notesAttach({ id: args.id, images: args.images ?? [] })
        case 'update': return s.notesUpdate({ id: args.id, text: args.text, by: args.by, collapsed: args.collapsed, pad: args.pad })
        case 'remove': return s.notesRemove(args.id)
        case 'card': return s.notesCard({ pad: args.pad })
        case 'generate': return s.notesGenerate({ id: args.id, card: args.card })
        case 'pad_new': return s.notesPad({ action: 'new', name: args.name })
        case 'pad_rename': return s.notesPad({ action: 'rename', pad: args.pad, name: args.name })
        case 'pad_remove': return s.notesPad({ action: 'rm', pad: args.pad })
        default: return s.notes({ pad: args.pad })
      }
    },
  },
  {
    name: 'area',
    description: 'Bereiche: the board\'s working areas (e.g. "Name", "Logo", "Website") – large top-level frames marked as area; everything created inside one belongs to it and moves with it (CLI: area). '
      + 'list: areas left to right (id, name, page bounds, shape count, notepads inside). '
      + 'add: new area – `name`, optional `ids` (shapes moved into it; the area wraps them), or x/y/w/h, else empty right of the others; `notes` true = with its own notepad (named like the area). '
      + 'rename (`id`, `name`), mark (`id` of a top-level frame → area; `off` true: back to a plain frame), focus (`id`: moves the view there), '
      + 'tidy (`id`: organizes all cards, wired images and drafts inside the area cleanly; omit `id` to tidy the whole board), '
      + 'remove (`id`: dissolves the area, contents stay; `withContents` true deletes them too – only when the user asks). '
      + 'To work inside an area pass its name as `frame` to add_* tools.',
    inputSchema: schema({
      action: oneOf(['list', 'add', 'rename', 'mark', 'focus', 'tidy', 'remove'], 'Default list.'),
      id: str('rename/mark/focus/tidy/remove: area id or name.'), name: str('add/rename: area name.'),
      ids: strings('add: shapes to put into the new area.'), notes: bool('add: create a notepad for the area.'),
      x: num('add: page x.'), y: num('add: page y.'), w: num('add: width (default 2400).'), h: num('add: height (default 1600).'),
      off: bool('mark: turn the area back into a plain frame.'), withContents: bool('remove: also delete everything in it.'),
    }),
    async run(s, args) {
      switch (args.action) {
        case 'add': return s.areaAdd({ name: args.name, ids: args.ids ?? [], x: args.x, y: args.y, w: args.w, h: args.h, notes: args.notes })
        case 'rename': return s.areaRename({ id: args.id, name: args.name })
        case 'mark': return s.areaMark({ id: args.id, off: args.off })
        case 'focus': return s.areaFocus(args.id)
        case 'tidy': return s.tidy({ area: args.id })
        case 'remove': return s.areaRemove({ id: args.id, withContents: args.withContents })
        default: return s.areas()
      }
    },
  },
  {
    name: 'status', description: 'Which Slate tabs are open for the board (user tabs and invisible agent tabs) (CLI: status).', annotations: readOnly,
    inputSchema: schema({}), run: (s) => s.status(),
  },
  {
    name: 'list',
    description: 'All shapes on the current page: id, type, kind (generator cards), parent frame, area (true for Bereiche) / inArea (name of the Bereich a shape lies in), pad of Notizblock cards, page bounds, text, design props (fill, stroke, radius …) and src of images/HTML (CLI: list).',
    annotations: readOnly, inputSchema: schema({}), run: (s) => s.list(),
  },
  {
    name: 'shot',
    description: 'Look at the canvas: screenshot of frames/shapes (or the whole page), returned as an image and saved as PNG (CLI: shot). real=true (default) renders the real page in headless Chromium incl. HTML/SVG shapes and Geist fonts; real=false uses the faster tldraw export (no HTML shapes).',
    annotations: readOnly,
    inputSchema: schema({
      targets: strings('Shape ids or frame names; empty = whole page.'),
      real: bool('Real rendering in headless Chromium (default true).'),
      scale: num('Pixel density (default 1; 2 for details).', { minimum: 0.5, maximum: 3 }),
      out: str('Also keep the PNG at this path (default: .screenshots/ in the Slate folder).'),
    }),
    async run(s, args) {
      const shot = await s.shot({ targets: args.targets ?? [], real: args.real !== false, scale: args.scale ?? 1, out: args.out })
      const image = await shrinkImage(shot.path, 2000, { jpeg: true })
      return [json(shot), ...(image ? [{ type: 'image', ...image }] : [])]
    },
  },
  {
    name: 'focus', description: "Move the user's camera to frames/shapes (CLI: focus).",
    inputSchema: schema({ targets: strings('Shape ids or frame names; empty = everything.') }),
    run: (s, args) => s.focus(args.targets ?? []),
  },
  {
    name: 'add_image',
    description: 'Upload image files (PNG, JPG, WebP, SVG) and place them as canvas image shapes (CLI: add image). Preferred tool for standalone SVGs (logos, icons, marks): pure vector artwork on transparent background in one clean solid color, no card chrome/headers/footers — behaves like a real image (Als Logo, Marken-Kit, Referenz, live recolouring for monochrome SVGs, clean SVG export).',
    inputSchema: schema({ files: strings('Image or .svg files (absolute paths, or relative to the working directory).'), w: num('Width on the canvas.'), ...PLACE }, ['files']),
    run: (s, args) => s.addImage({ files: args.files, w: args.w, ...placeArgs(args) }),
  },
  {
    name: 'add_text', description: 'Add a text (CLI: add text).',
    inputSchema: schema({
      text: str('The text.'), font: oneOf(['sans', 'serif', 'mono'], 'Geist, Geist Serif or Geist Mono.'),
      size: oneOf(['s', 'm', 'l', 'xl'], 'Text size.'), w: num('Fixed width (wraps).'), color: COLOR, ...PLACE,
    }, ['text']),
    run: (s, args) => s.addText({ ...args, ...placeArgs(args) }),
  },
  {
    name: 'add_note', description: 'Add a sticky note (CLI: add note).',
    inputSchema: schema({ text: str('The note text.'), color: COLOR, ...PLACE }, ['text']),
    run: (s, args) => s.addNote({ ...args, ...placeArgs(args) }),
  },
  {
    name: 'add_frame', description: 'Add a frame (artboard) (CLI: add frame).',
    inputSchema: schema({ name: str('Frame name.'), w: num('Width (default 1600).'), h: num('Height (default 1000).'), fill: str('Fill #hex or "none".'), ...PLACE }, ['name']),
    run: (s, args) => s.addFrame({ ...args, ...placeArgs(args) }),
  },
  {
    name: 'add_shape', description: 'Add a Figma-style rectangle or ellipse with hex colours (CLI: add rect|ellipse).',
    inputSchema: schema({
      shape: oneOf(['rect', 'ellipse'], 'Shape type.'), w: num('Width (default 100).'), h: num('Height (default 100).'),
      fill: str('Fill #hex or "none".'), stroke: str('Stroke #hex or "none".'), strokeWidth: num('Stroke width.'),
      radius: num('Corner radius (rect).'), opacity: num('Opacity 0–1.', { minimum: 0, maximum: 1 }), ...PLACE,
    }, ['shape']),
    run: (s, args) => s.addShape({ ...args, ...placeArgs(args) }),
  },
  {
    name: 'add_html',
    description: 'Place an HTML page/layout or inline html as a live sandboxed iframe layer (websites, slides, brand sheets). Do NOT use for standalone SVG logos/icons — write a pure .svg file and place it with add_image instead. Use /fonts/geist.css and /api/brands/<kit>/tokens.css. CLI: add html.',
    inputSchema: schema({ file: str('HTML file, alternative to html.'), html: str('HTML markup, alternative to file.'),
      size: oneOf(['desktop', 'tablet', 'mobile', 'slide', 'a4', 'square', 'icon'], 'Canvas size preset.'),
      w: num('Override width.'), h: num('Override height.'), title: str('Layer title and inline filename.'), ...PLACE }),
    run: (s, args) => s.addHtml({ ...args, ...placeArgs(args) }),
  },
  {
    name: 'html_write', description: 'Replace the file of an HTML/SVG layer and reload it. Supports /fonts/geist.css and /api/brands/<kit>/tokens.css.',
    inputSchema: schema({ id: str('Layer ID or title.'), html: str('New file contents.') }, ['id', 'html']),
    run: (s, args) => s.htmlWrite(args),
  },
  {
    name: 'taste', description: 'Extract visual Brand DNA from references (skill slate-taste). Default `purpose: ["dna"]` creates a fast, compact 1-page 1600×900 Taste-Steckbrief card on the canvas (attitude, colours, Geist type, imagery, rules, and ready-to-use `dna.prompt` recipe — no notepad or placeholder pages needed). Upgrade the same taste.json to `purpose: ["marke"]` or `["marke", "website"]` whenever full 17–22 page Brand Guidelines are wanted. Actions: new (creates assets/<board>/taste/<slug>/taste.json), check (validates + renders PNG screenshots to inspect), place (places 1600×900 Taste card or full Guidelines frame), kit (saves palette with roles, type roles, taste entry & ready-to-use image preset into the brand kit — only on user OK), work (full Guidelines Werkstatt with SVG/PNG generate cards), read, list, open (creates an agent card wired to image `ids` with the taste brief). CLI: taste.',
    inputSchema: schema({ action: oneOf(['new', 'list', 'read', 'check', 'place', 'work', 'kit', 'open'], 'Operation.'),
      slug: str('Taste slug (except list/open).'), title: str('new: title.'),
      refs: strings('new: references – image layer ids, /assets URLs, local files, clip:n or web page URLs.'),
      purpose: strings('new: "dna" (default: compact 1-page Taste card), or "marke" / "website" (full 17–22 page Brand Guidelines).'), motif: str('new: optional motif, e.g. „Fuchs als Wappentier“.'),
      whole: bool('new: read all images of a reference project together.'), format: oneOf(['guide', 'canvas'], 'new: guide (default) or the old free canvas.'),
      source: str('new with format canvas: image file, URL, clip:n or image layer ID.'), render: bool('check: render every page headless (default true).'),
      visuals: int('work: number of key visual cards (default 2).', { minimum: 1, maximum: 4 }),
      x: num('place: initial x.'), y: num('place: initial y.'), kit: str('kit: alternate brand kit.'), ids: strings('open: image layer ids.') }, ['action']),
    run: (s, args) => s.taste(args),
  },
  {
    name: 'tidy',
    description: 'Tidy (Aufräumen) a single Bereich or the entire board deterministically without overlaps: wired workflows left-to-right, standalone cards, HTML drafts/frames, loose images and texts in clean bands, fitting Bereich frames around their contents. Undoable with ⌘Z. CLI: tidy [area].',
    inputSchema: schema({ area: str('Optional area id or name. Omit to tidy all areas and loose shapes on the board.') }),
    run: (s, args) => s.tidy({ area: args.area }),
  },
  {
    name: 'update', description: 'Change a shape: position, size, text, name, colours, radius, opacity, rotation, or attach a persistent reference note & division tag (CLI: update).',
    inputSchema: schema({
      id: str('Shape id or frame name.'), x: num('x'), y: num('y'), w: num('Width.'), h: num('Height.'), text: str('Text (text, note).'),
      name: str('Frame name.'), title: str('HTML shape title.'), src: str('HTML shape source URL.'), color: COLOR,
      fill: str('Fill #hex or "none" (design shapes, frames).'), stroke: str('Stroke #hex or "none".'), strokeWidth: num('Stroke width.'),
      radius: num('Corner radius.'), opacity: num('Opacity 0–1.', { minimum: 0, maximum: 1 }), rotation: num('Rotation in degrees.'),
      note: str('Persistent reference note saved on the shape (e.g. why this reference matters). Empty string clears it.'),
      division: str('Division id tagged on this shape (e.g. "consulting", "premium"). Empty string clears it.'),
    }, ['id']),
    run: (s, args) => s.update(args),
  },
  {
    name: 'color', description: 'Apply a hex colour (fill of design shapes/frames, colour of texts/notes/drawings, or recolour single-colour SVG images) to shapes – default: the user\'s selection (CLI: color).',
    inputSchema: schema({ hex: str('#hex colour.'), ids: strings('Shape ids; empty = current selection.') }, ['hex']),
    run: (s, args) => s.color({ hex: args.hex, ids: args.ids ?? [] }),
  },
  {
    name: 'extract_palette', description: 'Extract colours from a canvas image into the board’s brand kit (CLI: brand palette extract).',
    inputSchema: schema({ id: str('Image shape id. Defaults to the selected image.') }),
    run: (s, args) => s.paletteExtract(args),
  },
  {
    name: 'export', description: 'Export a frame/shape as PNG or SVG into exports/<board>/ (CLI: export).',
    inputSchema: schema({ id: str('Shape id or frame name.'), format: oneOf(['png', 'svg'], 'Default png.'), scale: int('1, 2 or 3.', { minimum: 1, maximum: 3 }), out: str('Copy to this path.') }, ['id']),
    run: (s, args) => s.export(args),
  },
  {
    name: 'rm', description: 'Delete shapes (CLI: rm).', annotations: { destructiveHint: true },
    inputSchema: schema({ ids: strings('Shape ids or frame names.') }, ['ids']),
    run: (s, args) => s.rm(args.ids),
  },
  {
    name: 'remove_background',
    description: 'Cut out an image on the canvas (CLI: cutout). method "local" (default): removes a flat/plain background in place – free and instant, undoable; fails on complex backgrounds. method "ai": new card with the image as reference and transparent background, run via GPT Image (user\'s ChatGPT subscription, ~1 min) – only when asked.',
    inputSchema: schema({
      id: str('Image shape id.'), method: oneOf(['local', 'ai'], 'Default local.'),
      tolerance: num('local: 0–100, how far from the background colour still counts as background (default 12).', { minimum: 0, maximum: 100 }),
      holes: bool('local: also clear enclosed background areas (letter counters, gaps in rings).'),
      place: bool('ai: put the result on the canvas.'), ...WAIT,
    }, ['id']),
    async run(s, args, ctx) {
      const result = await s.removeBackground({ ...args, wait: args.wait !== false, onProgress: ctx.progress, signal: ctx.signal })
      if (result.images) return runResult(result, args.preview)
      return [json(result), ...(args.preview !== false && result.src ? await previews([result.src], 1) : [])]
    },
  },
  {
    name: 'reload', description: 'Reload an HTML shape after its file changed on disk (CLI: reload).',
    inputSchema: schema({ id: str('HTML shape id or title.') }, ['id']), run: (s, args) => s.reload(args.id),
  },

  // Generator cards
  {
    name: 'generate',
    description: 'One shot: create a "Bild generieren" card, add references, run it and wait for the images (CLI: generate). Runs on the user\'s ChatGPT subscription – only when asked.',
    inputSchema: schema({
      ...CARD_SETTINGS, refs: strings('References: image files, /assets/ URLs or ids of images on the canvas (max. 8).'),
      place: bool('Also put the results on the canvas.'), ...WAIT, ...PLACE,
    }),
    async run(s, args, ctx) {
      const result = await s.generate({ ...settingsOf(args), refs: args.refs ?? [], place: args.place, wait: args.wait !== false, ...placeArgs(args), onProgress: ctx.progress, signal: ctx.signal })
      return runResult(result, args.preview)
    },
  },
  {
    name: 'add_node', description: 'Add a card: "generate" (Bild generieren), "effect" (Effekt-Studio: real-time procedural Bayer/Stipple/Edge-ASCII/Halftone/Motion-Blur/Offset/Grain), "prompt" (reusable prompt card), "agent" (Agent-Karte: a T3 chat with a model on the canvas) or "notes" (Notizblock card) (CLI: add node).',
    inputSchema: schema({ type: oneOf(['generate', 'effect', 'prompt', 'agent', 'notes'], 'Card type.'), ...CARD_SETTINGS, pad: str('Notes card only: notepad id or name (default: the main notepad).'), ...PLACE }, ['type']),
    run: (s, args) => s.addNode({ type: args.type, ...settingsOf(args), ...(args.pad ? { pad: args.pad } : {}), ...placeArgs(args) }),
  },
  {
    name: 'connect',
    description: 'Wire an image/text/prompt/generate/effect card into a card (CLI: connect). Optional `role` tags the visual role of a reference on a generate card.',
    inputSchema: schema({
      from: str('Source shape id.'), to: str('Target card id.'), toPort: oneOf(['prompt', 'refs', 'image'], 'Target input (default: by type).'),
      image: int('Only this result (1-based) of a generate card.', { minimum: 1 }),
      role: oneOf(['auto', 'subject', 'style', 'composition', 'edit', 'texture'], 'Explicit visual role when wiring a reference into a generate card.'),
    }, ['from', 'to']),
    run: (s, args) => s.connect(args),
  },
  {
    name: 'disconnect', description: 'Remove wires into a card – all, or those from one shape (CLI: disconnect).',
    inputSchema: schema({ card: str('Card id.'), from: str('Only wires from this shape.') }, ['card']),
    run: (s, args) => s.disconnect({ to: args.card, from: args.from }),
  },
  {
    name: 'ref', description: 'Add reference images to a generate card: files are uploaded and placed left of the card; canvas image ids are wired in (CLI: ref).',
    inputSchema: schema({
      card: str('Card id.'), refs: strings('Image files, /assets/ URLs or canvas image ids.'),
      role: oneOf(['auto', 'subject', 'style', 'composition', 'edit', 'texture'], 'Optional explicit visual role for all added references.'),
    }, ['card', 'refs']),
    run: (s, args) => s.ref(args),
  },
  {
    name: 'overview',
    description: 'Complete unified board & brand overview („Gesamtbild“) in one call: Brand Brain (identity, divisions, motifs, logos, blocks, effect presets), all notepads/content, annotated canvas references with notes, areas, HTML drafts and active pipeline cards (CLI: overview).',
    annotations: readOnly,
    inputSchema: schema({}),
    run: (s) => s.overview(),
  },
  {
    name: 'production_chain',
    description: 'Atomically build & wire a studio production chain in one step: [Reference image(s) with explicit roles] → [Generate card (division, Dual-Engine compare, auto basePhoto when feeding Effect Studio)] → [Effect Studio card with preset] (CLI: chain-build).',
    inputSchema: schema({
      references: {
        type: 'array',
        description: 'Optional reference shapes to wire in, each either an id string or { id, role } (role: subject|style|composition|edit|texture).',
        items: { type: 'object', properties: { id: str('Shape id.'), role: oneOf(['auto', 'subject', 'style', 'composition', 'edit', 'texture'], 'Visual role.') }, required: ['id'] },
      },
      prompt: str('Initial prompt for the Generate card.'),
      division: str('Division id (e.g. "umbrella", "consulting", "premium").'),
      preset: str('Optional brand preset id.'),
      palette: str('Optional brand palette id.'),
      mode: oneOf(['image', 'svg'], 'Default image.'),
      aspect: CARD_SETTINGS.aspect,
      compare: bool('Run GPT Image + Nano Banana 3 in parallel (default true for image).'),
      effectPreset: str('Optional Effect Studio preset id (built-in or brand preset, e.g. "executive-offset", "advisory-dither", "editorial-ascii"). Wires Generate → Effect Studio and activates basePhoto.'),
      x: num('Optional x placement.'),
      y: num('Optional y placement.'),
    }),
    run: (s, args) => s.productionChain(args),
  },
  {
    name: 'adapt',
    description: 'Open an "Adaptieren" agent card wired to reference image(s) (and optional text notes) to dissect & map them onto the Brand Brain (skill slate-adapt), or use mode:"ui-study" for ibelick extract-taste UI component studies (CLI: adapt).',
    inputSchema: schema({
      ids: strings('Shape ids (images, optional texts; default: current selection).'),
      note: str('Optional user note explaining what you like or want to adapt.'),
      division: str('Optional division focus (e.g. "consulting", "premium").'),
      mode: oneOf(['adapt', 'ui-study'], 'Default "adapt".'),
    }),
    run: (s, args) => s.adapt(args),
  },
  {
    name: 'review',
    description: 'Open a Creative-Director "Prüfen" agent card next to HTML drafts/frames/images for an agency-level critique (skill slate-review). Pass `references` (benchmark image ids) to run a hard side-by-side comparison against target agency references (CLI: review).',
    inputSchema: schema({
      ids: strings('Draft/frame/image ids to review (default: current selection).'),
      references: strings('Optional benchmark reference image ids for direct side-by-side comparison.'),
      note: str('Optional focus note for the review.'),
      division: str('Optional division context.'),
    }),
    run: (s, args) => s.review(args),
  },
  {
    name: 'effect',
    description: 'Procedural Effect Studio 2.0 (Editorial Colour Grading + Bayer/Stipple/Edge-ASCII/Halftone/Floyd/Duotone + Directional Motion Blur + Offset Overlay + Scatter + Grain). Actions: open, set, render (full-res PNG), embed (interactive live HTML card on canvas), save-preset (save into Brand Brain), export (zero-dependency web snippet) (CLI: effect).',
    inputSchema: schema({
      action: oneOf(['open', 'set', 'render', 'embed', 'save-preset', 'export'], 'What to do.'),
      id: str('open: source image/card id; set/render/embed/save-preset/export: effect card id.'),
      preset: str('Built-in or saved Brand Effect preset id (e.g. advisory-dither, executive-offset, editorial-ascii, executive-signal, print-duotone).'),
      mode: oneOf(['bayer', 'stipple', 'ascii', 'halftone', 'floyd', 'duotone'], 'Effect algorithm.'),
      composite: oneOf(['replace', 'overlay'], 'replace = pure dither/duotone; overlay = base photo + offset effect layer.'),
      mask: oneOf(['full', 'edges', 'shadows', 'highlights'], 'Where the raster/ASCII applies.'),
      grade: oneOf(['none', 'executive-orange', 'opacity-glow', 'advisory-paper', 'graphite-noir'], 'Editorial colour-grade / atmospheric gradient map applied before overlay.'),
      gradeStrength: int('Colour-grade blend strength (0–100).', { minimum: 0, maximum: 100 }),
      scale: int('Cell/dot/glyph pitch (2–20).', { minimum: 2, maximum: 20 }),
      threshold: int('Density bias (-80 to 80).', { minimum: -80, maximum: 80 }),
      contrast: int('Pre-contrast (-50 to 100).', { minimum: -50, maximum: 100 }),
      invert: bool('Invert ink/ground polarity.'),
      fg: str('Ink colour #RRGGBB.'),
      bg: str('Background colour #RRGGBB (replace mode).'),
      transparentBg: bool('Transparent alpha background in replace mode.'),
      motionBlur: int('Directional motion blur radius in px (0–40).', { minimum: 0, maximum: 40 }),
      motionAngle: int('Motion blur angle in degrees (-90 to 90).', { minimum: -90, maximum: 90 }),
      offsetX: int('Horizontal overlay offset in px (-40 to 40).', { minimum: -40, maximum: 40 }),
      offsetY: int('Vertical overlay offset in px (-40 to 40).', { minimum: -40, maximum: 40 }),
      scatter: int('Organic trail/edge stipple scatter (0–100).', { minimum: 0, maximum: 100 }),
      overlayOpacity: num('Overlay opacity (0.1–1).'),
      grain: int('Analog film grain strength (0–100).', { minimum: 0, maximum: 100 }),
      charset: str('ASCII character ramp (e.g. " .:o0").'),
      name: str('save-preset: name for the new Brand Effect preset.'),
      subtitle: str('save-preset: optional subtitle.'),
      place: bool('render: also place rendered PNG on the canvas.'),
      maxSide: int('render: max output side in px (default 2200).', { minimum: 128, maximum: 4096 }),
      imageSrc: str('export: image src used in the web snippet.'),
    }, ['action', 'id']),
    async run(s, args) {
      if (args.action === 'open') return s.effectOpen({ id: args.id, preset: args.preset })
      if (args.action === 'embed') return s.effectEmbed({ card: args.id })
      if (args.action === 'save-preset') return s.effectSavePreset({ card: args.id, name: args.name, subtitle: args.subtitle })
      if (args.action === 'render') {
        const res = await s.effectRender({ card: args.id, place: args.place, maxSide: args.maxSide })
        const content = [json(res)]
        if (res.image?.src) content.push(...await previews([res.image.src], 1))
        return content
      }
      if (args.action === 'export') return s.effectExport({ card: args.id, imageSrc: args.imageSrc })
      const { action: _action, id, board: _board, place: _p, maxSide: _m, imageSrc: _i, name: _n, subtitle: _s, ...params } = args
      return s.effectSet({ card: id, ...params })
    },
  },
  {
    name: 'node',
    description: 'A card: settings, connected texts, references, chain step, next cards, shown results and run history; for a Claude card its T3 thread and wired sources (CLI: node). images=true attaches the references and shown results as images.',
    annotations: readOnly,
    inputSchema: schema({ card: str('Card id.'), images: bool('Attach reference and result images (max. 8).') }, ['card']),
    async run(s, args) {
      const info = await s.node(args.card)
      const refs = (info.references ?? []).flatMap((ref) => ref.images)
      const content = [json({ ...info, files: { references: refs.map(assetPath).filter(Boolean), results: (info.images ?? []).map(assetPath).filter(Boolean) } })]
      if (args.images) content.push(...await previews([...refs, ...(info.images ?? [])], 8))
      return content
    },
  },
  {
    name: 'node_set', description: 'Change a card: prompt, mode, preset, palette, format, count, transparency, model/effort, memory, self-check (CLI: node set).',
    inputSchema: schema({
      card: str('Card id.'), ...CARD_SETTINGS,
      briefing: bool('false = end the card\'s „Briefing läuft“ status without generating (a run ends it by itself).'),
    }, ['card']),
    run: (s, args) => s.nodeSet({ card: args.card, ...settingsOf(args), ...(args.briefing === false ? { briefing: false } : {}) }),
  },
  {
    name: 'run', description: 'Run a generate card (upstream cards without results run first, or all upstream cards with chain=true) and wait for the images (CLI: run). Only when asked – uses the user\'s ChatGPT subscription.',
    inputSchema: schema({ card: str('Card id.'), place: bool('Also put the results on the canvas.'), chain: bool('Rerun all upstream generators first.'), ...WAIT }, ['card']),
    async run(s, args, ctx) {
      return runResult(await s.run({ card: args.card, place: args.place, chain: args.chain, wait: args.wait !== false, onProgress: ctx.progress, signal: ctx.signal }), args.preview)
    },
  },
  {
    name: 'run_status', description: 'State of a run started with wait=false: running (with progress), done (images), error (CLI: runs / run).', annotations: readOnly,
    inputSchema: schema({ runId: str('runId from run/generate/chain.'), tab: str('tab from the same result.'), preview: WAIT.preview }, ['runId']),
    async run(s, args) {
      const status = await s.runStatus(args)
      return runResult({ ...status, ...(status.images ? { files: status.images.map(assetPath).filter(Boolean) } : {}) }, args.preview)
    },
  },
  {
    name: 'runs', description: 'Generations running in the board\'s tab (CLI: runs).', annotations: readOnly,
    inputSchema: schema({}), run: (s) => s.cmd('runs'),
  },
  {
    name: 'place', description: 'Put the shown results of a card (or result n) on the canvas next to it (CLI: place).',
    inputSchema: schema({ card: str('Card id.'), index: int('Only result n (1-based).', { minimum: 1 }) }, ['card']),
    run: (s, args) => s.place(args),
  },
  {
    name: 'chain',
    description: 'Next step of a chain: a new card right of the card, fed with result `image` (default 1). mode develop = own prompt (runs only with run=true), variants = variations at once, refine = apply the change in `prompt` at once (CLI: chain).',
    inputSchema: schema({
      card: str('Card id.'), image: int('Result (1-based) to develop.', { minimum: 1 }), mode: oneOf(['develop', 'variants', 'refine'], 'Default develop.'),
      prompt: str('Prompt of the new card (refine: the change).'), run: bool('develop: start right away.'), place: bool('Put the results on the canvas.'), ...WAIT,
    }, ['card']),
    async run(s, args, ctx) {
      const result = await s.chain({ ...args, wait: args.wait !== false, onProgress: ctx.progress, signal: ctx.signal })
      return result.images ? runResult(result, args.preview) : [json(result)]
    },
  },

  // Brand kit
  {
    name: 'brand', description: 'The board\'s brand kit: description, palettes, presets, type roles, logos/references and tastes (CLI: brand show).', annotations: readOnly,
    inputSchema: schema({ kit: str('Kit name (default: the board\'s kit).') }), run: (s, args) => s.brandShow(args.kit),
  },
  {
    name: 'brand_tokens', description: 'Design tokens of the kit as CSS custom properties, e.g. for the website (CLI: brand tokens).', annotations: readOnly,
    inputSchema: schema({ kit: str('Kit name.') }), run: (s, args) => s.brandTokens(args.kit),
  },
  {
    name: 'brand_use', description: 'Switch the board to another brand kit (CLI: brand use).',
    inputSchema: schema({ kit: str('Kit name.') }, ['kit']), run: (s, args) => s.brandUse(args.kit),
  },
  {
    name: 'brand_describe', description: 'Set the brand context that generation prompts get with a preset/palette (CLI: brand describe).',
    inputSchema: schema({ text: str('Brand brief.'), kit: str('Kit name.') }, ['text']), run: (s, args) => s.brandDescribe(args.text, args.kit),
  },
  {
    name: 'brand_brain',
    description: 'Read or update the structured Brand Brain: name, description, identity, motifs, exportTarget (e.g. ~/Developer/my-site/brand-kit), plus lists saved effectPresets & HTML blocks (CLI: brand brain).',
    inputSchema: schema({
      kit: str('Kit name.'),
      name: str('Brand name.'),
      description: str('Short brand summary.'),
      identity: { type: 'object', description: 'Patch identity fields (positioning, audience, voice, offers[], ideas[]).' },
      motifs: { type: 'object', description: 'Patch motif fields (principle, family[], signatures[], avoid).' },
      exportTarget: str('Optional local repo sync folder (e.g. "~/Developer/my-site/brand-kit"). Empty string clears it.'),
    }),
    run: (s, args) => s.brandBrain(args),
  },
  {
    name: 'brand_division',
    description: 'Manage Brand Brain divisions / sub-brands (e.g. a navy consulting line vs. an orange premium line): list, add, update, rm (CLI: brand division).',
    inputSchema: schema({
      action: oneOf(['list', 'add', 'update', 'rm'], 'Default list.'),
      id: str('Division id (required for update/rm, optional for add).'),
      name: str('Division name.'),
      subtitle: str('Short subtitle.'),
      accent: str('Signature accent hex (#RRGGBB).'),
      palette: str('Linked palette id.'),
      preset: str('Linked preset id.'),
      mood: str('Visual mood description.'),
      whenToUse: str('When to apply this division.'),
      kit: str('Kit name.'),
    }),
    run: (s, args) => s.brandDivision(args),
  },
  {
    name: 'brand_export',
    description: 'Export the full design-system handoff bundle (tokens.css, BRAND.md, brand.json, assets/, blocks/, effects/) to exports/<kit>-kit/ and optionally sync straight into a local project folder like ~/Developer/my-site/brand-kit (CLI: brand export [--to <dir>]).',
    inputSchema: schema({ kit: str('Kit name.'), target: str('Optional override sync directory inside ~/Developer/ or exports/.') }),
    run: (s, args) => s.brandExport({ kit: args.kit, target: args.target }),
  },
  {
    name: 'brand_palette', description: 'Palettes of the kit: add (name + colours "#hex" or "#hex:Name"), rm (id) or place (id → swatch frame on the canvas) (CLI: brand palette).',
    inputSchema: schema({
      action: oneOf(['add', 'rm', 'place'], 'What to do.'), name: str('add: palette name.'), colors: strings('add: "#0F172A:Tinte" …'),
      id: str('rm/place: palette id.'), x: num('place: x.'), y: num('place: y.'), kit: str('Kit name.'),
    }, ['action']),
    run(s, args) {
      if (args.action === 'add') return s.paletteAdd(args)
      if (args.action === 'rm') return s.paletteRm(args)
      return s.palettePlace(args)
    },
  },
  {
    name: 'brand_preset', description: 'Generation presets of the kit: add (style prompt, palette, format, output, transparency, reference images) or rm (CLI: brand preset).',
    inputSchema: schema({
      action: oneOf(['add', 'rm'], 'What to do.'), name: str('add: preset name.'), prompt: str('add: style description.'),
      palette: str('add: palette id.'), aspect: CARD_SETTINGS.aspect, mode: CARD_SETTINGS.mode, transparent: CARD_SETTINGS.transparent,
      refs: strings('add: reference images (files or /assets/ URLs).'), id: str('rm: preset id.'), kit: str('Kit name.'),
    }, ['action']),
    run: (s, args) => args.action === 'add' ? s.presetAdd(args) : s.presetRm(args),
  },
  {
    name: 'brand_asset', description: 'Logos and curated reference images of the kit: add (files/asset URLs, role logo|reference, optional note/tags/division), update (annotate existing asset with note/tags/division) or rm (CLI: brand asset).',
    inputSchema: schema({
      action: oneOf(['add', 'update', 'rm'], 'What to do.'), refs: strings('add: files or /assets/ URLs.'), role: oneOf(['logo', 'reference'], 'Role (default reference).'),
      id: str('update/rm: asset id.'), name: str('update: display name.'),
      note: str('add/update: 1-line note explaining why this reference/asset matters.'),
      tags: strings('add/update: tags (e.g. ["dither", "footer", "motion-blur"]).'),
      division: str('add/update: division id (e.g. "premium").'),
      kit: str('Kit name.'),
    }, ['action']),
    run: (s, args) => args.action === 'add' ? s.assetAdd(args) : args.action === 'update' ? s.assetUpdate(args) : s.assetRm(args),
  },

  // Pinterest
  {
    name: 'inspiration',
    description: 'Pinterest boards synced into a frame (public boards, checked every 15 min): list (all: every Slate board), add (url), sync (all of the board or one id), pause/resume (id), relink (id + url: board renamed on Pinterest, frame and pins stay), boards (a user\'s public boards with recent pins, `user` or the owner of a connected board – shows which are connected), rm (id; canvas images stay), images (downloaded pins, newest first, with files – use their `src` as references) (CLI: inspiration).',
    inputSchema: schema({
      action: oneOf(['list', 'add', 'sync', 'pause', 'resume', 'relink', 'boards', 'rm', 'images'], 'Default list.'),
      url: str('add/relink: public Pinterest board URL.'), frame: str('add: frame name.'), user: str('boards: Pinterest user name or profile link.'),
      all: bool('list: sources of all Slate boards.'),
      every: int('add: check every n minutes.', { minimum: 5 }), id: str('sync/pause/resume/relink/rm: source id; images: only this source.'),
      limit: int('images: at most n (newest).', { minimum: 1 }), preview: bool('images: also return small previews of the first 6 (default false).'),
    }),
    async run(s, args) {
      if (args.action === 'add') return s.inspirationAdd(args)
      if (args.action === 'sync') return s.inspirationSync(args.id)
      if (args.action === 'rm') return s.inspirationRm(args.id)
      if (args.action === 'pause' || args.action === 'resume') return s.inspirationUpdate({ id: args.id, enabled: args.action === 'resume' })
      if (args.action === 'relink') return s.inspirationUpdate({ id: args.id, url: args.url })
      if (args.action === 'boards') return s.inspirationBoards(args.user)
      if (args.action === 'images') {
        const images = await s.inspirationImages({ source: args.id, limit: args.limit })
        return args.preview ? [json(images), ...await previews(images.map((image) => image.src), 6)] : images
      }
      return s.inspirationList({ all: args.all })
    },
  },
  {
    name: 'clipboard',
    description: 'Images the user copied on this Mac (kept 7 days, newest first; text is never recorded) – the „Bilder“ panel (CLI: clipboard). list: n, id, file (view it with Read), size. place: put items on the canvas. As references use "clip:<n>" in ref/generate refs. remove, clear, pause, resume.',
    inputSchema: schema({
      action: oneOf(['list', 'place', 'remove', 'clear', 'pause', 'resume'], 'Default list.'),
      items: { type: 'array', items: { type: 'string' }, description: 'place/remove: numbers from list (1 = newest) or ids.' },
      limit: int('list: at most n (newest).', { minimum: 1 }), preview: bool('list: also return small previews of the first 6 (default false).'),
      w: int('place: width on the canvas.', { minimum: 8 }), frame: str('place: frame name or id.'), x: num('place: x.'), y: num('place: y.'),
    }),
    async run(s, args) {
      if (args.action === 'place') return s.clipboardPlace({ items: args.items ?? [], ...placeArgs(args), w: args.w })
      if (args.action === 'remove') return s.clipboardRm(args.items ?? [])
      if (args.action === 'clear') return s.clipboardClear()
      if (args.action === 'pause' || args.action === 'resume') return s.clipboardWatch(args.action === 'resume')
      const list = await s.clipboardList({ limit: args.limit })
      return args.preview ? [json(list), ...await previews(list.images.map((image) => image.file), 6)] : list
    },
  },
]

// ── JSON-RPC over stdio ──────────────────────────────────────────────────────
const calls = new Map()
/** Who is using Slate, for the board history: from the MCP client's name. */
let clientName = 'Agent'
function agentLabel(name) {
  if (typeof name !== 'string' || !name) return 'Agent'
  if (/claude/i.test(name)) return 'Claude'
  if (/codex/i.test(name)) return 'Codex'
  return name.slice(0, 40)
}
const send = (message) => process.stdout.write(`${JSON.stringify(message)}\n`)
const reply = (id, result) => send({ jsonrpc: '2.0', id, result })
const replyError = (id, code, message) => send({ jsonrpc: '2.0', id, error: { code, message } })

async function callTool(id, params) {
  const tool = TOOLS.find((entry) => entry.name === params?.name)
  if (!tool) return { content: [json(`Unbekanntes Werkzeug „${params?.name}“.`)], isError: true }
  const args = params.arguments ?? {}
  const missing = (tool.inputSchema.required ?? []).filter((key) => args[key] === undefined || args[key] === '')
  if (missing.length) return { content: [json(`Fehlt: ${missing.join(', ')}`)], isError: true }
  const abort = new AbortController()
  calls.set(id, abort)
  const token = params._meta?.progressToken
  let step = 0
  const ctx = {
    signal: abort.signal,
    progress: (message) => {
      if (token !== undefined) send({ jsonrpc: '2.0', method: 'notifications/progress', params: { progressToken: token, progress: ++step, message } })
    },
  }
  try {
    const slate = createSlate({
      board: args.board || DEFAULT_BOARD, headless, autoStart: true, log, agent: () => clientName,
      ensureTab: async (board) => { await headless.agentTab(board) },
    })
    const result = await tool.run(slate, args, ctx)
    // Tools return either MCP content blocks (text + images) or plain data (objects, lists) as JSON.
    // Canvas shapes also have `type: 'image'`, so blocks are recognised by their exact fields.
    const isBlock = (block) => block?.type === 'text' ? typeof block.text === 'string'
      : block?.type === 'image' && typeof block.data === 'string' && typeof block.mimeType === 'string'
    const blocks = Array.isArray(result) && result.length > 0 && result.every(isBlock)
    return { content: blocks ? result : [json(result ?? { ok: true })] }
  } catch (error) {
    if (!(error instanceof SlateError)) log(error?.stack ?? String(error))
    return { content: [json(error instanceof Error ? error.message : String(error))], isError: true }
  } finally {
    calls.delete(id)
  }
}

async function handle(message) {
  if (Array.isArray(message)) return void Promise.all(message.map(handle))
  if (!message || typeof message !== 'object' || typeof message.method !== 'string') return
  const { id, method, params } = message
  if (id === undefined || id === null) {
    if (method === 'notifications/cancelled') calls.get(params?.requestId)?.abort()
    return
  }
  try {
    switch (method) {
      case 'initialize':
        clientName = agentLabel(params?.clientInfo?.name)
        return reply(id, {
          protocolVersion: PROTOCOLS.includes(params?.protocolVersion) ? params.protocolVersion : PROTOCOLS[0],
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: 'slate', title: 'Slate', version: VERSION },
          instructions: INSTRUCTIONS,
        })
      case 'ping':
        return reply(id, {})
      case 'tools/list':
        return reply(id, { tools: TOOLS.map(({ run: _run, ...tool }) => tool) })
      case 'tools/call':
        return reply(id, await callTool(id, params))
      default:
        return replyError(id, -32601, `Method not found: ${method}`)
    }
  } catch (error) {
    replyError(id, -32603, error instanceof Error ? error.message : String(error))
  }
}

const lines = createInterface({ input: process.stdin })
lines.on('line', (line) => {
  if (!line.trim()) return
  let message
  try {
    message = JSON.parse(line)
  } catch {
    return send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })
  }
  void handle(message)
})

let closing = false
async function shutdown() {
  if (closing) return
  closing = true
  await headless.close()
  process.exit(0)
}
lines.on('close', shutdown)
process.on('SIGTERM', shutdown)
process.on('SIGINT', shutdown)
log(`ready (Slate ${BASE}, board ${DEFAULT_BOARD})`)
