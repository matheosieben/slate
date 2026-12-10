#!/usr/bin/env node
// Slate CLI – lets an agent (or you) work on the open canvas from the terminal.
// Usage: npm run slate -- <command> [args] [--board brand]
// Every command lives in bin/lib/client.mjs, which the Slate MCP server (bin/slate-mcp.mjs) shares.
import { readFile } from 'node:fs/promises'
import { text as readText } from 'node:stream/consumers'
import { execFile } from 'node:child_process'
import { createSlate, NODE_SETTINGS, SlateError } from './lib/client.mjs'
import { BASE, DEFAULT_BOARD } from './lib/files.mjs'
import { Headless } from './lib/headless.mjs'

const HELP = `slate – work on the open Slate canvas

Canvas
  boards                          list boards
  history [--limit n] [--kind generate|taste|agent]
                                  board history: generations (prompt, model, the agent's actual brief), tastes, agent work
  board info                      boards with size, images, Pinterest sources, last change + the trash
  board rename <board> <new>      rename (images, brand-kit and Pinterest references move along; not "brand")
  board copy <board> <new>        duplicate with all images
  board rm <board>                delete into the trash (not "brand"; images used elsewhere stay)
  board restore <trash-id> [--as name]   restore from the trash
  board purge <trash-id>|--all    delete from the trash for good
  open [board]                    open a board in the browser
  status                          open tabs of the board (user tabs and invisible agent tabs)
  list                            shapes on the current page (id, type, frame, bounds, text)
  shot [targets...] [-o file]     PNG of frames/shapes (default: whole page)
       [--scale n] [--real]       --real: render the real page in headless Chromium (needed for html shapes)
  focus [targets...]              move the user's camera to frames/shapes
  add image <file...> [--w n]     upload + place images and standalone .svg files (logos, icons, marks)
  add note "text" [--color name|#hex]
  add text "text" [--font sans|serif|mono] [--size s|m|l|xl] [--w n] [--color name|#hex]
  add frame "name" [--w n --h n --fill #hex]
  add rect|ellipse [--w n --h n --fill #hex --stroke #hex --stroke-width n --radius n --opacity 0-1]
  add html <file> | --html "<html>…" [--size desktop|tablet|mobile|slide|a4|square|icon] [--w n --h n] [--title t]
                                  place HTML layouts/pages (use "add image" for standalone .svg logos/icons)
  html write <id> <file|->        replace HTML/SVG and reload the iframe
  taste new <slug> [--title t] [--ref image-id|file|url|clip:n]... [--purpose dna|marke,website] [--motif text] [--whole]
                                  extract visual DNA: default "dna" = compact 1-page Taste card; "marke[,website]" = full Guidelines
  taste list | read|place|kit <slug> [--x n --y n] [--kit name]
  taste check <slug> [--render off]   schema, files, contrast, renders every page (screenshots)
  taste work <slug> [--visuals 2-4]   Werkstatt area: SVG cards for wordmark/monogram/symbol + PNG cards for key visuals
  taste open <image-id...>        agent card wired to these images with the taste brief (user sends)
  update <id|name> [--x --y --w --h --text --name --title --color --fill --stroke --radius --opacity --rotation]
  color <#hex> [ids...]           apply a colour (fill / text / monochrome SVG colour) to shapes, default: the selection
  export <id|name> [--format png|svg --scale 1|2|3] [-o file]
  rm <id|name...>
  reload <id|name>                reload an html shape after its file changed
  cutout <imageId> [--tolerance 0-100] [--holes]
                                  remove a flat background locally (free); --holes also clears enclosed areas
  cutout <imageId> --ai [--place] cut out with GPT Image: new card with the image as reference, transparent on

Generate & Effect Studio (images via Codex / Antigravity, SVG via Claude / Codex, procedural effects local)
  generate "prompt" [--ref file|id|clip:n]... [--mode image|svg] [--division id] [--preset id] [--palette id]
           [--compare on|off] [--aspect square|landscape|portrait] [--n 1-4] [--transparent] [--place]
           [--model <id> --effort <level>] [--briefing-mode enhance|direct] [--selfCheck on|off]
                                  PNG: Codex / GPT Image (default gpt-6.2-astra, medium),
                                       Antigravity / Nano Banana 3 (--model gemini-4-neon | nano-banana-3),
                                       or both in parallel (--compare);
                                  SVG: Claude or Codex draws the vector code (visual PNG contact-sheet self-check on by default)
  add node generate|effect|prompt|agent|notes [--prompt text] [--division id] [--mode --preset --palette --compare --aspect --n --transparent] [--pad name]
                                   [--model claude-opus-5-5|gpt-6.2-sol|gemini-4-neon|… --effort low|medium|high|xhigh|max]
                                   [--project name|path --thread id]  (agent card: T3 folder or existing T3 thread)
                                   [--briefing-mode enhance|direct] [--memory on|off] [--selfCheck on|off]
  connect <fromId> <cardId> [--to-port prompt|refs|image] [--image n] [--role subject|style|composition|edit|texture]
                                  any image/text/prompt/generate/effect card → a card; --role tags a reference role
  disconnect <cardId> [--from id] remove connections into a card (all, or from one shape)
  ref <cardId> <file|url|id|clip:n...> [--role subject|style|composition|edit|texture]
                                  add images as references of a card (files are uploaded; clip:n = copied image n)
  node <cardId>                   settings, connected texts, references, results and history
  node set <cardId> [--prompt --mode --division --preset --palette --compare on|off --aspect --n --transparent on|off --briefing off]
                  [--model <id> --effort <level> --briefing-mode enhance|direct --memory on|off --selfCheck on|off]
                                  ('none' clears division/preset/palette)
  effect open <imageId|cardId> [--preset advisory-dither|executive-offset|editorial-ascii|executive-signal|print-duotone]
  effect set <cardId> [--preset --mode bayer|stipple|ascii|halftone|floyd|duotone --composite replace|overlay --mask full|edges|shadows|highlights --scale --threshold --contrast --fg --bg --transparentBg --motionBlur --offsetX --offsetY --grain --charset]
  effect render <cardId> [--place] [--maxSide 2200]   render full-res PNG into assets/<board>/
  effect export <cardId> [--image-src url]            print zero-dependency live HTML/Canvas web snippet
  adapt [ids...] [--note "..."] [--division id] [--ui] open Adaptieren (slate-adapt) or UI-Studie (--ui) agent card
  review [ids...] [--note "..."] [--division id]       open Creative-Director Review (slate-review) agent card
  run <cardId> [--place] [--chain] run a card or its whole chain
  runs                            generations running in the board's tab
  place <cardId> [--index n]      put the shown results (or result n) on the canvas
  chain <cardId> [--image n] [--mode develop|variants|refine] [--prompt text] [--run]
                                  next step of a chain: new card right of the card, fed with result n
                                  (default 1); variants/refine start right away, develop only with --run

Bereiche (working areas – big frames; what is created inside one belongs to it)
  area [list]                     areas left to right: id, name, bounds, shape count, notepads inside
  area add ["name"] [--ids a,b] [--x --y --w --h] [--notes]
                                  new area (around --ids, at x/y, or right of the others); --notes: own notepad
  area rename <area> "name"       area = id or name
  area mark <frame> [--off]       turn a top-level frame into an area (or back)
  area focus <area>               move the tab's view onto an area
  area tidy [area]                tidy one area (or the whole board)
  area rm <area> [--with-contents]  dissolve an area (contents stay unless --with-contents)
  tidy [area]                     tidy the whole board or one area (wired workflows, cards, images, drafts)
  To put things into an area: --frame "<area name>" on add …

Notepads (Notizen panel / Notizblock cards – stored in the board; main notepad + one per area/topic)
  notes [pad|all]                 the notepads + notes of one (default: the main one) with ids, author, image files
  notes add "text" [--ref file|url|clip:n|id]... [--by name] [--pad name]
                                  new note; --ref attaches images (canvas shapes that are no image are rendered)
  notes attach <noteId> <file|url|clip:n|id...>   attach images to a note
  notes set <noteId> "text" [--by name|none]       replace a note's text
  notes move <noteId> <pad>       move a note into another notepad
  notes fold|unfold <noteId>      collapse a note to its first line / open it again
  notes rm <noteId>               delete a note
  notes card [pad]                show the notepad's card (or put one on the canvas) – to wire it to cards
  notes generate <noteId> [--card id]   note → generation: text as prompt, images as references
  notes pad new "name" | rename <pad> "name" | rm <pad>   manage notepads (rm deletes its notes and cards)

Brand Brain & kit (brands/<kit>.json – default: the board's kit)
  brand [show]                    the whole kit & Brand Brain as JSON
  brand brain [--name --description]   read/update Brand Brain fields
  brand division [list] | add "name" --accent #hex [--subtitle --palette --mood --when] | update <id> … | rm <id>
  brand tokens                    CSS custom properties (for the website)
  brand export                    export tokens.css, BRAND.md, brand.json & assets into exports/<kit>-kit/
  brand use <kit>                 switch the board to another kit
  brand describe "text"           brand context added to generation prompts
  brand palette extract [image-id]   extract a palette from an image (default: selection)
  brand palette add "name" <#hex[:name]...>   brand palette rm|place <id>
  brand preset add "name" [--prompt text --palette id --aspect --mode --transparent --ref url...]   brand preset rm <id>
  brand asset add <file|url...> [--role logo|reference --note "..." --tags a,b --division id]
  brand asset update <id> [--name --role --note --tags --division]   brand asset rm <id>

Pinterest (public boards → a frame on the board; checked every 15 min while Slate runs)
  inspiration [list] [--all]      connected Pinterest boards (of this board / all) with counts and last sync
  inspiration add <board-url> [--frame name] [--every minutes]
  inspiration sync [id]           sync now (all of this board, or one source)
  inspiration pause|resume <id>   stop / restart the automatic sync
  inspiration relink <id> <url>   new address for a board (renamed on Pinterest); frame and pins stay
  inspiration boards [user]       a user's public boards with recent pins (default: owner of a connected board)
  inspiration rm <id>             stop syncing (images stay on the canvas)
  inspiration images [--source id] [--limit n]   downloaded pins (newest first) with their files

Clipboard (images copied on this Mac, kept 7 days – the „Bilder“ panel)
  clipboard [list] [--limit n]    copied images, newest first: n (for clip:n), id, file, size
  clipboard place <n|id...> [--w n --frame --x --y]   put copied images on the canvas
  clipboard rm <n|id...>          remove from the list      clipboard clear   empty the list
  clipboard pause|resume          stop / restart watching the clipboard

  Common: --board <name> (default $SLATE_BOARD or "brand"), --kit <name>, --frame <name|id>, --x --y
          --headless: without an open tab, use an invisible browser tab instead of opening your browser
  Targets/ids: shape id ("shape:abc" or "abc") or a frame name.
  Agents: the same commands exist as native tools in the Slate MCP server (bin/slate-mcp.mjs).`

