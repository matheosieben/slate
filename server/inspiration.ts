import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import {
  INSPIRATION_POLL_MINUTES,
  type InspirationImage,
  type InspirationItem,
  type InspirationSource,
  type InspirationSourceState,
  type InspirationSyncResult,
  type PinterestBoard,
  type PinterestDiscovery,
} from '../shared/inspiration.ts'
import { isBoardName } from '../shared/slate.ts'
import type { Bridge } from './bridge.ts'
import { HttpError, isMissing, isObject, methodNotAllowed, readBytes, sendJson } from './http.ts'
import { imageSize } from './imageSize.ts'

/**
 * Pinterest → Slate. A source is a public Pinterest board; its board widget (up to 50 newest pins)
 * and RSS feed (~25) are polled (default every 15 minutes), new pins are downloaded into `assets/<board>/` and placed into one frame per source
 * through the open tab (bridge command `place-inspiration`). Without an open tab the images wait
 * and are placed when the board is opened.
 *
 * GET    /api/inspiration[?board=]        → sources with counts
 * POST   /api/inspiration/sources         { url, board, frame? } → add a board (validated, synced)
 * PATCH  /api/inspiration/sources/:id     { url?, enabled?, frame?, pollMinutes? } – `url` relinks (renamed board)
 * DELETE /api/inspiration/sources/:id     → stop syncing (canvas images stay)
 * POST   /api/inspiration/sync[/:id]      → sync now, returns counts
 * GET    /api/inspiration/images[?source=&board=] → downloaded pins, newest first
 * GET    /api/inspiration/discover?user=  → the user's public boards seen in their newest pins
 *
 * Boards renamed on Pinterest are followed by their numeric id; pins deleted there are hidden
 * from „Bilder“ when the whole board fits into one widget response (≤ 50 pins).
 */

const USER_AGENT = 'Mozilla/5.0 (compatible; Slate)'
const FEED_TIMEOUT_MS = 20_000
const IMAGE_TIMEOUT_MS = 30_000
const MAX_IMAGE_BYTES = 25 * 1024 * 1024
const MAX_ATTEMPTS = 3
const PINTEREST_HOST = /^(?:[a-z0-9-]+\.)?pinterest\.(?:com|de|at|ch|fr|es|it|nl|se|dk|pt|ie|ca|jp|kr|nz|co\.uk|com\.au|com\.mx)$/
const RESERVED = new Set(['pin', 'search', 'ideas', 'today', 'settings', 'business', 'login', 'signup', 'explore', '_', 'resource'])
const MIME_EXTENSION: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' }
const USER_NAME = /^[A-Za-z0-9_.-]{1,64}$/
const MISSING_BOARD = 'Board nicht gefunden – bei Pinterest umbenannt, gelöscht oder geheim gestellt?'

/** Pinterest answered 404 for the board (feed or widget). */
class BoardMissing extends Error {}

type State = { sources: InspirationSource[]; items: Record<string, InspirationItem> }

const fetchWithTimeout = (url: string, ms: number, init: RequestInit = {}) =>
  fetch(url, { ...init, headers: { 'user-agent': USER_AGENT, ...init.headers }, signal: AbortSignal.timeout(ms) })

function decodeEntities(value: string) {
  return value.replace(/^\s*<!\[CDATA\[([\s\S]*)\]\]>\s*$/, '$1')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code))).replace(/&amp;/g, '&')
}

