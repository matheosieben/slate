# Slate – project instructions

Slate is a local, agent-first design canvas (a personal alternative to Figma, Paper and the
Higgsfield canvas), built on **tldraw 5.7** with Vite 8 + React 19 + TypeScript. Runs only locally:
`npm run dev` → http://127.0.0.1:7400 (strictPort). The launcher (`npm run open`, Slate.app, MCP
autostart) runs `npm run app` instead: same dev server with production React (much faster canvas;
code edits reload the page instead of hot-swapping); `SLATE_DEV=1` makes it use `npm run dev`. The launcher (`npm run open`, Slate.app, MCP
autostart) runs `npm run app` instead: same dev server with production React (much faster canvas;
code edits reload the page instead of hot-swapping); `SLATE_DEV=1` makes it use `npm run dev`.

If `CLAUDE.local.md` exists (gitignored), read it too: it holds the user's private project context.

## Why Slate exists
Slate is the workspace to develop a business (e.g. a consulting brand) end to end: idea, content,
branding, visuals, website. The brand only fixes **content** (name, offer, audience); the visual
identity is **open** and explored in Slate (references, tastes, generated motifs) – never assume a
fixed motif, palette or crest. Brand specifics live in the board's Brand Brain (MCP `brand` / `overview`).

## Agent-first principle
Every capability must be usable by agents as well as by hand: canvas state readable as structured
data, every UI action also available as a bridge command, agents can "see" via screenshots.
The bridge is exposed as the **Slate MCP server** (stdio, like Paper's MCP) so Claude Code /
Codex get native Slate tools instead of shelling out to the CLI; new capabilities go into
`src/bridge/commands.ts` → `bin/lib/client.mjs` → CLI (`bin/slate.mjs`) and MCP (`bin/slate-mcp.mjs`). tldraw's in-canvas agent starter
kit and API-based chat SDKs are NOT used – they need paid model API keys; agents run in T3 Code on
the user's subscriptions.

UI spec of the Figma-style overhaul: `docs/figma-ui.md`. Usage/API/CLI: `README.md`.
Taste extraction (brand DNA → fixed Brand-Guidelines card): `docs/taste-guidelines.md`.

## Conventions
- UI strings **German**, code comments **English**, exact-pinned dependencies, modular files.
- Verify tldraw APIs against the **installed** types in `node_modules/tldraw` / `@tldraw/*`
  (v5 differs from older docs and from tldraw's main branch).
- Fonts: only **Geist / Geist Serif / Geist Mono** (from the `geist` npm package); the one exception,
  at the user's request, is the notepad (notes text in tldraw's Shantell Sans, `src/notes/notes.css`). Theme is dark by
  default (Figma dark: canvas `#1E1E1E`, panel `#2C2C2C`, accent `#0D99FF`).
- Image generation **only via the user's subscriptions**: PNGs via `codex exec` (ChatGPT login, built-in
  image tool), SVGs via `claude -p` (Claude login) or Codex – never the paid OpenAI/Anthropic APIs, never ask
  for API keys. `server/generateAgents.ts` strips API keys from both CLIs on purpose.
- Do not hide/alter the tldraw license badge (local dev use needs no license).
- `?capture=1` must hide ALL UI (used by `slate shot --real`).
- `boards/`, `assets/`, `brands/`, `inspiration/`, `clipboard/`, `exports/`, `.screenshots/` are user content /
  artefacts – gitignored, never delete `boards/brand.json`, `brands/brand.json` or `assets/brand/`. Use throwaway boards (e.g. `x-test`) for
  tests and delete them afterwards.

## Working with the canvas (agents)
- **MCP server `slate`** (`bin/slate-mcp.mjs`, set up for Claude Code in this project (and
  any project that designs with Slate), and globally for Codex): native tools mirroring the CLI 1:1 (`list`, `shot` returns
  the image, `add_*`, `node`, `node_set`, `run`, `chain`, `remove_background`, `brand*`, `extract_palette`,
  `inspiration`, `clipboard` …), each with optional `board`. Prefer it over shelling out. Without an open tab it
  uses an invisible headless tab (`?agent=1`) – it never opens the user's browser. Generate only
  when asked (ChatGPT subscription, minutes per run); `transparent: true` = cut-out motif.
- **Agent-Karte** (`agent` card, `src/agent/`; „Erst besprechen“ on a generate card opens one):
  a T3 thread with a model + effort picked like in T3 (Claude Opus/Sonnet; Codex GPT-6.2 Sol/Astra;
  Antigravity Gemini 4 Neon – list in `shared/agents.ts`), also in the chat panel; `add_node` takes `model`/`effort`.
  Its messages start with `[Slate] Agent-Karte <id> …` lines (older threads use `Claude-Karte`)
  naming the wired cards (ids, prompt, reference/result file paths, settings, brand data). Look at
  the references, ask, propose prompt/preset/palette – generate only after the user's OK, then
  `node_set` + `run` on that card. Older generate cards may still show „Briefing läuft“ (side-panel
  briefing; a run or `node_set briefing:false` ends it).