const BOOLEAN_FLAGS = new Set(['chain', 'real', 'help', 'place', 'run', 'headless', 'ai', 'holes', 'all', 'with-contents', 'off', 'notes', 'whole', 'ui'])
const REPEATABLE = new Set(['ref'])
/** Flags that are booleans for some commands but take on/off for `node set`. */
const SWITCHES = new Set(['transparent', 'briefing', 'memory', 'selfCheck', 'compare', 'invert', 'transparentBg'])

function parseArgs(argv) {
  const pos = []
  const opts = {}
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a.startsWith('--')) {
      const key = a.slice(2)
      const next = argv[i + 1]
      if (SWITCHES.has(key)) {
        if (next === 'on' || next === 'off' || next === 'true' || next === 'false') (opts[key] = next === 'on' || next === 'true'), i++
        else opts[key] = true
      } else if (BOOLEAN_FLAGS.has(key) || next === undefined || /^-[a-z-]/i.test(next)) opts[key] = true
      else if (REPEATABLE.has(key)) (opts[key] = [...(opts[key] ?? []), next]), i++
      else (opts[key] = next), i++
    } else if (a === '-o') opts.o = argv[++i]
    else if (a === '-b') opts.board = argv[++i]
    else pos.push(a)
  }
  return { pos, opts }
}

