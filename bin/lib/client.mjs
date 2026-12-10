// Slate client: every CLI command as a function that returns data. Used by bin/slate.mjs (CLI)
// and bin/slate-mcp.mjs (MCP server), so both stay 1:1.
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, join, resolve } from 'node:path'
import { SlateError } from './errors.mjs'
import { assetPath, BASE, DEFAULT_BOARD, imageDimensions, MIME, ROOT } from './files.mjs'

export { SlateError }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const fail = (message) => { throw new SlateError(message) }
/** Drops undefined values so only given options reach the bridge. */
const defined = (object) => Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined))

export const NODE_SETTINGS = ['prompt', 'mode', 'division', 'preset', 'palette', 'compare', 'aspect', 'n', 'transparent', 'briefing', 'briefingMode', 'memory', 'selfCheck', 'refRoles']
/** A run (incl. upstream cards of a chain) may take several generations of up to five minutes. */
const RUN_TIMEOUT_MS = 15 * 60_000

let starting
/** Starts the user's Slate server in the background (same launcher as Slate.app, no browser). */
async function startServer(log) {
  starting ??= new Promise((done) => {
    log('Slate läuft nicht – starte den Server (bin/slate-open.sh) …')
    const child = spawn('/bin/zsh', [join(ROOT, 'bin/slate-open.sh')], {
      env: { ...process.env, SLATE_NO_BROWSER: '1' }, stdio: 'ignore', detached: true,
    })
    child.on('exit', () => done())
    child.on('error', () => done())
    child.unref()
  }).finally(() => { starting = undefined })
  return starting
}

/**
 * @param {object} options
 * @param {string} [options.board]
 * @param {string} [options.cwd] base for relative file paths
 * @param {(board: string) => Promise<void>} [options.ensureTab] called when no tab is open
 * @param {import('./headless.mjs').Headless} [options.headless] for real screenshots / SVG previews
 * @param {boolean} [options.autoStart] start the Slate server when it is not running
 * @param {(msg: string) => void} [options.log]
 */