- **Taste 2 · Marken-DNA → Guidelines** (spec `docs/taste-guidelines.md`, skill `slate-taste`): MCP `taste` /
  CLI `taste new|work|check|place|kit|read|list`. `new --ref … --purpose marke[,website] --motif …` creates
  `assets/<board>/taste/<slug>/taste.json` (+ `marks/`, `pages/`; format `shared/tasteGuide.ts`, example
  `vendor/taste-guidelines/example/taste.json`) and the notepad „Marke · Inhalt“ (our content) if missing.
  The fixed template `vendor/taste-guidelines/` (frame after Reserve's „Basic Brand Guidelines“, CC BY 4.0,
  credit in every footer) renders all pages; `check`/`place` rebuild a self-contained `index.html`
  (`?page=05` = one page, CSP: loads only from Slate). `check` renders every page headless (screenshots in
  `.screenshots/taste/<board>-<slug>/`). `place` = frame „Guidelines · <Titel>“, one 1600×900 HTML layer
  per page (`meta.taste = {slug, page, v: 2}`). `work` = area „Werkstatt · <Titel>“ with generate cards
  (`meta.tasteWork`) for marks (SVG) and key visuals (PNG) – run only after the user's OK. `kit` = palette
  with roles, type roles, marks as logos, preset „Bildwelt · <Titel>“. Only Geist fonts; `{{…}}` marks
  placeholders. Old free taste canvases (version 1, `vendor/extract-taste/`) stay readable; new ones only
  with `--source`/`--format canvas`. UI: „Taste“ under selected images and in the images panel opens an
  agent card wired to them with the slate-taste brief (user sends); agents: `taste open <ids…>`.
- **Skills** (in `skills/`, symlinked into `~/.claude/skills` and `~/.codex/skills`): `slate-taste`
  (references → brand DNA → Guidelines card) and `slate-design` (design in code: website
  concepts, brand guidelines, logos/icons as SVG). Edit them here, not in the symlinked folders.
- **Design in code**:
  - **Standalone SVGs** (logos, icons, monograms, marks): write a pure `.svg` file (transparent
    background, single solid color by default, crisp `<path>` outlines, NO presentation card, NO
    header/footer/captions/preview strips) and place it via **`add_image`** so it acts like a real
    canvas image („Als Logo“, „Ins Marken-Kit“, recolorable in the Design Inspector & `color`,
    direct SVG export).
  - **HTML pages & layouts**: `add_html` takes a file or inline `html`, with optional `size`
    (desktop/tablet/mobile/slide/a4/square/icon). Iterate with `html_write` or `html write <id> <file|->`.
    Use `/fonts/geist.css` and `/api/brands/<kit>/tokens.css` in HTML documents.
- **Generieren-Karte – Modell, Gedächtnis, Verlauf**: each card picks image generator (GPT Image via Codex or
  Nano Banana 3 via Antigravity) + model + effort per output (defaults in `shared/pipeline.ts`: PNG = GPT-6.2 Astra
  medium briefing Codex' image tool, Nano Banana 3 = Gemini 4 Neon medium briefing Antigravity's `image-generator`,
  SVG = Claude Opus 5.5 medium). „Gedächtnis“ (`memory`, default on) continues the card's agent session
  (Codex `exec resume` / Antigravity `agy --resume` / Claude `--resume`, workspaces in `$TMPDIR/slate-generate/`), so a short follow-up
  prompt refines the last result. „Selbstkontrolle“ (`selfCheck`, PNG) lets the agent check and regenerate once.
  The brief Codex actually sent to the image tool is read from its session rollout and stored in the sidecar
  (`brief`). MCP `add_node`/`node_set`/`generate` take `model`, `effort`, `memory`, `selfCheck`.