const { pos, opts } = parseArgs(process.argv.slice(2))
const board = opts.board ?? DEFAULT_BOARD
// Launches Chromium only when used (shot --real, --headless).
const headless = new Headless({ idleMs: 0, handoffMs: 0 })
const useHeadless = opts.headless || process.env.SLATE_HEADLESS === '1'

const slate = createSlate({
  board,
  agent: process.env.SLATE_AGENT || 'CLI',
  log: (msg) => console.error(`slate: ${msg}`),
  headless,
  ensureTab: async (name) => {
    if (useHeadless) return void (await headless.agentTab(name))
    // No tab open → open one in the user's browser; the client retries for a while.
    const url = `${BASE}/?board=${encodeURIComponent(name)}`
    console.error(`slate: opening ${url} …`)
    execFile('open', [url])
  },
})

const print = (value) => console.log(JSON.stringify(value, null, 2))
const line = (value) => console.log(JSON.stringify(value))
const pick = (keys) => Object.fromEntries(keys.filter((k) => opts[k] !== undefined).map((k) => [k, opts[k]]))
const placement = () => pick(['frame', 'x', 'y'])
const progress = (text) => console.error(`slate: ${text}`)
/** Caveats of a finished run (e.g. not transparent) go to stderr, so stdout stays parseable. */
const warned = (result) => { for (const warning of result.warnings ?? []) console.error(`slate: Hinweis: ${warning}`); return result }