export function createSlate({ board = DEFAULT_BOARD, cwd = process.cwd(), ensureTab, headless, autoStart = false, log = () => {}, agent = 'CLI' } = {}) {
  const boardPath = encodeURIComponent(board)
  const boardUrl = `${BASE}/?board=${boardPath}`

  async function request(path, init) {
    try {
      return await fetch(`${BASE}${path}`, init)
    } catch {
      if (!autoStart) fail(`Slate läuft nicht unter ${BASE}. Starten mit: cd ${ROOT} && npm run open`)
      await startServer(log)
      try {
        return await fetch(`${BASE}${path}`, init)
      } catch {
        fail(`Slate startet nicht (Log: ~/Library/Logs/slate-dev.log). Von Hand: cd ${ROOT} && npm run open`)
      }
    }
  }

  async function http(path, init) {
    const res = await request(path, init)
    const text = await res.text()
    let body
    try {
      body = JSON.parse(text)
    } catch {
      body = text
    }
    return { status: res.status, body, headers: res.headers }
  }

  // `agent` (a name or a getter) labels what this client does in the board history („Verlauf“).
  const agentName = () => String((typeof agent === 'function' ? agent() : agent) || 'Agent').slice(0, 40)
  const post = (path, body) => http(path, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-slate-agent': agentName() }, body: JSON.stringify(body),
  })

  /** Runs a bridge command; returns `{ result, tab }` (the tab that ran it). `tab` pins the command to one tab. */
  async function bridge(name, args = {}, tab) {
    const send = () => post(`/api/bridge/${boardPath}`, { cmd: name, args: defined(args), ...(tab ? { tab } : {}) })
    let { status, body } = await send()
    if (status === 409 && !tab && ensureTab) {
      await ensureTab(board)
      for (let i = 0; i < 40 && status === 409; i++) {
        ;({ status, body } = await send())
        if (status === 409) await sleep(500)
      }
    }
    if (!body?.ok) fail(body?.error ?? `Bridge-Fehler (${status})`)
    return { result: body.result, tab: body.tab }
  }

  const cmd = async (name, args, tab) => (await bridge(name, args, tab)).result

  /** Uploads a local file to the board's assets; returns its URL. */
  async function upload(file) {
    const abs = resolve(cwd, file)
    if (!existsSync(abs)) fail(`Datei nicht gefunden: ${file}`)
    const data = await readFile(abs)
    const mimeType = MIME[extname(abs).toLowerCase()] ?? 'application/octet-stream'
    const { status, body } = await http(`/api/assets/${boardPath}`, {
      method: 'POST',
      headers: { 'content-type': mimeType, 'x-filename': encodeURIComponent(basename(abs)) },
      body: data,
    })
    const src = body?.url ?? body?.src
    if (status >= 300 || !src) fail(`Upload fehlgeschlagen (${status}): ${JSON.stringify(body)}`)
    return { src, mimeType, name: basename(abs), ...imageDimensions(data) }
  }

  /** A local file is uploaded to the board's assets; an existing asset URL or board asset file is used as is. */
  async function assetFor(ref) {
    if (/^\/assets\//.test(ref)) return { src: ref, name: basename(ref) }
    const own = join(ROOT, 'assets', board) + '/'
    const abs = resolve(cwd, ref)
    if (abs.startsWith(own)) {
      const file = abs.slice(own.length)
      return { src: `/assets/${board}/${file}`, name: file, ...imageDimensions(await readFile(abs)) }
    }
    return upload(ref)
  }

  const isFileRef = (ref) => ref.startsWith('/assets/') || existsSync(resolve(cwd, ref))

  /** Images for a note: files and asset URLs are uploaded/used as is, other refs are canvas shapes. */
  async function noteRefs(refs) {
    const resolved = await resolveClipRefs(refs)
    const images = []
    const shapes = []
    for (const ref of resolved) {
      if (isFileRef(ref)) images.push(await assetFor(ref))
      else shapes.push(ref)
    }
    return { images: images.map(({ src, w, h, name }) => defined({ src, w, h, name })), shapes }
  }
  const noteFiles = (note) => ({ ...note, images: note.images.map((src) => ({ src, file: assetPath(src) })) })

  /** Clipboard history (server/clipboard.ts); the header keeps other websites out. */
  async function clipboardCall(path = '', init = {}) {
    const { status, body } = await http(`/api/clipboard${path}`, {
      ...init, headers: { 'x-slate-clipboard': '1', ...(init.body ? { 'content-type': 'application/json' } : {}) },
    })
    if (status >= 300) fail(body?.error ?? `Zwischenablage-Fehler (${status})`)
    return body
  }
  const clipFile = (entry) => entry.path ?? join(ROOT, 'clipboard', entry.file)

  /** Clipboard entries by number (1 = newest) or id. */
  async function clipEntries(keys) {
    const { entries } = await clipboardCall()
    return keys.map((key) => {
      const value = String(key).replace(/^clip:/, '')
      const entry = /^\d+$/.test(value) ? entries[Number(value) - 1] : entries.find((item) => item.id === value)
      if (!entry) fail(`Zwischenablage: „${key}“ nicht gefunden (${entries.length} Bilder in der Liste).`)
      return entry
    })
  }

  /** `clip:3` (third newest copied image) or `clip:<id>` in reference lists → that image file. */
  async function resolveClipRefs(refs) {
    const keys = refs.filter((ref) => /^clip:/.test(ref))
    if (!keys.length) return refs
    const files = new Map((await clipEntries(keys)).map((entry, i) => [keys[i], clipFile(entry)]))
    return refs.map((ref) => files.get(ref) ?? ref)
  }

  /** Waits for a run in the tab that started it; reports progress lines. Returns the image URLs. */
  async function waitForRun(runId, tab, { onProgress, timeoutMs = RUN_TIMEOUT_MS, signal } = {}) {
    const started = Date.now()
    let last = ''
    for (;;) {
      if (signal?.aborted) fail('Warten abgebrochen – die Generierung läuft in Slate weiter.')
      const status = await cmd('run-status', { runId }, tab)
      if (status.status === 'done') return { images: status.images ?? [], warnings: status.warnings }
      if (status.status !== 'running') fail(status.error ?? `Generierung ${status.status === 'cancelled' ? 'abgebrochen' : 'fehlgeschlagen'}.`)
      const line = status.progress ? `${status.progress} (${Math.round((status.elapsedMs ?? 0) / 1000)} s)` : 'Generiert …'
      if (onProgress && line !== last) onProgress(line, Date.now() - started)
      last = line
      if (Date.now() - started > timeoutMs) fail(`Nach ${Math.round(timeoutMs / 60_000)} Min. nicht fertig – läuft in Slate weiter (run_status mit runId ${runId}).`)
      headless?.touch(board)
      await sleep(1500)
    }
  }

  /** Brand kit of the board: --kit, else the board's document meta `brandKit`, else "brand". */
  async function kitName(kit) {
    if (typeof kit === 'string' && kit) return kit
    const { status, body } = await http(`/api/boards/${boardPath}`)
    const found = status === 200 && JSON.stringify(body).match(/"brandKit":"([a-z0-9][a-z0-9_-]*)"/i)
    return found ? found[1] : 'brand'
  }

  async function brandGet(name) {
    const { status, body, headers } = await http(`/api/brands/${encodeURIComponent(name)}`)
    if (status >= 300) fail(body?.error ?? `Marken-Kit-Fehler (${status})`)
    return { kit: body, revision: headers.get('etag') }
  }

  /** Read-modify-write with the kit's ETag; retries when the UI saved in between. */
  async function brandUpdate(name, change) {
    for (let attempt = 0; attempt < 4; attempt++) {
      const { kit, revision } = await brandGet(name)
      const next = change(structuredClone(kit))
      const { status, body } = await http(`/api/brands/${encodeURIComponent(name)}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json', ...(revision ? { 'if-match': revision } : { 'if-none-match': '*' }) },
        body: JSON.stringify(next),
      })
      if (status === 412) continue
      if (status >= 300) fail(body?.error ?? `Marken-Kit-Fehler (${status})`)
      return body
    }
    fail('Das Marken-Kit hat sich beim Speichern ständig geändert – bitte erneut versuchen.')
  }

  /** Same id rules as the app (shared/brand.ts brandId). */
  function brandId(name, taken) {
    const used = new Set(taken)
    const base = name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'item'
    let id = base
    for (let i = 2; used.has(id); i++) id = `${base}-${i}`
    return id
  }

  function findById(list, ref, what) {
    const item = list.find((entry) => entry.id === ref) ?? list.find((entry) => entry.name?.toLowerCase() === String(ref).toLowerCase())
    if (!item) fail(`${what} „${ref}“ nicht gefunden. Vorhanden: ${list.map((entry) => entry.id).join(', ') || '–'}`)
    return item
  }

  async function inspirationCall(path, init) {
    const { status, body } = await http(`/api/inspiration${path}`, init)
    if (status >= 300) fail(body?.error ?? `Pinterest-Fehler (${status})`)
    return body
  }
  const jsonInit = (body, method = 'POST') => ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

  /** After a run: images with local file paths, optionally placed on the canvas. */
  async function finishRun(card, { images, warnings }, tab, place) {
    const placed = place ? (await cmd('place', { id: card }, tab)).shapes : undefined
    return { card, images, files: images.map(assetPath).filter(Boolean), ...(warnings?.length ? { warnings } : {}), ...(placed ? { placed } : {}) }
  }

  function defaultShotPath() {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
    return join(ROOT, '.screenshots', `${board}-${stamp}.png`)
  }

  const slate = {
    board,
    boardUrl,
    cmd,
    bridge,
    assetFor,
    waitForRun,

    // ── Canvas ──────────────────────────────────────────────────────────────
    async boards() {
      return (await http('/api/boards')).body
    },
    /**
     * Board management (server/boardAdmin.ts): `info` lists boards with details and the trash;
     * rename/duplicate/delete/restore/purge change them. Deleting moves a board into the trash.
     */
    async boardAdmin(action = '', body) {
      const headers = { 'x-slate-boards': '1', ...(body ? { 'content-type': 'application/json' } : {}) }
      const { status, body: result } = await http(`/api/board-admin${action ? `/${action}` : ''}`,
        body ? { method: 'POST', headers, body: JSON.stringify(body) } : { headers })
      if (status >= 400) fail(result?.error ?? `Board-Verwaltung: Fehler ${status}`)
      return result
    },
    boardInfo() { return this.boardAdmin() },
    boardRename(from, to) {
      if (!from || !to) fail('board rename <board> <neuer-name>')
      return this.boardAdmin('rename', { from, to })
    },
    boardDuplicate(from, to) {
      if (!from || !to) fail('board copy <board> <name-der-kopie>')
      return this.boardAdmin('duplicate', { from, to })
    },
    boardDelete(name) {
      if (!name) fail('board rm <board>')
      return this.boardAdmin('delete', { name })
    },
    boardRestore(id, as) {
      if (!id) fail('board restore <papierkorb-id> [--as name]')
      return this.boardAdmin('restore', { id, ...(as ? { as } : {}) })
    },
    boardPurge(id) {
      if (!id) fail('board purge <papierkorb-id>|--all')
      return this.boardAdmin('purge', { id })
    },
    async status() {
      return (await http(`/api/bridge/${boardPath}/status`)).body
    },
    /** The board history („Verlauf“): generations with their brief, taste extractions, agent work. Newest first. */
    async history({ limit = 30, kind } = {}) {
      const { status, body } = await http(`/api/history/${boardPath}?limit=${kind ? 500 : Number(limit) || 30}`)
      if (status >= 400) fail(body?.error ?? `Verlauf: Fehler ${status}`)
      return kind ? body.filter((entry) => entry.kind === kind).slice(0, Number(limit) || 30) : body
    },
    list: () => cmd('list'),
    /** PNG of frames/shapes (default: whole page). `real`: headless Chromium incl. HTML shapes and fonts. */
    async shot({ targets = [], out, real = false, scale, padding, maxSide, type = 'png' } = {}) {
      const path = resolve(cwd, out ?? defaultShotPath())
      await mkdir(dirname(path), { recursive: true })
      if (real) {
        if (!headless) fail('Für --real fehlt der Headless-Browser.')
        await request('/api/boards') // starts the server if needed
        const size = await headless.shot(board, targets, path, { scale: Number(scale ?? 2), type })
        return { path, ...size, real: true }
      }
      const r = await cmd('screenshot', { targets, scale, padding, maxSide })
      await writeFile(path, Buffer.from(r.base64, 'base64'))
      return { path, width: r.width, height: r.height, real: false }
    },
    async export({ id, format, scale, out }) {
      if (!id) fail('export <id|name> [--format png|svg --scale 1|2|3] [-o file]')
      const result = await cmd('export', { id, format, scale, copy: Boolean(out) })
      const path = resolve(cwd, out ?? join(ROOT, result.path))
      if (out) {
        await mkdir(dirname(path), { recursive: true })
        await writeFile(path, Buffer.from(result.base64, 'base64'))
      }
      return { path, width: result.width, height: result.height }
    },
    focus: (targets = []) => cmd('focus', { targets }),
    async addImage({ files = [], frame, x, y, w }) {
      if (!files.length) fail('add image <file...>')
      const created = []
      for (const file of files) {
        const up = await upload(file)
        created.push(await cmd('add-image', { src: up.src, mimeType: up.mimeType, name: up.name, naturalW: up.w, naturalH: up.h, frame, x, y, w }))
      }
      return created
    },
    addNote: ({ text = '', color, frame, x, y }) => cmd('add-note', { text, color, frame, x, y }),
    addText: ({ text = '', font, size, w, color, frame, x, y }) => cmd('add-text', { text, font, size, w, color, frame, x, y }),
    addFrame: ({ name, w, h, fill, frame, x, y }) => cmd('add-frame', { name: name || 'Frame', w, h, fill, frame, x, y }),
    addShape: ({ shape, w, h, fill, stroke, strokeWidth, radius, opacity, frame, x, y }) => {
      if (shape !== 'rect' && shape !== 'ellipse') fail('Form: rect oder ellipse.')
      return cmd(`add-${shape}`, { w, h, fill, stroke, strokeWidth, radius, opacity, frame, x, y })
    },
    async addHtml({ file, html, size, w, h, title, frame, x, y }) {
      if (Boolean(file) === (typeof html === 'string')) fail('Genau eine Quelle angeben: file oder html.')
      const src = file ? (await upload(file)).src : undefined
      return cmd('add-html', { src, html, size, w, h, title, frame, x, y })
    },
    htmlWrite: ({ id, html }) => cmd('html-write', { id, html }),
    /**
     * Taste: `new` creates a guide (version 2: taste.json → fixed Guidelines card) from references
     * (`refs`: image layer ids, /assets URLs, files, clip:n or web pages), `purpose` (marke, website) and
     * `motif`; `format: 'canvas'` makes a version-1 canvas from `source`. `work`: the Werkstatt area.
     */
    async taste({ action = 'list', slug, title, source, x, y, kit, ids, refs, purpose, motif, whole, format, render, visuals }) {
      if (action === 'open') return cmd('taste', { action, ids: ids ?? [] })
      // `--source` without `--format` keeps meaning the old free canvas (version 1).
      if (action === 'new' && !format && source && !refs) format = 'canvas'
      if (action === 'new' && format !== 'canvas') {
        const resolved = []
        for (const ref of await resolveClipRefs((Array.isArray(refs) ? refs : refs ? [refs] : []).map(String))) {
          if (/^https?:\/\//i.test(ref) || ref.startsWith('/assets/')) resolved.push(ref)
          else if (existsSync(resolve(cwd, ref))) resolved.push((await upload(ref)).src)
          else resolved.push(ref)
        }
        const purposes = Array.isArray(purpose) ? purpose : typeof purpose === 'string' ? purpose.split(/[\s,]+/).filter(Boolean) : undefined
        return cmd('taste', { action, slug, title, refs: resolved, purpose: purposes, motif, whole: whole === true || whole === 'true' || whole === 'on' })
      }
      if (action === 'check' || action === 'work') {
        return cmd('taste', { action, slug, render: render === false || render === 'off' || render === 'false' ? false : undefined, visuals })
      }
      let image
      if (action === 'new' && source && !/^https?:\/\//i.test(source)) {
        const [ref] = await resolveClipRefs([source])
        let file = ref.startsWith('/assets/') ? assetPath(ref) : resolve(cwd, ref)
        if (!file || !existsSync(file)) {
          const shapes = (await cmd('list')).shapes
          const shape = shapes.find(s => s.type === 'image' && (s.id === ref || s.id === 'shape:' + ref))
          file = assetPath(shape?.src)
          if (!file) fail('Bildquelle nicht gefunden: ' + source)
        }
        image = { ext: extname(file), data: (await readFile(file)).toString('base64') }
        if (/^clip:|^shape:/.test(source) || file !== resolve(cwd, ref)) source = basename(file)
      }
      return cmd('taste', { action, slug, title, source, image, x, y, kit, format })
    },
    update: ({ id, ...props }) => {
      if (!id) fail('update <id|name> …')
      return cmd('update', { id, ...props })
    },
    color: ({ hex, ids = [] }) => {
      if (!hex) fail('color <#hex> [ids...]')
      return cmd('apply-color', { hex, ids })
    },
    paletteExtract: ({ id } = {}) => cmd('extract-palette', { id }),
    rm: (ids = []) => cmd('delete', { ids }),
    reload: (id) => cmd('reload', { id }),
    overview: () => cmd('overview', {}),
    productionChain: ({ references = [], prompt, division, preset, palette, mode, aspect, compare, effectPreset, x, y } = {}) =>
      cmd('production-chain', { references, prompt, division, preset, palette, mode, aspect, compare, effectPreset, x, y }),
    adapt: ({ ids = [], note, division, mode } = {}) => cmd('adapt', { ids, note, division, mode }),
    review: ({ ids = [], references = [], note, division } = {}) => cmd('review', { ids, references, note, division }),
    effectOpen: ({ id, preset } = {}) => {
      if (!id) fail('effect open <imageId|cardId> [--preset id]')
      return cmd('effect-open', { id, preset })
    },
    effectSet: ({ card, ...params } = {}) => {
      if (!card) fail('effect set <cardId> [--preset --mode --composite --mask --grade --gradeStrength --scale --threshold --contrast --fg --bg --transparentBg --motionBlur --offsetX --offsetY --scatter --grain --charset]')
      return cmd('effect-set', { id: card, ...params })
    },
    async effectRender({ card, place = false, maxSide } = {}) {
      if (!card) fail('effect render <cardId> [--place]')
      const res = await cmd('effect-render', { id: card, place, maxSide })
      return { ...res, file: assetPath(res.image?.src) }
    },
    effectEmbed: ({ card } = {}) => {
      if (!card) fail('effect embed <cardId>')
      return cmd('effect-embed', { id: card })
    },
    effectSavePreset: ({ card, name, subtitle } = {}) => {
      if (!card || !name) fail('effect save-preset <cardId> <name>')
      return cmd('effect-save-preset', { id: card, name, subtitle })
    },
    effectExport: ({ card, imageSrc } = {}) => {
      if (!card) fail('effect export <cardId> [--image-src url]')
      return cmd('effect-export', { id: card, imageSrc })
    },

    // ── Generator cards ─────────────────────────────────────────────────────
    addNode: ({ type, frame, x, y, ...settings }) => {
      if (!type) fail('add node generate|prompt|agent|notes [--prompt text] [--mode --preset --palette --aspect --n --transparent --memory --selfCheck] [--model <id> --effort <level>]')
      return cmd('add-node', { type, frame, x, y, ...settings })
    },
    connect: ({ from, to, fromPort, toPort, image, role }) => {
      if (!from || !to) fail('connect <fromId> <cardId> [--to-port prompt|refs|image] [--image n] [--role subject|style|composition|edit|texture]')
      return cmd('connect', { from, to, fromPort, toPort, image, role })
    },
    disconnect: ({ to, from }) => {
      if (!to) fail('disconnect <cardId> [--from id]')
      return cmd('disconnect', { to, from })
    },
    /** Adds images (files, asset URLs) as references of a card; existing canvas images by id are wired in. */
    async ref({ card, refs = [], role }) {
      if (!card || !refs.length) fail('ref <cardId> <file|url|clip:n...> [--role subject|style|composition|edit|texture]')
      refs = await resolveClipRefs(refs)
      const added = []
      for (const ref of refs) {
        added.push(isFileRef(ref)
          ? await cmd('add-reference', { id: card, ...(await assetFor(ref)), ...(role ? { role } : {}) })
          : await cmd('connect', { from: ref, to: card, toPort: 'refs', ...(role ? { role } : {}) }))
      }
      return added
    },
    node: (card) => {
      if (!card) fail('node <cardId>')
      return cmd('node', { id: card })
    },
    nodeSet: ({ card, ...settings }) => {
      if (!card) fail('node set <cardId> [--prompt --mode --preset --palette --aspect --n --transparent on|off --model <id> --effort <level> --memory on|off --selfCheck on|off --briefing off]')
      return cmd('node-set', { id: card, ...settings })
    },
    /** Starts a card; with `wait` (default) waits for the result. */
    async run({ card, place = false, chain = false, wait = true, onProgress, signal }) {
      if (!card) fail('run <cardId> [--place] [--chain]')
      const { result, tab } = await bridge('run', { id: card, chain })
      if (!wait) return { card, runId: result.runId, tab, status: 'running' }
      const done = await waitForRun(result.runId, tab, { onProgress, signal })
      return finishRun(card, done, tab, place)
    },
    runStatus: ({ runId, tab }) => {
      if (!runId) fail('run-status <runId>')
      return cmd('run-status', { runId }, tab)
    },
    place: ({ card, index }) => {
      if (!card) fail('place <cardId> [--index n]')
      return cmd('place', { id: card, index })
    },
    async chain({ card, image, mode, prompt, run, place = false, wait = true, onProgress, signal }) {
      if (!card) fail('chain <cardId> [--image n] [--mode develop|variants|refine] [--prompt text] [--run]')
      const { result: next, tab } = await bridge('chain', { id: card, image, mode, prompt, run })
      if (!next.runId) return next
      if (!wait) return { ...next, tab, status: 'running' }
      log(`generating on card ${next.id} …`)
      const done = await waitForRun(next.runId, tab, { onProgress, signal })
      return finishRun(next.id, done, tab, place)
    },
    /**
     * „Hintergrund entfernen“: `local` cuts out a flat background in place (free, instant);
     * `ai` starts a card with the image as reference and a transparent background (GPT Image).
     */
    async removeBackground({ id, method = 'local', tolerance, holes, place = false, wait = true, onProgress, signal }) {
      if (!id) fail('cutout <imageId> [--ai] [--tolerance 0-100] [--holes] [--place]')
      const { result, tab } = await bridge('remove-background', { id, method, tolerance, holes })
      if (method !== 'ai') return { ...result, file: assetPath(result.src) }
      if (!wait) return { card: result.id, runId: result.runId, tab, status: 'running' }
      log(`freistellen mit KI auf Karte ${result.id} …`)
      const done = await waitForRun(result.runId, tab, { onProgress, signal })
      return finishRun(result.id, done, tab, place)
    },
    // ── Notepads (Notizen panel / Notizblock cards; stored in the board) ──────
    /** The notepads and the notes of one (`pad` id or name, default the main one; 'all' = every notepad), oldest first. */
    async notes({ pad } = {}) {
      const result = await cmd('notes', { pad })
      return { ...result, notes: result.notes.map(noteFiles) }
    },
    /** New note; `images`: files, /assets/ URLs, clip:n or canvas shape ids (rendered as PNG unless images). */
    async notesAdd({ text = '', images = [], by, pad } = {}) {
      if (!text.trim() && !images.length) fail('notes add "text" [--ref file|url|clip:n|id]... [--by name] [--pad name]')
      return noteFiles(await cmd('notes-add', { text, by, pad, ...(await noteRefs(images)) }))
    },
    async notesAttach({ id, images = [] } = {}) {
      if (!id || !images.length) fail('notes attach <noteId> <file|url|clip:n|id...>')
      return noteFiles(await cmd('notes-attach', { id, ...(await noteRefs(images)) }))
    },
    async notesUpdate({ id, text, by, collapsed, pad } = {}) {
      if (!id || (text === undefined && by === undefined && collapsed === undefined && pad === undefined)) {
        fail('notes set <noteId> "text" [--by name|none]  |  notes fold|unfold <noteId>  |  notes move <noteId> <pad>')
      }
      return noteFiles(await cmd('notes-update', { id, text, by, collapsed, pad }))
    },
    notesRemove(id) {
      if (!id) fail('notes rm <noteId>')
      return cmd('notes-remove', { id })
    },
    notesCard: ({ pad } = {}) => cmd('notes-card', { pad }),
    /** Notepads: new (name), rename (pad, name), rm (pad – deletes its notes and cards). */
    notesPad({ action, pad, name } = {}) {
      if (!['new', 'rename', 'rm'].includes(action)) fail('notes pad new "name"  |  notes pad rename <pad> "name"  |  notes pad rm <pad>')
      return cmd('notes-pad', { action, pad, name })
    },
    // ── Bereiche (working areas: top-level frames marked as area) ──────
    areas: () => cmd('areas', {}),
    areaAdd({ name, ids = [], x, y, w, h, notes } = {}) {
      return cmd('area-add', { name, ids, x, y, w, h, notes })
    },
    areaRename({ id, name } = {}) {
      if (!id || !name) fail('area rename <area> "name"')
      return cmd('area-rename', { id, name })
    },
    areaRemove({ id, withContents } = {}) {
      if (!id) fail('area rm <area> [--with-contents]')
      return cmd('area-rm', { id, withContents })
    },
    areaMark({ id, off } = {}) {
      if (!id) fail('area mark <frame> [--off]')
      return cmd('area-mark', { id, off })
    },
    areaFocus(id) {
      if (!id) fail('area focus <area>')
      return cmd('area-focus', { id })
    },
    tidy({ area } = {}) {
      return cmd('tidy', area ? { area } : {})
    },
    notesGenerate({ id, card } = {}) {
      if (!id) fail('notes generate <noteId> [--card cardId]')
      return cmd('notes-generate', { id, card })
    },
    /** One shot: card + references + run (+ place). */
    async generate({ prompt = '', refs = [], frame, x, y, place = false, wait = true, onProgress, signal, ...settings }) {
      if (!prompt && !settings.preset && !refs.length) fail('generate "prompt" [--ref file|id|clip:n]... [--mode image|svg] [--preset id] [--palette id] [--transparent] [--place]')
      refs = await resolveClipRefs(refs)
      const { result: card, tab } = await bridge('add-node', { type: 'generate', prompt, frame, x, y, ...settings })
      for (const ref of refs) {
        // Existing canvas shapes are wired in; files and asset URLs become new reference images.
        if (isFileRef(ref)) await cmd('add-reference', { id: card.id, ...(await assetFor(ref)) }, tab)
        else await cmd('connect', { from: ref, to: card.id, toPort: 'refs' }, tab)
      }
      log(`generating on card ${card.id} …`)
      const { runId } = await cmd('run', { id: card.id }, tab)
      if (!wait) return { card: card.id, runId, tab, status: 'running' }
      const done = await waitForRun(runId, tab, { onProgress, signal })
      return finishRun(card.id, done, tab, place)
    },

    // ── Brand kit ───────────────────────────────────────────────────────────
    async brandShow(kit) {
      const name = await kitName(kit)
      return { kit: name, ...(await brandGet(name)).kit }
    },
    async brandTokens(kit) {
      const name = await kitName(kit)
      return (await http(`/api/brands/${encodeURIComponent(name)}/tokens.css`)).body
    },
    async brandExport(arg) {
      const kit = typeof arg === 'string' ? arg : arg?.kit
      const target = typeof arg === 'object' ? arg?.target : undefined
      const name = await kitName(kit)
      const init = target ? jsonInit({ target }, 'POST') : { method: 'POST' }
      const { status, body } = await http(`/api/brands/${encodeURIComponent(name)}/export`, init)
      if (status >= 300) fail(body?.error ?? `Marken-Export fehlgeschlagen (${status})`)
      return body
    },
    brandUse: (kit) => {
      if (!kit) fail('brand use <kit>')
      return cmd('brand-kit', { set: kit })
    },
    async brandDescribe(text, kit) {
      const name = await kitName(kit)
      return (await brandUpdate(name, (current) => ({ ...current, description: text }))).description
    },
    /** Read or patch Brand Brain fields (`name`, `description`, `identity`, `motifs`, `exportTarget`). */
    async brandBrain({ kit, name: brandName, description, identity, motifs, exportTarget } = {}) {
      const target = await kitName(kit)
      if (brandName === undefined && description === undefined && identity === undefined && motifs === undefined && exportTarget === undefined) {
        const { kit: current } = await brandGet(target)
        return {
          kit: target, name: current.name, description: current.description,
          identity: current.identity ?? null, divisions: current.divisions ?? [], motifs: current.motifs ?? null,
          effectPresets: current.effectPresets ?? [], blocks: current.blocks ?? [],
          ...(current.exportTarget ? { exportTarget: current.exportTarget } : {}),
        }
      }
      const next = await brandUpdate(target, (current) => ({
        ...current,
        ...(brandName !== undefined ? { name: brandName } : {}),
        ...(description !== undefined ? { description } : {}),
        ...(identity !== undefined ? { identity: { positioning: '', audience: '', voice: '', offers: [], ideas: [], ...(current.identity ?? {}), ...identity } } : {}),
        ...(motifs !== undefined ? { motifs: { principle: '', family: [], signatures: [], avoid: '', ...(current.motifs ?? {}), ...motifs } } : {}),
        ...(exportTarget !== undefined ? { exportTarget: exportTarget || undefined } : {}),
      }))
      return {
        kit: target, name: next.name, description: next.description,
        identity: next.identity ?? null, divisions: next.divisions ?? [], motifs: next.motifs ?? null,
        effectPresets: next.effectPresets ?? [], blocks: next.blocks ?? [],
        ...(next.exportTarget ? { exportTarget: next.exportTarget } : {}),
      }
    },
    /** Manage sub-brand divisions (`list`, `add`, `update`, `rm`). */
    async brandDivision({ action = 'list', id, name: title, subtitle, accent, palette, mood, whenToUse, preset, kit } = {}) {
      const target = await kitName(kit)
      if (action === 'list') return (await brandGet(target)).kit.divisions ?? []
      if (action === 'rm') {
        if (!id) fail('brand division rm <id>')
        await brandUpdate(target, (current) => {
          const list = current.divisions ?? []
          const hit = findById(list, id, 'Sparte')
          return { ...current, divisions: list.filter((d) => d !== hit) }
        })
        return { removed: id }
      }
      if (action === 'update') {
        if (!id) fail('brand division update <id> ...')
        const next = await brandUpdate(target, (current) => {
          const list = current.divisions ?? []
          const hit = findById(list, id, 'Sparte')
          return {
            ...current,
            divisions: list.map((d) => d !== hit ? d : {
              ...d,
              ...(title !== undefined ? { name: title } : {}),
              ...(subtitle !== undefined ? { subtitle } : {}),
              ...(accent !== undefined ? { accent } : {}),
              ...(palette !== undefined ? { palette: palette ? findById(current.palettes, palette, 'Palette').id : '' } : {}),
              ...(mood !== undefined ? { mood } : {}),
              ...(whenToUse !== undefined ? { whenToUse } : {}),
              ...(preset !== undefined ? { preset: preset ? findById(current.presets, preset, 'Preset').id : undefined } : {}),
            }),
          }
        })
        return (next.divisions ?? []).find((d) => d.id === id)
      }
      if (!title) fail('brand division add "name" --accent #hex [--subtitle --palette --mood --when]')
      const next = await brandUpdate(target, (current) => {
        const list = current.divisions ?? []
        const divId = id || brandId(title, list.map((d) => d.id))
        return {
          ...current,
          divisions: [...list, {
            id: divId, name: title, subtitle: subtitle ?? '', accent: accent ?? '#010D3D',
            palette: palette ? findById(current.palettes, palette, 'Palette').id : '',
            mood: mood ?? '', whenToUse: whenToUse ?? '',
            ...(preset ? { preset: findById(current.presets, preset, 'Preset').id } : {}),
          }],
        }
      })
      return next.divisions?.at(-1)
    },
    async paletteAdd({ name: title, colors = [], kit }) {
      if (!title || !colors.length) fail('brand palette add "name" <#hex[:name]...>')
      const parsed = colors.map((entry) => {
        const [hex, ...label] = String(entry).split(':')
        if (!/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.test(hex)) fail(`Kein Hexwert: ${hex}`)
        return { hex: hex.startsWith('#') ? hex : `#${hex}`, name: label.join(':') }
      })
      const name = await kitName(kit)
      const next = await brandUpdate(name, (current) => ({
        ...current, palettes: [...current.palettes, { id: brandId(title, current.palettes.map(({ id }) => id)), name: title, colors: parsed }],
      }))
      return next.palettes.at(-1)
    },
    async paletteRm({ id, kit }) {
      if (!id) fail('brand palette rm <id>')
      await brandUpdate(await kitName(kit), (current) => ({ ...current, palettes: current.palettes.filter((p) => p !== findById(current.palettes, id, 'Palette')) }))
      return { removed: id }
    },
    palettePlace: ({ id, x, y }) => {
      if (!id) fail('brand palette place <id>')
      return cmd('place-palette', { palette: id, x, y })
    },
    async presetAdd({ name: title, prompt, palette, aspect, mode, transparent, refs = [], kit }) {
      if (!title) fail('brand preset add "name" [--prompt text --palette id --aspect --mode --transparent --ref url...]')
      const urls = []
      for (const ref of refs) urls.push((await assetFor(ref)).src)
      const next = await brandUpdate(await kitName(kit), (current) => ({
        ...current,
        presets: [...current.presets, {
          id: brandId(title, current.presets.map(({ id }) => id)), name: title, prompt: prompt ?? '', refs: urls,
          palette: palette ? findById(current.palettes, palette, 'Palette').id : '',
          ...(aspect ? { aspect } : {}), ...(mode ? { mode } : {}), ...(transparent ? { transparent: true } : {}),
        }],
      }))
      return next.presets.at(-1)
    },
    async presetRm({ id, kit }) {
      if (!id) fail('brand preset rm <id>')
      await brandUpdate(await kitName(kit), (current) => ({ ...current, presets: current.presets.filter((p) => p !== findById(current.presets, id, 'Preset')) }))
      return { removed: id }
    },
    async assetAdd({ refs = [], role, note, tags, division, kit }) {
      if (!refs.length) fail('brand asset add <file|url...> [--role logo|reference] [--note "..."] [--tags a,b] [--division id]')
      const kind = role === 'logo' ? 'logo' : 'reference'
      const tagList = Array.isArray(tags) ? tags : typeof tags === 'string' ? tags.split(',').map((s) => s.trim()).filter(Boolean) : []
      const added = []
      for (const ref of refs) added.push(await assetFor(ref))
      const next = await brandUpdate(await kitName(kit), (current) => {
        const taken = current.assets.map(({ id }) => id)
        const fresh = added.filter((asset) => !current.assets.some(({ src }) => src === asset.src)).map((asset) => {
          const id = brandId(asset.name.replace(/\.[a-z0-9]+$/i, ''), taken)
          taken.push(id)
          return {
            id, name: asset.name, src: asset.src, w: asset.w ?? 512, h: asset.h ?? 512, role: kind,
            ...(note ? { note } : {}),
            ...(tagList.length ? { tags: tagList } : {}),
            ...(division ? { division } : {}),
          }
        })
        return { ...current, assets: [...current.assets, ...fresh] }
      })
      return next.assets.filter(({ src }) => added.some((asset) => asset.src === src))
    },
    async assetUpdate({ id, name: title, role, note, tags, division, kit }) {
      if (!id) fail('brand asset update <id> [--name --role --note --tags --division]')
      const tagList = tags === undefined ? undefined : Array.isArray(tags) ? tags : String(tags).split(',').map((s) => s.trim()).filter(Boolean)
      const next = await brandUpdate(await kitName(kit), (current) => {
        const hit = findById(current.assets, id, 'Asset')
        return {
          ...current,
          assets: current.assets.map((a) => a !== hit ? a : {
            ...a,
            ...(title !== undefined ? { name: title } : {}),
            ...(role === 'logo' || role === 'reference' ? { role } : {}),
            ...(note !== undefined ? { note: note || undefined } : {}),
            ...(tagList !== undefined ? { tags: tagList.length ? tagList : undefined } : {}),
            ...(division !== undefined ? { division: division || undefined } : {}),
          }),
        }
      })
      return next.assets.find((a) => a.id === id)
    },
    async assetRm({ id, kit }) {
      if (!id) fail('brand asset rm <id>')
      await brandUpdate(await kitName(kit), (current) => ({ ...current, assets: current.assets.filter((a) => a !== findById(current.assets, id, 'Asset')) }))
      return { removed: id }
    },

    // ── Clipboard history ───────────────────────────────────────────────────
    /** Images copied on this Mac (newest first, `n` = number for clip:n), with their files. */
    async clipboardList({ limit } = {}) {
      const { entries, ...state } = await clipboardCall()
      return {
        ...state,
        images: entries.slice(0, Number(limit) > 0 ? Number(limit) : undefined).map((entry, i) => ({
          n: i + 1, id: entry.id, file: clipFile(entry), w: entry.w, h: entry.h,
          copied: new Date(entry.at).toISOString(), ...(entry.name ? { name: entry.name } : {}),
        })),
      }
    },
    /** Puts copied images (numbers or ids) on the canvas. */
    async clipboardPlace({ items = [], frame, x, y, w }) {
      if (!items.length) fail('clipboard place <n|id...>')
      return slate.addImage({ files: (await clipEntries(items)).map(clipFile), frame, x, y, w })
    },
    async clipboardRm(items = []) {
      if (!items.length) fail('clipboard rm <n|id...>')
      const entries = await clipEntries(items)
      for (const entry of entries) await clipboardCall(`/${encodeURIComponent(entry.id)}`, { method: 'DELETE' })
      return { removed: entries.map((entry) => entry.id) }
    },
    clipboardClear: async () => ({ cleared: true, ...(({ entries: _entries, ...state }) => state)(await clipboardCall('', { method: 'DELETE' })) }),
    clipboardWatch: async (enabled) => {
      const { entries, ...state } = await clipboardCall('', { method: 'PATCH', body: JSON.stringify({ enabled }) })
      return { ...state, images: entries.length }
    },

    // ── Pinterest ───────────────────────────────────────────────────────────
    /** Downloaded pins of all connected boards (newest first), with their files. */
    async inspirationImages({ source, limit } = {}) {
      const images = await inspirationCall(`/images${source ? `?source=${encodeURIComponent(source)}` : ''}`)
      return images.slice(0, Number(limit) > 0 ? Number(limit) : undefined)
        .map((image) => ({ ...image, file: assetPath(image.src) }))
    },
    inspirationList: ({ all } = {}) => inspirationCall(all ? '' : `?board=${boardPath}`),
    /** Relink (`url`, board renamed on Pinterest) and/or pause/resume (`enabled`) a source. */
    inspirationUpdate: ({ id, url, enabled }) => {
      if (!id || (url === undefined && enabled === undefined)) fail('inspiration pause|resume <id> · inspiration relink <id> <url>')
      return inspirationCall(`/sources/${encodeURIComponent(id)}`, jsonInit({ url, enabled }, 'PATCH'))
    },
    /** A Pinterest user's public boards seen in their newest pins; default: the owner of a connected board. */
    async inspirationBoards(user) {
      const owner = user || (await inspirationCall(''))[0]?.owner
      if (!owner) fail('inspiration boards <pinterest-user>')
      return inspirationCall(`/discover?user=${encodeURIComponent(owner)}`)
    },
    inspirationAdd: ({ url, frame, every }) => {
      if (!url) fail('inspiration add <pinterest-board-url> [--frame name] [--every minutes]')
      return inspirationCall('/sources', jsonInit({ url, board, frame, pollMinutes: every }))
    },
    inspirationSync: (id) => inspirationCall(id ? `/sync/${encodeURIComponent(id)}` : `/sync?board=${boardPath}`, { method: 'POST' }),
    inspirationRm: (id) => {
      if (!id) fail('inspiration rm <id>')
      return inspirationCall(`/sources/${encodeURIComponent(id)}`, { method: 'DELETE' })
    },
  }
  return slate
}
