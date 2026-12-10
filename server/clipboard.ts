import { spawn, type ChildProcess } from 'node:child_process'
import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { copyFile, mkdir, open, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { pipeline } from 'node:stream/promises'
import {
  CLIPBOARD_HEADER, CLIPBOARD_KEEP_DAYS, CLIPBOARD_MAX_ENTRIES,
  type ClipboardEntry, type ClipboardImport, type ClipboardState,
} from '../shared/clipboard.ts'
import { isBoardName } from '../shared/slate.ts'
import { guardSlateRequest, HttpError, isMissing, isObject, methodNotAllowed, readBytes, sendJson } from './http.ts'

/**
 * Clipboard history (macOS): `server/clipboard-watch.jxa` runs under osascript, watches the
 * pasteboard and writes every copied image (bitmap or image file – never text) into `clipboard/`.
 * Entries are de-duplicated by content, kept for CLIPBOARD_KEEP_DAYS days (at most
 * CLIPBOARD_MAX_ENTRIES) and can be imported into a board's assets.
 *
 * GET    /api/clipboard                  → ClipboardState
 * PATCH  /api/clipboard                  { enabled } → pause / resume watching
 * DELETE /api/clipboard                  → clear the history
 * DELETE /api/clipboard/:id              → remove one entry
 * POST   /api/clipboard/:id/import       { board } → ClipboardImport (copy into assets/<board>/)
 * GET    /api/clipboard/files/:file      → the image (same-origin only)
 */

type StoredEntry = Omit<ClipboardEntry, 'url' | 'path'> & { hash: string }
type Index = { enabled: boolean; entries: StoredEntry[] }

const FILE_PATTERN = /^[a-z0-9-]{6,64}\.(png|jpg|gif|webp)$/
const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' }
const RESTART_DELAYS_MS = [2_000, 5_000, 15_000, 60_000]

export function createClipboard(
  root: string,
  assetsDirectory: string,
  notify: () => void,
  log: (message: string) => void,
  options: { pasteboard?: string; platform?: string } = {},
) {
  const directory = join(root, 'clipboard')
  const indexFile = join(directory, 'index.json')
  const script = join(root, 'server', 'clipboard-watch.jxa')
  const pasteboard = options.pasteboard ?? process.env.SLATE_CLIPBOARD_PASTEBOARD
  const supported = (options.platform ?? process.platform) === 'darwin'
  let index: Index = { enabled: true, entries: [] }
  let loaded: Promise<void> | undefined
  let queue: Promise<unknown> = Promise.resolve()
  let watcher: ChildProcess | undefined
  let watching = false
  let failures = 0
  let lastError = ''
  let restartTimer: ReturnType<typeof setTimeout> | undefined
  let closed = false

  /** Mutations run one after another (watcher events and HTTP requests). */
  const serial = <T>(task: () => Promise<T>) => {
    const next = queue.then(task, task)
    queue = next.catch(() => {})
    return next
  }

  async function load() {
    loaded ??= (async () => {
      await mkdir(directory, { recursive: true })
      try {
        const raw: unknown = JSON.parse(await readFile(indexFile, 'utf8'))
        if (isObject(raw) && Array.isArray(raw.entries)) {
          index = {
            enabled: raw.enabled !== false,
            entries: raw.entries.filter((entry): entry is StoredEntry => isObject(entry) && typeof entry.id === 'string'
              && typeof entry.file === 'string' && FILE_PATTERN.test(entry.file) && typeof entry.hash === 'string'),
          }
        }
      } catch (error) {
        if (!isMissing(error)) log(`Slate clipboard: index unreadable, starting empty (${String(error)})`)
      }
      // Files without an entry are leftovers of an interrupted capture.
      const known = new Set(index.entries.map((entry) => entry.file))
      for (const file of await readdir(directory)) {
        if (FILE_PATTERN.test(file) && !known.has(file)) await rm(join(directory, file), { force: true })
      }
      await prune()
    })()
    return loaded
  }

  async function save() {
    const temporary = `${indexFile}.${process.pid}.tmp`
    await writeFile(temporary, JSON.stringify(index, null, 2))
    await rename(temporary, indexFile)
  }

  /** Drops entries older than the retention window and beyond the maximum count. */
  async function prune() {
    const cutoff = Date.now() - CLIPBOARD_KEEP_DAYS * 86_400_000
    index.entries.sort((a, b) => b.at - a.at)
    const keep = index.entries.filter((entry, i) => entry.at >= cutoff && i < CLIPBOARD_MAX_ENTRIES)
    const drop = index.entries.filter((entry) => !keep.includes(entry))
    if (!drop.length) return false
    index.entries = keep
    await Promise.all(drop.map((entry) => rm(join(directory, entry.file), { force: true })))
    await save()
    return true
  }

  const publicEntry = ({ hash: _hash, ...entry }: StoredEntry): ClipboardEntry => ({
    ...entry, url: `/api/clipboard/files/${entry.file}`, path: join(directory, entry.file),
  })

  function state(): ClipboardState {
    return {
      available: supported && failures < RESTART_DELAYS_MS.length + 1,
      enabled: index.enabled,
      watching,
      ...(!supported ? { error: 'Die Zwischenablage lässt sich nur auf dem Mac beobachten.' }
        : lastError && !watching ? { error: lastError } : {}),
      keepDays: CLIPBOARD_KEEP_DAYS,
      entries: index.entries.map(publicEntry),
    }
  }

  async function capture(event: Record<string, unknown>) {
    const file = typeof event.file === 'string' ? event.file : ''
    if (!FILE_PATTERN.test(file)) return
    const path = join(directory, file)
    const data = await readFile(path).catch(() => undefined)
    if (!data) return
    const hash = createHash('sha256').update(data).digest('hex')
    const duplicate = index.entries.find((entry) => entry.hash === hash)
    if (duplicate) {
      // Copied again: it moves to the top, the new file goes.
      duplicate.at = Date.now()
      await rm(path, { force: true })
    } else {
      const w = Number(event.w)
      const h = Number(event.h)
      if (!(w > 0 && h > 0)) return void await rm(path, { force: true })
      index.entries.unshift({
        id: file.replace(/\.[a-z]+$/, ''), file, w, h, at: Date.now(), hash, bytes: data.length,
        name: typeof event.name === 'string' ? event.name.slice(0, 200) : '',
        kind: event.kind === 'file' ? 'file' : 'image',
      })
    }
    await save()
    await prune()
    notify()
  }

  function start() {
    if (closed || watcher || !supported || !index.enabled) return
    const started = Date.now()
    const child = spawn('/usr/bin/osascript', ['-l', 'JavaScript', script, directory, ...(pasteboard ? [pasteboard] : [])], {
      stdio: ['ignore', 'ignore', 'pipe'],
    })
    watcher = child
    // JXA's console.log writes to stderr: JSON lines are events, anything else is an osascript error.
    createInterface({ input: child.stderr! }).on('line', (line) => {
      let event: unknown
      try {
        event = JSON.parse(line)
      } catch {
        lastError = `Zwischenablage nicht lesbar: ${line.replace(/^.*execution error:\s*/, '').slice(0, 200)}`
        return
      }
      if (!isObject(event)) return
      if (event.event === 'ready') {
        watching = true
        lastError = ''
        notify()
      } else if (event.event === 'image') {
        void serial(() => capture(event)).catch((error) => log(`Slate clipboard: ${String(error)}`))
      } else if (event.event === 'error') {
        log(`Slate clipboard watcher: ${String(event.message)}`)
      }
    })
    child.on('error', (error) => { lastError = `Zwischenablage nicht verfügbar: ${error.message}` })
    child.on('exit', (code, signal) => {
      if (watcher === child) watcher = undefined
      const wasWatching = watching
      watching = false
      if (closed || !index.enabled) return void notify()
      // Quick exits count as failures; after a few the watcher stays off (state shows the error).
      failures = Date.now() - started < 30_000 ? failures + 1 : 0
      if (!lastError) lastError = `Beobachtung beendet (${signal ?? code}).`
      if (wasWatching || failures) notify()
      const delay = RESTART_DELAYS_MS[failures - 1] ?? RESTART_DELAYS_MS[0]
      if (failures > RESTART_DELAYS_MS.length) return log(`Slate clipboard: watcher stopped – ${lastError}`)
      restartTimer = setTimeout(start, delay)
    })
  }

  function stop() {
    clearTimeout(restartTimer)
    const child = watcher
    watcher = undefined
    watching = false
    child?.kill()
  }

  async function readJson(request: IncomingMessage) {
    try {
      const body: unknown = JSON.parse((await readBytes(request, 16 * 1024)).toString('utf8') || '{}')
      if (!isObject(body)) throw new Error()
      return body
    } catch {
      throw new HttpError(400, 'Ungültiger JSON-Body.')
    }
  }

  function findEntry(id: string) {
    const entry = index.entries.find((item) => item.id === id)
    if (!entry) throw new HttpError(404, 'Dieses Bild ist nicht mehr in der Zwischenablage-Liste.')
    return entry
  }

  async function serveFile(request: IncomingMessage, response: ServerResponse, file: string) {
    if (request.method !== 'GET' && request.method !== 'HEAD') return methodNotAllowed(response, 'GET, HEAD')
    if (!FILE_PATTERN.test(file) || !index.entries.some((entry) => entry.file === file)) throw new HttpError(404, 'Bild nicht gefunden.')
    const handle = await open(join(directory, file), constants.O_RDONLY | constants.O_NOFOLLOW).catch((error: unknown) => {
      if (isMissing(error)) throw new HttpError(404, 'Bild nicht gefunden.')
      throw error
    })
    try {
      const info = await handle.stat()
      response.writeHead(200, {
        'Content-Type': MIME[file.split('.').pop()!] ?? 'application/octet-stream',
        'Content-Length': info.size,
        'Cache-Control': 'private, max-age=3600',
        // Copied images can be private: other sites must not even embed them.
        'Cross-Origin-Resource-Policy': 'same-origin',
        'Content-Security-Policy': 'sandbox',
        'X-Content-Type-Options': 'nosniff',
      })
      if (request.method === 'HEAD') response.end()
      else await pipeline(handle.createReadStream({ autoClose: false }), response)
    } finally {
      await handle.close()
    }
  }

  /** Copies an entry into `assets/<board>/` (once per board) for the canvas and as a reference. */
  async function importEntry(entry: StoredEntry, board: string): Promise<ClipboardImport> {
    const ext = entry.file.split('.').pop()!
    const stem = entry.name.replace(/\.[^.]+$/, '').normalize('NFKD').replace(/\p{M}/gu, '')
      .replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60)
    const file = `${stem ? `${stem}-` : 'zwischenablage-'}${entry.id}.${ext}`
    const target = join(assetsDirectory, board, file)
    await mkdir(join(assetsDirectory, board), { recursive: true })
    await copyFile(join(directory, entry.file), target, constants.COPYFILE_EXCL).catch((error: unknown) => {
      if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) throw error
    })
    return { src: `/assets/${board}/${file}`, w: entry.w, h: entry.h, name: entry.name || file, mimeType: MIME[ext] ?? 'image/png' }
  }

  async function handle(request: IncomingMessage, response: ServerResponse, path: string) {
    await load()
    const [first, second, extra] = path.split('/').filter(Boolean)
    if (first === 'files' && second && extra === undefined) return serveFile(request, response, second)
    guardSlateRequest(request, CLIPBOARD_HEADER, 'Zwischenablage nur aus Slate.')

    if (!first) {
      if (request.method === 'GET') return sendJson(response, 200, state())
      if (request.method === 'PATCH') {
        const body = await readJson(request)
        if (typeof body.enabled !== 'boolean') throw new HttpError(400, '„enabled“ fehlt.')
        await serial(async () => {
          index.enabled = body.enabled as boolean
          await save()
        })
        failures = 0
        lastError = ''
        if (index.enabled) start()
        else stop()
        notify()
        return sendJson(response, 200, state())
      }
      if (request.method === 'DELETE') {
        await serial(async () => {
          const files = index.entries.map((entry) => entry.file)
          index.entries = []
          await save()
          await Promise.all(files.map((file) => rm(join(directory, file), { force: true })))
        })
        notify()
        return sendJson(response, 200, state())
      }
      return methodNotAllowed(response, 'GET, PATCH, DELETE')
    }

    if (first && !second) {
      if (request.method !== 'DELETE') return methodNotAllowed(response, 'DELETE')
      await serial(async () => {
        const entry = findEntry(first)
        index.entries = index.entries.filter((item) => item !== entry)
        await save()
        await rm(join(directory, entry.file), { force: true })
      })
      notify()
      return sendJson(response, 200, { removed: first })
    }

    if (second === 'import' && extra === undefined) {
      if (request.method !== 'POST') return methodNotAllowed(response, 'POST')
      const body = await readJson(request)
      const board = typeof body.board === 'string' ? body.board : ''
      if (!isBoardName(board)) throw new HttpError(400, 'Ungültiger Board-Name.')
      return sendJson(response, 200, await importEntry(findEntry(first), board))
    }

    throw new HttpError(404, 'Unbekannte Ressource.')
  }

  void load().then(() => start()).catch((error) => log(`Slate clipboard: ${String(error)}`))
  const pruneTimer = setInterval(() => {
    void serial(prune).then((changed) => { if (changed) notify() }).catch(() => {})
  }, 3_600_000)

  return {
    handle,
    state: async () => { await load(); return state() },
    close() {
      closed = true
      clearInterval(pruneTimer)
      stop()
    },
  }
}