- **Verlauf** (`src/history/`, `server/history.ts`, MCP `history` / CLI `history`): per board, newest first –
  generate runs (sidecars `gen-*.json` with prompt, model, brief), taste folders, and agent work via MCP/CLI
  (logged by the bridge into `assets/<board>/.history.jsonl`, labelled by the MCP client's name or `SLATE_AGENT`).
  Left sidebar icons can be hidden via right-click or Slate-Menü → „Seitenleiste anpassen“ (browser storage).
- **Kettenläufe**: CLI `run <karte> --chain` bzw. MCP `run` mit `chain: true` startet alle
  Vorgänger zuerst. `node` meldet `stale`, wenn ein direkter Vorgänger neu generiert hat.
- CLI: `npm run slate -- help` (add frame/rect/ellipse/note/text/image/html, list, shot,
  shot --real, export, update, color, rm, cutout; generate/node/ref/connect/run/runs/place/chain for
  the generate card; brand … for the brand kit; inspiration … for Pinterest; clipboard … for
  copied images). Commands run in the
  open browser tab of the board; the CLI opens one if needed (`--headless`: invisible tab instead).
  `brand`, `inspiration`, `board` and `clipboard list/rm/clear/pause/resume` work without a tab.
- **Boards verwalten**: MCP `board_manage` / CLI `board info|rename|copy|rm|restore|purge` (trash in
  `.trash/boards/`). Delete/purge only when the user asks; never target `brand` (protected, 403).
- **Bereiche** (`src/areas/`): working areas = top-level frames with `meta.area`; shapes created inside
  become children (`installAreaAdoption`, a before-create handler). Panel „Bereiche“, MCP `area` /
  CLI `area …`; place things in one with `frame: "<name>"`.
- **Notizblöcke** (`src/notes/`, in the document meta: main notepad + more in `meta.notepads`, each note
  has `pad`): panel „Notizen“ and Notizblock cards (`meta.pad`; outputs: Notizen → prompt, Bilder →
  references). MCP `notes` / CLI `notes …` with `pad` (id or name): read, add ideas as separate notes
  with the agent’s name in `by`; change or delete the user's notes only when asked. An agent card wired
  to a notepad card gets that notepad's notes as context.
- Threads Slate starts in T3 are titled „[Slate] …“ (`server/chat.ts`, no `--generate-title`).
- **Bildfarben extrahieren**: MCP `extract_palette` bzw. CLI `brand palette extract [image-id]`
  speichert die Palette im Kit des Boards und zeigt sie im sichtbaren Marken-Kit an.
- **„Bilder“ panel**: images the user copied (macOS clipboard history, `clipboard/`, 7 days) and
  all Pinterest pins. Agents: MCP `clipboard` / `inspiration action:images` or CLI `clipboard`,
  `inspiration images` (with file paths); `clip:n` (1 = newest) works wherever refs are accepted.
  Look at clipboard images only when the user asks – it is their private clipboard. In tests never
  read or show the real history: intercept `/api/clipboard*` (Playwright route or a proxy via
  `SLATE_URL`) and never write to the user's general pasteboard.
- Slate's chat panel continues T3 threads: messages sent from it may start with `[Slate]` lines
  (board link, selected layer names + ids, optional selection PNG, asset paths as local files) – use them with MCP/CLI. Never send test messages to
  the user's real threads; intercept `/api/chat/*` in tests instead.
- Seeing the canvas: `npm run slate -- shot <frame> --real -o out.png` (headless Chromium via
  playwright-core; `npx playwright-core install chromium-headless-shell` if missing).
- Start/stop for the user: `npm run open [-- board]`, `npm run stop`; macOS launcher
  `~/Applications/Slate.app` (local, not in the repo) calls `bin/slate-open.sh`. Log:
  `~/Library/Logs/slate-dev.log`. Check port 7400 before starting your own server; if the user's
  server is running, use it instead of starting a second one.

## Performance rules
- Canvas images resolve to downscaled copies (`resolveAssetSrc` in `src/assets.ts`, server
  `server/thumbs.ts`); small `<img>` previews in cards/panels use `thumbSrc(src, px)`.
- Reactive UI (`useValue`) must not return new objects/arrays per camera frame or per drag frame:
  return primitives, use `useStableValue` (`src/ui/useStableValue.ts`), or cache shared derived
  data as a `computed` per editor (e.g. `getEdges`). Follow the camera only in small leaf components.
- Never set CSS custom properties on the editor container per frame (inherited by every shape).
- External board changes are applied as a record diff (`applyDocument` in `src/sync.ts`), not by
  reloading the whole snapshot.

## Performance rules
- Canvas images resolve to downscaled copies (`resolveAssetSrc` in `src/assets.ts`, server
  `server/thumbs.ts`); small `<img>` previews in cards/panels use `thumbSrc(src, px)`.
- Reactive UI (`useValue`) must not return new objects/arrays per camera frame or per drag frame:
  return primitives, use `useStableValue` (`src/ui/useStableValue.ts`), or cache shared derived
  data as a `computed` per editor (e.g. `getEdges`). Follow the camera only in small leaf components.
- Never set CSS custom properties on the editor container per frame (inherited by every shape).
- External board changes are applied as a record diff (`applyDocument` in `src/sync.ts`), not by
  reloading the whole snapshot.

## Verification before reporting done
`npm run typecheck`, `npm run build`, then a headless Playwright check with screenshots you
actually look at (dark + light when UI changes), plus CLI regression for touched areas.

## Collaboration style (user preference)
The user writes German, often via dictation (expect transcription slips, e.g. "Geist Reef" = Geist
Serif). Larger, well-specified build tasks may be delegated to a GPT/Codex subagent to save
Claude usage; Claude writes the spec and reviews the result with screenshots.