/** Board URL (any Pinterest host, pin.it short link or .rss) → owner/board, or a German error. */
async function parseBoardUrl(input: string): Promise<{ owner: string; board: string }> {
  let url: URL
  try {
    url = new URL(input.trim().startsWith('http') ? input.trim() : `https://${input.trim()}`)
  } catch {
    throw new HttpError(400, 'Das ist kein gültiger Link. Bitte den Link eines Pinterest-Boards einfügen.')
  }
  // pin.it short links redirect (with a few hops) to the board.
  for (let hop = 0; url.hostname === 'pin.it' && hop < 5; hop++) {
    const response = await fetchWithTimeout(url.href, FEED_TIMEOUT_MS, { redirect: 'manual' }).catch(() => undefined)
    const next = response?.headers.get('location')
    if (!next) throw new HttpError(400, 'Der Kurzlink konnte nicht aufgelöst werden.')
    url = new URL(next, url)
    if (url.hostname !== 'pin.it' && !PINTEREST_HOST.test(url.hostname)) throw new HttpError(400, 'Der Kurzlink führt nicht zu Pinterest.')
  }
  if (url.protocol !== 'https:' || !PINTEREST_HOST.test(url.hostname)) {
    throw new HttpError(400, 'Nur Pinterest-Links werden unterstützt (pinterest.com/<name>/<board>/).')
  }
  const parts = url.pathname.split('/').filter(Boolean).map((part) => decodeURIComponent(part))
  if (parts.length && parts.at(-1)!.endsWith('.rss')) parts[parts.length - 1] = parts.at(-1)!.slice(0, -4)
  if (parts[0] === 'pin') throw new HttpError(400, 'Das ist ein einzelner Pin. Bitte den Link des Boards einfügen.')
  if (parts.length === 3) throw new HttpError(400, 'Board-Bereiche werden nicht unterstützt – bitte den Link des ganzen Boards verwenden.')
  if (parts.length !== 2 || RESERVED.has(parts[0]) || parts.some((part) => !/^[\p{L}\p{N}_.-]+$/u.test(part))) {
    throw new HttpError(400, 'Bitte den Link eines Boards einfügen, z. B. pinterest.com/<name>/<board>/.')
  }
  return { owner: parts[0], board: parts[1] }
}

/** A pin as listed by the feed or the board widget; `fingerprint` identifies its image across both. */
type FeedPin = { pinId: string; link: string; title: string; image: string; fingerprint: string }
/** Board metadata from the widgets (id, name, path, pin count). */
type WidgetBoard = Omit<PinterestBoard, 'connected'>

const canonicalUrl = (owner: string, slug: string) => `https://www.pinterest.com/${owner}/${slug}/`
const feedUrl = (owner: string, slug: string) => `https://www.pinterest.com/${encodeURIComponent(owner)}/${encodeURIComponent(slug)}.rss`
/** owner/board of a canonical board URL. */
function boardPath(url: string) {
  const [owner = '', slug = ''] = new URL(url).pathname.split('/').filter(Boolean).map((part) => decodeURIComponent(part))
  return { owner, slug }
}

/** CDN path hash shared by all renditions of a pin image, e.g. "76/60/de/7660de45…" (RSS ids and widget ids differ). */
function fingerprintOf(src: string) {
  return src.match(/^https:\/\/i\.pinimg\.com\/(?:\d+x|originals)\/([0-9a-f]{2}\/[0-9a-f]{2}\/[0-9a-f]{2}\/[0-9a-f]{32})\./)?.[1]
}

/**
 * The public board widget lists up to 50 newest pins (the RSS feed only ~25) with numeric ids.
 * Undocumented, so the sync falls back to the RSS feed when it fails.
 */
async function fetchWidgetPins(boardUrl: string): Promise<{ pins: FeedPin[]; board?: WidgetBoard }> {
  const { owner, slug } = boardPath(boardUrl)
  const data = await fetchWidget(`boards/${encodeURIComponent(owner)}/${encodeURIComponent(slug)}/pins/`)
  if (!Array.isArray(data.pins)) throw new Error('Unerwartete Antwort des Board-Widgets.')
  return { pins: data.pins.flatMap(widgetPin), board: widgetBoard(data.board) }
}

async function fetchWidget(path: string) {
  const response = await fetchWithTimeout(`https://widgets.pinterest.com/v3/pidgets/${path}`, FEED_TIMEOUT_MS)
  if (response.status === 404) throw new BoardMissing(MISSING_BOARD)
  if (!response.ok) throw new Error(`Pinterest-Widget antwortet mit ${response.status}.`)
  const body: unknown = await response.json()
  if (!isObject(body) || !isObject(body.data)) throw new Error('Unerwartete Antwort des Pinterest-Widgets.')
  return body.data
}

function widgetPin(pin: unknown): FeedPin[] {
  if (!isObject(pin) || !isObject(pin.images)) return []
  const pinId = typeof pin.id === 'string' || typeof pin.id === 'number' ? String(pin.id) : ''
  const largest = Object.values(pin.images).filter(isObject)
    .filter((image): image is Record<string, unknown> & { url: string } => typeof image.url === 'string')
    .sort((a, b) => (Number(b.width) || 0) - (Number(a.width) || 0))[0]
  const fingerprint = largest && fingerprintOf(largest.url)
  if (!/^\d+$/.test(pinId) || !largest || !fingerprint) return []
  const title = typeof pin.description === 'string' ? pin.description.trim().slice(0, 200) : ''
  return [{ pinId, link: `https://www.pinterest.com/pin/${pinId}/`, title, image: largest.url, fingerprint }]
}