async function brand(sub, rest) {
  const [action, ...args] = rest
  const kit = typeof opts.kit === 'string' ? opts.kit : undefined
  switch (sub) {
    case undefined:
    case 'show':
      return print(await slate.brandShow(kit))
    case 'tokens':
      return process.stdout.write(await slate.brandTokens(kit))
    case 'export':
      return print(await slate.brandExport({ kit, target: opts.to }))
    case 'brain':
      return print(await slate.brandBrain({ kit, ...pick(['name', 'description']), exportTarget: opts['export-target'] }))
    case 'division':
      if (!action || action === 'list') return print(await slate.brandDivision({ action: 'list', kit }))
      if (action === 'add') return print(await slate.brandDivision({ action: 'add', name: args.join(' '), ...pick(['id', 'subtitle', 'accent', 'palette', 'preset', 'mood']), whenToUse: opts.when, kit }))
      if (action === 'update') return print(await slate.brandDivision({ action: 'update', id: args[0], ...pick(['name', 'subtitle', 'accent', 'palette', 'preset', 'mood']), whenToUse: opts.when, kit }))
      if (action === 'rm') return print(await slate.brandDivision({ action: 'rm', id: args[0], kit }))
      throw new SlateError('brand division list|add|update|rm …')
    case 'use':
      return print(await slate.brandUse(action))
    case 'describe':
      return print(await slate.brandDescribe(rest.join(' '), kit))
    case 'palette':
      if (action === 'extract') return print(await slate.paletteExtract({ id: args[0] }))
      if (action === 'add') return print(await slate.paletteAdd({ name: args[0], colors: args.slice(1), kit }))
      if (action === 'rm') return print(await slate.paletteRm({ id: args[0], kit }))
      if (action === 'place') return print(await slate.palettePlace({ id: args[0], ...pick(['x', 'y']) }))
      throw new SlateError('brand palette add|rm|place|extract …')
    case 'preset':
      if (action === 'add') {
        return print(await slate.presetAdd({ name: args.join(' '), ...pick(['prompt', 'palette', 'aspect', 'mode', 'transparent']), refs: opts.ref ?? [], kit }))
      }
      if (action === 'rm') return print(await slate.presetRm({ id: args[0], kit }))
      throw new SlateError('brand preset add|rm …')
    case 'asset':
      if (action === 'add') return print(await slate.assetAdd({ refs: args, ...pick(['role', 'note', 'tags', 'division']), kit }))
      if (action === 'update') return print(await slate.assetUpdate({ id: args[0], ...pick(['name', 'role', 'note', 'tags', 'division']), kit }))
      if (action === 'rm') return print(await slate.assetRm({ id: args[0], kit }))
      throw new SlateError('brand asset add|update|rm …')
    default:
      throw new SlateError(`Unknown brand command "${sub}" – see slate help`)
  }
}

async function inspiration(sub, rest) {
  switch (sub) {
    case undefined:
    case 'list':
      return print(await slate.inspirationList({ all: opts.all }))
    case 'pause':
    case 'resume':
      return print(await slate.inspirationUpdate({ id: rest[0], enabled: sub === 'resume' }))
    case 'relink':
      return print(await slate.inspirationUpdate({ id: rest[0], url: rest[1] }))
    case 'boards':
      return print(await slate.inspirationBoards(rest[0]))
    case 'add':
      return print(await slate.inspirationAdd({ url: rest[0], frame: opts.frame, every: opts.every }))
    case 'sync':
      return print(await slate.inspirationSync(rest[0]))
    case 'rm':
      return print(await slate.inspirationRm(rest[0]))
    case 'images':
      return print(await slate.inspirationImages({ source: opts.source, limit: opts.limit }))
    default:
      throw new SlateError(`Unknown inspiration command "${sub}" – see slate help`)
  }
}