function widgetBoard(value: unknown): WidgetBoard | undefined {
  if (!isObject(value)) return
  const id = typeof value.id === 'string' || typeof value.id === 'number' ? String(value.id) : ''
  const parts = typeof value.url === 'string' ? value.url.split('/').filter(Boolean) : []
  if (!/^\d+$/.test(id) || parts.length !== 2) return
  let owner: string
  let slug: string
  try {
    ;[owner, slug] = parts.map((part) => decodeURIComponent(part))
  } catch {
    return
  }
  const thumbnail = typeof value.image_thumbnail_url === 'string' && value.image_thumbnail_url.startsWith('https://i.pinimg.com/')
    ? value.image_thumbnail_url : undefined
  return {
    id, url: canonicalUrl(owner, slug), name: typeof value.name === 'string' ? decodeEntities(value.name).trim().slice(0, 120) : slug,
    pinCount: Math.max(0, Math.round(Number(value.pin_count) || 0)), ...(thumbnail ? { thumbnail } : {}),
  }
}

/** The public boards a user pinned to recently (the user widget lists their ~50 newest pins with board). */
async function fetchUserBoards(user: string): Promise<{ name: string; boards: WidgetBoard[] }> {
  const data = await fetchWidget(`users/${encodeURIComponent(user)}/pins/`).catch((error: unknown) => {
    throw error instanceof BoardMissing ? new HttpError(404, `Pinterest-Nutzer „${user}“ nicht gefunden.`) : error
  })
  const boards = new Map<string, WidgetBoard>()
  for (const pin of Array.isArray(data.pins) ? data.pins : []) {
    const board = isObject(pin) ? widgetBoard(pin.board) : undefined
    // Pinterest's internal collage board has neither feed nor widget.
    if (board && !boards.has(board.id) && !board.url.endsWith('/_collage_items/')) boards.set(board.id, board)
  }
  const name = isObject(data.user) && typeof data.user.full_name === 'string' ? data.user.full_name.trim() : ''
  return { name: name || user, boards: [...boards.values()] }
}

/** A user name or profile link (pinterest.com/<name>/) → the name. */
function parseUser(input: string) {
  const value = input.trim().replace(/^@/, '')
  if (USER_NAME.test(value)) return value
  try {
    const url = new URL(value.startsWith('http') ? value : `https://${value}`)
    const [user] = url.pathname.split('/').filter(Boolean)
    if (PINTEREST_HOST.test(url.hostname) && user && USER_NAME.test(user) && !RESERVED.has(user)) return user
  } catch { /* Not a URL either. */ }
  throw new HttpError(400, 'Bitte einen Pinterest-Namen oder Profil-Link angeben.')
}

async function fetchFeedPins(feed: string) {
  const response = await fetchWithTimeout(feed, FEED_TIMEOUT_MS)
  if (response.status === 404) throw new BoardMissing(MISSING_BOARD)
  if (!response.ok) throw new Error(`Pinterest antwortet mit ${response.status}.`)
  return parseFeed(await response.text()).pins
}

function parseFeed(xml: string): { title: string; pins: FeedPin[] } {
  if (!/<rss[\s>]/.test(xml)) throw new Error('Keine gültige RSS-Antwort von Pinterest.')
  const title = decodeEntities(xml.match(/<channel>[\s\S]*?<title>([\s\S]*?)<\/title>/)?.[1] ?? '').trim()
  const pins = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].flatMap(([, item]): FeedPin[] => {
    const tag = (name: string) => decodeEntities(item.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`))?.[1] ?? '').trim()
    const pinId = (tag('link') || tag('guid')).match(/\/pin\/([^/?#]+)/)?.[1]
    const src = tag('description').match(/<img[^>]+src="([^"]+)"/)?.[1]
    if (!pinId || !src) return []
    let image: URL
    try {
      image = new URL(src)
    } catch {
      return []
    }
    const fingerprint = fingerprintOf(image.href)
    if (!fingerprint) return []
    return [{ pinId, link: `https://www.pinterest.com/pin/${pinId}/`, title: tag('title').slice(0, 200), image: image.href, fingerprint }]
  })
  return { title, pins }
}

/** Pinterest's CDN answers 403 (sometimes 404) for a rendition that does not exist. */
class ImageMissing extends Error {}

/** The feed's 236 px thumbnails exist in larger renditions on the same CDN path. */
const largeImage = (src: string) => src.replace(/^https:\/\/i\.pinimg\.com\/\d+x\//, 'https://i.pinimg.com/736x/')

/**
 * The uploaded original of a pin, else the largest rendition available. Renditions are always
 * .jpg and at most 736 px wide; the original keeps the format it was uploaded in, which the feed
 * does not tell, so the formats are tried in order of frequency.
 */
async function downloadPin(pin: FeedPin, log: (message: string) => void) {
  for (const extension of ['jpg', 'png', 'webp', 'gif']) {
    try {
      return await download(`https://i.pinimg.com/originals/${pin.fingerprint}.${extension}`)
    } catch (error) {
      if (error instanceof ImageMissing) continue
      // Too large, unreadable or a network problem: another format will not help.
      log(`Slate inspiration: pin ${pin.pinId} – Original nicht ladbar, nehme 736 px (${error instanceof Error ? error.message : String(error)})`)
      break
    }
  }
  return download(largeImage(pin.image)).catch(() => download(pin.image))
}

async function download(url: string) {
  const response = await fetchWithTimeout(url, IMAGE_TIMEOUT_MS)
  if (response.status === 403 || response.status === 404) throw new ImageMissing(`Bild nicht ladbar (${response.status}).`)
  if (!response.ok) throw new Error(`Bild nicht ladbar (${response.status}).`)
  if (new URL(response.url).hostname !== 'i.pinimg.com') throw new Error('Unerwartete Weiterleitung.')
  const mimeType = (response.headers.get('content-type') ?? '').split(';')[0].trim()
  const extension = MIME_EXTENSION[mimeType]
  if (!extension) throw new Error(`Kein unterstütztes Bildformat (${mimeType || 'unbekannt'}).`)
  const length = Number(response.headers.get('content-length'))
  if (length > MAX_IMAGE_BYTES) throw new Error('Bild ist zu groß.')
  const data = Buffer.from(await response.arrayBuffer())
  if (data.length > MAX_IMAGE_BYTES) throw new Error('Bild ist zu groß.')
  const size = imageSize(data)
  if (!size || size.w < 1 || size.h < 1 || size.w * size.h > 100_000_000) throw new Error('Bildgröße nicht lesbar.')
  return { data, mimeType, extension, ...size }
}

/** A board link → canonical URL, feed and title; checks that the board is public. */
async function resolveBoard(input: string) {
  const { owner, board: slug } = await parseBoardUrl(input)
  const feed = feedUrl(owner, slug)
  const probe = await fetchWithTimeout(feed, FEED_TIMEOUT_MS).catch(() => undefined)
  if (!probe) throw new HttpError(502, 'Pinterest ist gerade nicht erreichbar.')
  if (probe.status === 404) throw new HttpError(404, 'Board nicht gefunden. Ist es öffentlich? Geheime Boards haben keinen Feed.')
  if (!probe.ok) throw new HttpError(502, `Pinterest antwortet mit ${probe.status}.`)
  try {
    return { owner, slug, url: canonicalUrl(owner, slug), feed, title: parseFeed(await probe.text()).title || slug }
  } catch (error) {
    throw new HttpError(502, error instanceof Error ? error.message : String(error))
  }
}

const defaultFrame = (name: string) => `Pinterest · ${name}`

/** Points a source at another board address; a frame still named after the old board follows the name. */
function relocate(source: InspirationSource, next: { url: string; name: string }) {
  const { owner, slug } = boardPath(next.url)
  if (source.frame === defaultFrame(source.name)) source.frame = defaultFrame(next.name)
  Object.assign(source, { url: next.url, feed: feedUrl(owner, slug), name: next.name })
}

export function createInspiration(directory: string, assetsDirectory: string, bridge: Bridge, notify: () => void, log: (message: string) => void) {
  const file = join(directory, 'inspiration.json')
  let state: State = { sources: [], items: {} }
  let loaded: Promise<void> | undefined
  // After a server restart the old instance's in-flight syncs must not write over the new one's state.
  let closed = false
  let saving = Promise.resolve()
  const syncing = new Map<string, Promise<InspirationSyncResult>>()
  const placing = new Map<string, Promise<number>>()
  const helloTimers = new Map<string, NodeJS.Timeout>()

  function load() {
    loaded ??= readFile(file, 'utf8').then((content) => {
      const parsed = JSON.parse(content) as Partial<State>
      state = { sources: Array.isArray(parsed.sources) ? parsed.sources : [], items: isObject(parsed.items) ? parsed.items as State['items'] : {} }
    }, (error: unknown) => {
      if (!isMissing(error)) log(`Slate inspiration: ${String(error)}`)
    })
    return loaded
  }

  function save() {
    if (closed) return Promise.resolve()
    const content = `${JSON.stringify(state, null, 2)}\n`
    saving = saving.then(async () => {
      await mkdir(directory, { recursive: true })
      const temporary = join(directory, `.inspiration-${randomUUID()}.tmp`)
      try {
        await writeFile(temporary, content)
        await rename(temporary, file)
      } finally {
        await rm(temporary, { force: true })
      }
    }).catch((error: unknown) => log(`Slate inspiration: could not save (${String(error)})`))
    notify()
    return saving
  }

  function sourceState(source: InspirationSource): InspirationSourceState {
    const items = Object.values(state.items).filter((item) => item.sourceId === source.id)
    const cover = items.filter((item) => item.src && (item.status === 'placed' || item.status === 'ready'))
      .sort((a, b) => b.at.localeCompare(a.at))[0]?.src
    return {
      ...source,
      placed: items.filter((item) => item.status === 'placed').length,
      pending: items.filter((item) => item.status === 'ready').length,
      failed: items.filter((item) => item.status === 'failed').length,
      syncing: syncing.has(source.id),
      owner: boardPath(source.url).owner,
      ...(cover ? { cover } : {}),
    }
  }

  /** Places downloaded images of a board through its open tab; one run per board at a time. */
  function place(board: string): Promise<number> {
    const previous = placing.get(board) ?? Promise.resolve(0)
    const next = previous.then(async () => {
      const ready = Object.values(state.items).filter((item) => item.board === board && item.status === 'ready')
      if (closed || !ready.length || !bridge.connected(board)) return 0
      let placed = 0
      for (const source of state.sources.filter((entry) => entry.board === board)) {
        const items = ready.filter((item) => item.sourceId === source.id)
        if (!items.length) continue
        const result = await bridge.run(board, 'place-inspiration', {
          source: source.id, frame: source.frame, url: source.url,
          items: items.map(({ key, src, w, h, mimeType, title, link }) => ({ key, src, w, h, mimeType, title, link })),
        })
        if (!result.ok) {
          log(`Slate inspiration: placing on "${board}" failed (${result.error})`)
          continue
        }
        const done = new Set((result.result as { keys?: string[] } | undefined)?.keys ?? [])
        for (const item of items) if (done.has(item.key)) state.items[item.key] = { ...item, status: 'placed' }
        placed += done.size
      }
      if (placed) await save()
      return placed
    }).catch((error: unknown) => {
      log(`Slate inspiration: ${String(error)}`)
      return 0
    })
    placing.set(board, next)
    return next
  }

  async function syncSource(source: InspirationSource): Promise<InspirationSyncResult> {
    const result: InspirationSyncResult = { found: 0, added: 0, skipped: 0, failed: 0, placed: 0 }
    try {
      let [widget, feed] = await Promise.allSettled([fetchWidgetPins(source.url), fetchFeedPins(source.feed)])
      // A board renamed on Pinterest keeps its id: find it among the owner's boards and follow it once.
      if (widget.status === 'rejected' && feed.status === 'rejected' && feed.reason instanceof BoardMissing && source.boardId) {
        const moved = await fetchUserBoards(boardPath(source.url).owner)
          .then(({ boards }) => boards.find((board) => board.id === source.boardId), () => undefined)
        if (moved && moved.url.toLowerCase() !== source.url.toLowerCase()) {
          result.moved = { from: source.name, to: moved.name }
          log(`Slate inspiration: ${source.id} moved to ${moved.url}`)
          relocate(source, moved)
          ;[widget, feed] = await Promise.allSettled([fetchWidgetPins(source.url), fetchFeedPins(source.feed)])
        }
      }
      if (widget.status === 'rejected' && feed.status === 'rejected') throw feed.reason
      if (widget.status === 'rejected') log(`Slate inspiration: ${source.id} – ${String(widget.reason)} (nur RSS)`)
      const board = widget.status === 'fulfilled' ? widget.value.board : undefined
      if (board) {
        if (board.name && board.name !== source.name) relocate(source, { url: source.url, name: board.name })
        Object.assign(source, { boardId: board.id, pinCount: board.pinCount })
      }
      const widgetPins = widget.status === 'fulfilled' ? widget.value.pins : []
      const feedPins = feed.status === 'fulfilled' ? feed.value : []
      // Items saved before fingerprints existed learn theirs from the feed (same pin token).
      for (const pin of feedPins) {
        const item = state.items[`${source.id}:${pin.pinId}`]
        if (item && !item.fingerprint) item.fingerprint = pin.fingerprint
      }
      // One entry per image; a placed/ready entry wins over a skipped or failed one of the same image.
      const known = new Map<string, InspirationItem>()
      for (const item of Object.values(state.items)) {
        if (item.sourceId !== source.id || !item.fingerprint) continue
        const other = known.get(item.fingerprint)
        if (!other || (['skipped', 'failed'].includes(other.status) && ['placed', 'ready'].includes(item.status))) known.set(item.fingerprint, item)
      }
      const unique = new Set<string>()
      const pins = [...widgetPins, ...feedPins].filter((pin) => !unique.has(pin.fingerprint) && unique.add(pin.fingerprint))
      result.found = pins.length
      // Pins deleted on Pinterest: only certain when the widget listed the whole board. Back again → restored.
      const complete = !!board && widgetPins.length >= board.pinCount
      for (const item of Object.values(state.items)) {
        if (item.sourceId !== source.id || !item.fingerprint) continue
        if (item.status === 'removed' && unique.has(item.fingerprint)) {
          item.status = item.removedFrom ?? 'placed'
          delete item.removedFrom
        } else if (complete && (item.status === 'placed' || item.status === 'ready') && !unique.has(item.fingerprint)) {
          item.removedFrom = item.status
          item.status = 'removed'
          result.removed = (result.removed ?? 0) + 1
        }
      }
      // Everything not placed yet is due – including pins an older version skipped on the first sync.
      const due = pins.flatMap((pin) => {
        const item = known.get(pin.fingerprint) ?? state.items[`${source.id}:${pin.pinId}`]
        const open = !item || item.status === 'skipped' || (item.status === 'failed' && (item.attempts ?? 0) < MAX_ATTEMPTS)
        return open ? [{ pin, key: item?.key ?? `${source.id}:${pin.pinId}`, previous: item }] : []
      })
      const now = new Date().toISOString()
      // Oldest first, so the frame reads in saving order.
      for (const { pin, key, previous } of due.reverse()) {
        if (closed) break
        try {
          const image = await downloadPin(pin, log)
          const name = `pinterest-${createHash('sha256').update(`${source.id}:${pin.fingerprint}`).digest('hex').slice(0, 16)}.${image.extension}`
          const target = join(assetsDirectory, source.board, name)
          await mkdir(join(assetsDirectory, source.board), { recursive: true })
          const temporary = `${target}.${randomUUID()}.tmp`
          await writeFile(temporary, image.data)
          await rename(temporary, target)
          state.items[key] = { key, sourceId: source.id, pinId: pin.pinId, fingerprint: pin.fingerprint, board: source.board,
            status: 'ready', link: pin.link, title: pin.title, src: `/assets/${source.board}/${name}`, w: image.w, h: image.h,
            mimeType: image.mimeType, at: now }
          result.added++
        } catch (error) {
          state.items[key] = { key, sourceId: source.id, pinId: pin.pinId, fingerprint: pin.fingerprint, board: source.board,
            status: 'failed', link: pin.link, title: pin.title, attempts: (previous?.status === 'failed' ? previous.attempts ?? 0 : 0) + 1, at: now }
          result.failed++
          log(`Slate inspiration: pin ${pin.pinId} – ${error instanceof Error ? error.message : String(error)}`)
        }
      }
      Object.assign(source, { lastSync: now, lastError: undefined })
    } catch (error) {
      result.error = error instanceof Error && error.name !== 'TimeoutError' ? error.message : 'Pinterest antwortet nicht.'
      Object.assign(source, { lastSync: new Date().toISOString(), lastError: result.error })
    }
    await save()
    result.placed = await place(source.board)
    return result
  }

  function sync(source: InspirationSource) {
    let running = syncing.get(source.id)
    if (!running) {
      running = syncSource(source).finally(() => {
        syncing.delete(source.id)
        notify()
      })
      syncing.set(source.id, running)
      notify()
    }
    return running
  }

  // Poll due sources once a minute; the feeds themselves are only fetched every `pollMinutes`.
  const timer = setInterval(() => {
    void load().then(() => {
      const now = Date.now()
      for (const source of state.sources) {
        const last = source.lastSync ? Date.parse(source.lastSync) : 0
        if (source.enabled && now - last >= source.pollMinutes * 60_000) void sync(source)
      }
    })
  }, 60_000)
  // Sync soon after start; place waiting images when a board's tab shows up.
  const startup = setTimeout(() => void load().then(() => {
    for (const source of state.sources) if (source.enabled) void sync(source)
  }), 5_000)
  const stopHello = bridge.onHello((board) => {
    if (helloTimers.has(board)) return
    helloTimers.set(board, setTimeout(() => {
      helloTimers.delete(board)
      if (Object.values(state.items).some((item) => item.board === board && item.status === 'ready')) void place(board)
    }, 1_500))
  })

  function list(board?: string) {
    return state.sources.filter((source) => !board || source.board === board).map(sourceState)
  }

  async function readBody(request: IncomingMessage) {
    try {
      const body = JSON.parse((await readBytes(request, 64 * 1024)).toString('utf8') || '{}')
      if (!isObject(body)) throw new Error()
      return body
    } catch {
      throw new HttpError(400, 'Ungültiger JSON-Body.')
    }
  }

  function findSource(id: string) {
    const source = state.sources.find((entry) => entry.id === id)
    if (!source) throw new HttpError(404, `Quelle „${id}“ nicht gefunden.`)
    return source
  }

  async function handle(request: IncomingMessage, response: ServerResponse, path: string) {
    await load()
    const url = new URL(request.url ?? '/', 'http://localhost')
    const [section, id, extra] = path.split('/').filter(Boolean)
    if (extra !== undefined) throw new HttpError(404, 'Unbekannte Ressource.')

    if (!section) {
      if (request.method !== 'GET') return methodNotAllowed(response, 'GET')
      return sendJson(response, 200, list(url.searchParams.get('board') ?? undefined))
    }

    if (section === 'images' && !id) {
      if (request.method !== 'GET') return methodNotAllowed(response, 'GET')
      const sourceId = url.searchParams.get('source')
      const board = url.searchParams.get('board')
      const names = new Map(state.sources.map((source) => [source.id, source.name]))
      const images: InspirationImage[] = Object.values(state.items)
        .filter((item) => item.src && item.w && item.h && (item.status === 'placed' || item.status === 'ready')
          && names.has(item.sourceId) && (!sourceId || item.sourceId === sourceId) && (!board || item.board === board))
        .sort((a, b) => b.at.localeCompare(a.at))
        .map((item) => ({
          key: item.key, sourceId: item.sourceId, source: names.get(item.sourceId) ?? '', board: item.board,
          src: item.src!, w: item.w!, h: item.h!, title: decodeEntities(item.title), link: item.link, at: item.at,
        }))
      return sendJson(response, 200, images)
    }

    if (section === 'sources' && !id) {
      if (request.method !== 'POST') return methodNotAllowed(response, 'POST')
      const body = await readBody(request)
      const board = typeof body.board === 'string' ? body.board : ''
      if (!isBoardName(board)) throw new HttpError(400, 'Ungültiger Board-Name.')
      const { owner, slug, url: canonical, feed, title: name } = await resolveBoard(typeof body.url === 'string' ? body.url : '')
      const existing = state.sources.find((source) => source.url.toLowerCase() === canonical.toLowerCase() && source.board === board)
      if (existing) return sendJson(response, 200, sourceState(existing))
      const taken = new Set(state.sources.map((source) => source.id))
      const base = `pinterest-${owner}-${slug}`.toLowerCase().replace(/[^a-z0-9-]+/g, '-').slice(0, 56)
      let sourceId = base
      for (let i = 2; taken.has(sourceId); i++) sourceId = `${base}-${i}`
      const frame = typeof body.frame === 'string' && body.frame.trim() ? body.frame.trim().slice(0, 80) : defaultFrame(name)
      const minutes = Number(body.pollMinutes)
      const source: InspirationSource = {
        id: sourceId, type: 'pinterest', url: canonical, feed, name, board, frame,
        pollMinutes: Number.isFinite(minutes) ? Math.min(24 * 60, Math.max(5, Math.round(minutes))) : INSPIRATION_POLL_MINUTES,
        enabled: true, addedAt: new Date().toISOString(),
      }
      state.sources.push(source)
      await save()
      const result = await sync(source)
      return sendJson(response, 201, { ...sourceState(source), result })
    }

    if (section === 'sources' && id) {
      const source = findSource(id)
      if (request.method === 'DELETE') {
        state.sources = state.sources.filter((entry) => entry !== source)
        for (const [key, item] of Object.entries(state.items)) if (item.sourceId === source.id) delete state.items[key]
        await save()
        return sendJson(response, 200, { removed: source.id })
      }
      if (request.method === 'PATCH') {
        const body = await readBody(request)
        // Relink: the board got a new address (renamed) or the user picks another board for this frame.
        const target = typeof body.url === 'string' && body.url.trim() ? await resolveBoard(body.url) : undefined
        if (target && target.url.toLowerCase() !== source.url.toLowerCase()) {
          const other = state.sources.find((entry) => entry !== source && entry.board === source.board
            && entry.url.toLowerCase() === target.url.toLowerCase())
          if (other) throw new HttpError(409, `„${other.name}“ ist auf diesem Board schon verbunden.`)
          relocate(source, { url: target.url, name: target.title })
          delete source.boardId
          delete source.pinCount
          delete source.lastError
        }
        if (typeof body.enabled === 'boolean') source.enabled = body.enabled
        if (typeof body.frame === 'string' && body.frame.trim()) source.frame = body.frame.trim().slice(0, 80)
        const minutes = Number(body.pollMinutes)
        if (body.pollMinutes !== undefined && Number.isFinite(minutes)) source.pollMinutes = Math.min(24 * 60, Math.max(5, Math.round(minutes)))
        await save()
        if (!target) return sendJson(response, 200, sourceState(source))
        const result = await sync(source)
        return sendJson(response, 200, { ...sourceState(source), result })
      }
      return methodNotAllowed(response, 'PATCH, DELETE')
    }

    if (section === 'discover' && !id) {
      if (request.method !== 'GET') return methodNotAllowed(response, 'GET')
      const user = parseUser(url.searchParams.get('user') ?? '')
      const { name, boards } = await fetchUserBoards(user)
      const discovery: PinterestDiscovery = {
        user, name,
        boards: boards.map((board) => {
          const source = state.sources.find((entry) => entry.boardId === board.id || entry.url.toLowerCase() === board.url.toLowerCase())
          return source ? { ...board, connected: source.id } : board
        }),
      }
      return sendJson(response, 200, discovery)
    }

    if (section === 'sync') {
      if (request.method !== 'POST') return methodNotAllowed(response, 'POST')
      const board = url.searchParams.get('board')
      const sources = id ? [findSource(id)] : state.sources.filter((source) => source.enabled && (!board || source.board === board))
      const results = await Promise.all(sources.map(async (source) => ({ id: source.id, ...(await sync(source)) })))
      return sendJson(response, 200, results)
    }

    throw new HttpError(404, 'Unbekannte Ressource.')
  }

  /** Pinterest sources of a Slate board and their pins leave with it (board deleted → trash). */
  async function detachBoard(board: string) {
    await load()
    const sources = state.sources.filter((source) => source.board === board)
    const ids = new Set(sources.map((source) => source.id))
    // Running syncs would write into the board's folder again.
    await Promise.allSettled([...ids].map((id) => syncing.get(id)))
    await placing.get(board)?.catch(() => 0)
    const items = Object.values(state.items).filter((item) => ids.has(item.sourceId) || item.board === board)
    state.sources = state.sources.filter((source) => !ids.has(source.id))
    for (const item of items) delete state.items[item.key]
    if (sources.length || items.length) await save()
    return { sources, items }
  }

  /** Puts sources back (board restored); `from` is the board's name when it was deleted. */
  async function attachBoard(board: string, detached: { sources: InspirationSource[]; items: InspirationItem[] }, from: string) {
    await load()
    const move = (src?: string) => src?.startsWith(`/assets/${from}/`) ? `/assets/${board}/${src.slice(`/assets/${from}/`.length)}` : src
    const known = new Set(state.sources.map((source) => source.id))
    for (const source of detached.sources) if (!known.has(source.id)) state.sources.push({ ...source, board })
    for (const item of detached.items) state.items[item.key] ??= { ...item, board, ...(item.src ? { src: move(item.src) } : {}) }
    if (detached.sources.length || detached.items.length) await save()
  }

  async function renameBoard(from: string, to: string) {
    await attachBoard(to, await detachBoard(from), from)
  }

  async function sourceCount(board: string) {
    await load()
    return state.sources.filter((source) => source.board === board).length
  }

  return {
    handle,
    detachBoard,
    attachBoard,
    renameBoard,
    sourceCount,
    close() {
      closed = true
      clearInterval(timer)
      clearTimeout(startup)
      stopHello()
      for (const pending of helloTimers.values()) clearTimeout(pending)
    },
  }
}