async function clipboard(sub, rest) {
  switch (sub) {
    case undefined:
    case 'list':
      return print(await slate.clipboardList({ limit: opts.limit }))
    case 'place':
      for (const created of await slate.clipboardPlace({ items: rest, ...placement(), ...pick(['w']) })) line(created)
      return
    case 'rm':
      return print(await slate.clipboardRm(rest))
    case 'clear':
      return print(await slate.clipboardClear())
    case 'pause':
    case 'resume':
      return print(await slate.clipboardWatch(sub === 'resume'))
    default:
      throw new SlateError(`Unknown clipboard command "${sub}" – see slate help`)
  }
}

async function main() {
  const [command, sub, ...rest] = pos
  switch (command) {
    case undefined:
    case 'help':
      return console.log(HELP)
    case 'taste':
      return print(await slate.taste({ action: sub, slug: rest[0], ids: sub === 'open' ? rest : undefined, refs: opts.ref,
        ...pick(['title', 'source', 'x', 'y', 'kit', 'purpose', 'motif', 'whole', 'format', 'render', 'visuals']) }))
    case 'overview':
      return print(await slate.overview())
    case 'chain-build': {
      const refs = (opts.ref ?? []).map((entry) => {
        const match = /^(.*):(auto|subject|style|composition|edit|texture)$/.exec(String(entry))
        return match ? { id: match[1], role: match[2] } : { id: String(entry) }
      })
      return print(await slate.productionChain({
        references: refs,
        prompt: opts.prompt ?? [sub, ...rest].filter(Boolean).join(' '),
        ...pick(['division', 'preset', 'palette', 'mode', 'aspect', 'compare', 'x', 'y']),
        effectPreset: opts.effect,
      }))
    }
    case 'adapt':
      return print(await slate.adapt({ ids: [sub, ...rest].filter(Boolean), note: opts.note, division: opts.division, mode: opts.ui ? 'ui-study' : 'adapt' }))
    case 'review':
      return print(await slate.review({ ids: [sub, ...rest].filter(Boolean), references: opts.ref ?? [], note: opts.note, division: opts.division }))
    case 'effect':
      if (sub === 'open') return print(await slate.effectOpen({ id: rest[0], preset: opts.preset }))
      if (sub === 'render') return print(await slate.effectRender({ card: rest[0], place: Boolean(opts.place), maxSide: opts.maxSide ? Number(opts.maxSide) : undefined }))
      if (sub === 'embed') return print(await slate.effectEmbed({ card: rest[0] }))
      if (sub === 'save-preset') return print(await slate.effectSavePreset({ card: rest[0], name: rest.slice(1).join(' ') || opts.name, subtitle: opts.subtitle }))
      if (sub === 'export') return process.stdout.write((await slate.effectExport({ card: rest[0], imageSrc: opts['image-src'] })).html)
      if (sub === 'set') {
        const numKeys = ['scale', 'threshold', 'contrast', 'gradeStrength', 'motionBlur', 'motionAngle', 'offsetX', 'offsetY', 'scatter', 'overlayOpacity', 'grain']
        const nums = Object.fromEntries(numKeys.filter((k) => opts[k] !== undefined).map((k) => [k, Number(opts[k])]))
        return print(await slate.effectSet({ card: rest[0], ...pick(['preset', 'mode', 'composite', 'mask', 'grade', 'fg', 'bg', 'charset', 'invert', 'transparentBg']), ...nums }))
      }
      throw new SlateError('effect open <id> [--preset] | set <cardId> [--preset --mode --grade …] | render <cardId> [--place] | embed <cardId> | save-preset <cardId> <name> | export <cardId>')
    case 'html':
      if (sub !== 'write' || !rest[0] || !rest[1]) throw new SlateError('html write <id> <datei|->')
      return print(await slate.htmlWrite({ id: rest[0], html: rest[1] === '-' ? await readText(process.stdin) : await readFile(rest[1], 'utf8') }))
    case 'boards':
      return print(await slate.boards())
    case 'history':
      return print(await slate.history({ limit: opts.limit, kind: opts.kind }))
    case 'board':
      switch (sub) {
        case undefined:
        case 'info': return print(await slate.boardInfo())
        case 'rename': return print(await slate.boardRename(rest[0], rest[1]))
        case 'copy': return print(await slate.boardDuplicate(rest[0], rest[1]))
        case 'rm': return print(await slate.boardDelete(rest[0]))
        case 'restore': return print(await slate.boardRestore(rest[0], opts.as))
        case 'purge': return print(await slate.boardPurge(opts.all ? 'all' : rest[0]))
        default: throw new SlateError(`Unbekannt: board ${sub}. Siehe: slate help`)
      }
    case 'open':
      execFile('open', [`${BASE}/?board=${encodeURIComponent(sub ?? board)}`])
      return
    case 'status':
      return line(await slate.status())
    case 'list':
      return print(await slate.list())
    case 'shot': {
      const shot = await slate.shot({ targets: [sub, ...rest].filter(Boolean), out: opts.o, real: Boolean(opts.real), ...pick(['scale', 'padding', 'maxSide']) })
      return console.log(shot.path)
    }
    case 'export':
      return console.log((await slate.export({ id: sub, ...pick(['format', 'scale']), out: opts.o })).path)
    case 'focus':
      await slate.focus([sub, ...rest].filter(Boolean))
      return
    case 'tidy':
      return print(await slate.tidy({ area: [sub, ...rest].filter(Boolean).join(' ') || undefined }))
    case 'connect':
      return line(await slate.connect({ from: sub, to: rest[0], fromPort: opts['from-port'], toPort: opts['to-port'], ...pick(['image', 'role']) }))
    case 'disconnect':
      return line(await slate.disconnect({ to: sub, from: opts.from }))
    case 'ref':
      for (const created of await slate.ref({ card: sub, refs: rest, role: opts.role })) line(created)
      return
    case 'node':
      if (sub === 'set') return print(await slate.nodeSet({ card: rest[0], ...pick([...NODE_SETTINGS, 'model', 'effort', 'project', 'thread']), ...(opts['briefing-mode'] !== undefined ? { briefingMode: opts['briefing-mode'] } : {}) }))
      return print(await slate.node(sub))
    case 'run':
      return line(warned(await slate.run({ card: sub, place: Boolean(opts.place), chain: Boolean(opts.chain), onProgress: progress })).images)
    case 'runs':
      return print(await slate.cmd('runs'))
    case 'chain': {
      const result = warned(await slate.chain({ card: sub, ...pick(['image', 'mode', 'prompt', 'run']), place: Boolean(opts.place), onProgress: progress }))
      if (!result.card) return print(result)
      return print({ card: result.card, images: result.images, ...(result.placed ? { placed: result.placed } : {}) })
    }
    case 'place':
      return line(await slate.place({ card: sub, ...pick(['index']) }))
    case 'generate': {
      const prompt = [sub, ...rest].filter(Boolean).join(' ')
      const result = warned(await slate.generate({
        prompt, refs: opts.ref ?? [], ...placement(), ...pick(['mode', 'division', 'preset', 'palette', 'compare', 'aspect', 'n', 'transparent', 'model', 'effort', 'briefingMode', 'selfCheck']),
        ...(opts['briefing-mode'] !== undefined ? { briefingMode: opts['briefing-mode'] } : {}),
        place: Boolean(opts.place), onProgress: progress,
      }))
      return print({ card: result.card, images: result.images, ...(result.placed ? { placed: result.placed } : {}) })
    }
    case 'color':
      return line(await slate.color({ hex: sub, ids: rest }))
    case 'brand':
      return brand(sub, rest)
    case 'inspiration':
      return inspiration(sub, rest)
    case 'clipboard':
      return clipboard(sub, rest)
    case 'notes':
      switch (sub) {
        case undefined:
        case 'list': return print(await slate.notes({ pad: opts.pad ?? rest[0] }))
        case 'add': return print(await slate.notesAdd({ text: rest.join(' '), images: opts.ref ?? [], by: opts.by, pad: opts.pad }))
        case 'attach': return print(await slate.notesAttach({ id: rest[0], images: rest.slice(1) }))
        case 'set': return print(await slate.notesUpdate({ id: rest[0], text: rest.length > 1 ? rest.slice(1).join(' ') : undefined, by: opts.by }))
        case 'move': return print(await slate.notesUpdate({ id: rest[0], pad: rest.slice(1).join(' ') || undefined }))
        case 'fold':
        case 'unfold': return print(await slate.notesUpdate({ id: rest[0], collapsed: sub === 'fold' }))
        case 'rm': return line(await slate.notesRemove(rest[0]))
        case 'card': return line(await slate.notesCard({ pad: opts.pad ?? (rest.join(' ') || undefined) }))
        case 'generate': return print(await slate.notesGenerate({ id: rest[0], card: opts.card }))
        case 'pad': {
          const [action, ...words] = rest
          if (action === 'new') return print(await slate.notesPad({ action, name: words.join(' ') }))
          if (action === 'rename') return print(await slate.notesPad({ action, pad: words[0], name: words.slice(1).join(' ') }))
          return print(await slate.notesPad({ action, pad: words.join(' ') }))
        }
        default: throw new SlateError(`Unbekannt: notes ${sub}. Siehe: slate help`)
      }
    case 'area':
      switch (sub) {
        case undefined:
        case 'list': return print(await slate.areas())
        case 'add': return print(await slate.areaAdd({
          name: rest.join(' ') || undefined, ids: opts.ids ? String(opts.ids).split(',') : [], notes: opts.notes === true,
          ...['x', 'y', 'w', 'h'].reduce((acc, key) => opts[key] === undefined ? acc : { ...acc, [key]: Number(opts[key]) }, {}),
        }))
        case 'rename': return print(await slate.areaRename({ id: rest[0], name: rest.slice(1).join(' ') }))
        case 'rm': return print(await slate.areaRemove({ id: rest.join(' '), withContents: opts['with-contents'] === true }))
        case 'mark': return print(await slate.areaMark({ id: rest.join(' '), off: opts.off === true }))
        case 'focus': return print(await slate.areaFocus(rest.join(' ')))
        case 'tidy': return print(await slate.tidy({ area: rest.join(' ') || undefined }))
        default: throw new SlateError(`Unbekannt: area ${sub}. Siehe: slate help`)
      }
    case 'add': {
      if (sub === 'node') return line(await slate.addNode({ type: rest[0], ...placement(), ...pick([...NODE_SETTINGS, 'model', 'effort', 'agent', 'pad', 'project', 'thread']), ...(opts['briefing-mode'] !== undefined ? { briefingMode: opts['briefing-mode'] } : {}) }))
      if (sub === 'image') {
        for (const created of await slate.addImage({ files: rest, ...placement(), ...pick(['w']) })) line(created)
        return
      }
      if (sub === 'html') return line(await slate.addHtml({ file: rest[0], ...placement(), ...pick(['w', 'h', 'title', 'html', 'size']) }))
      if (sub === 'note') return line(await slate.addNote({ text: rest.join(' '), ...placement(), ...pick(['color']) }))
      if (sub === 'text') return line(await slate.addText({ text: rest.join(' '), ...placement(), ...pick(['color', 'font', 'size', 'w']) }))
      if (sub === 'rect' || sub === 'ellipse') {
        return line(await slate.addShape({ shape: sub, ...placement(), ...pick(['w', 'h', 'fill', 'stroke', 'radius', 'opacity']), strokeWidth: opts['stroke-width'] }))
      }
      if (sub === 'frame') return line(await slate.addFrame({ name: rest.join(' ') || 'Frame', ...placement(), ...pick(['w', 'h', 'fill']) }))
      throw new SlateError('add image|note|text|frame|rect|ellipse|html|node …')
    }
    case 'update':
      return line(await slate.update({
        id: sub, ...pick(['x', 'y', 'w', 'h', 'text', 'name', 'title', 'src', 'color', 'fill', 'stroke', 'radius', 'opacity', 'rotation', 'note', 'division']),
        strokeWidth: opts['stroke-width'],
      }))
    case 'rm':
      return line(await slate.rm([sub, ...rest].filter(Boolean)))
    case 'reload':
      return line(await slate.reload(sub))
    case 'cutout': {
      const result = await slate.removeBackground({
        id: sub, method: opts.ai ? 'ai' : 'local', ...pick(['tolerance', 'holes']), place: Boolean(opts.place), onProgress: progress,
      })
      return print(result)
    }
    default:
      throw new SlateError(`Unknown command "${command}"\n\n${HELP}`)
  }
}

main()
  .catch((err) => {
    console.error(`slate: ${err instanceof SlateError ? err.message : err?.stack ?? String(err)}`)
    process.exitCode = 1
  })
  .finally(() => headless.close())
