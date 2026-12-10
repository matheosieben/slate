// Inspiration sync: public Pinterest boards (board widget + RSS feed) flow into a frame on a Slate board.

export const INSPIRATION_CHANGED = 'slate:inspiration-changed'

export type InspirationSource = {
  id: string
  type: 'pinterest'
  /** Canonical board URL, e.g. https://www.pinterest.com/<user>/<board>/ */
  url: string
  feed: string
  /** Board title from the feed. */
  name: string
  /** Slate board the images go to, and the frame there. */
  board: string
  frame: string
  pollMinutes: number
  enabled: boolean
  addedAt: string
  lastSync?: string
  lastError?: string
  /** Pinterest's numeric board id (stable when the board is renamed), from the board widget. */
  boardId?: string
  /** Pins on the board according to Pinterest. */
  pinCount?: number
}

/**
 * `skipped`: left out by the first sync of an older version; picked up again by the next sync.
 * `removed`: no longer on the Pinterest board (only detected when the whole board was listed);
 * hidden from „Bilder“, its canvas copy stays.
 */
export type InspirationStatus = 'ready' | 'placed' | 'skipped' | 'failed' | 'removed'

export type InspirationItem = {
  key: string
  sourceId: string
  pinId: string
  /** CDN image hash; the same pin has different ids in the RSS feed and the board widget. */
  fingerprint?: string
  board: string
  status: InspirationStatus
  link: string
  title: string
  src?: string
  w?: number
  h?: number
  mimeType?: string
  attempts?: number
  /** Status before the pin was removed on Pinterest; restored when it comes back. */
  removedFrom?: 'ready' | 'placed'
  at: string
}

/** A downloaded pin for the „Bilder“ panel and agents (newest first). */
export type InspirationImage = {
  key: string
  sourceId: string
  source: string
  board: string
  src: string
  w: number
  h: number
  title: string
  link: string
  at: string
}

/** What the UI and the CLI see per source. */
export type InspirationSourceState = InspirationSource & {
  placed: number; pending: number; failed: number; syncing: boolean
  /** Pinterest user name from the board URL. */
  owner: string
  /** Local file of the newest downloaded pin (cover in the board list). */
  cover?: string
}

export type InspirationSyncResult = {
  found: number; added: number; skipped: number; failed: number; placed: number
  /** Pins deleted on Pinterest since the last sync. */
  removed?: number
  /** The board was renamed on Pinterest and followed to its new address. */
  moved?: { from: string; to: string }
  error?: string
}

/** A public board of a Pinterest user (from the user's newest pins), for „Weitere Boards“. */
export type PinterestBoard = {
  id: string
  name: string
  url: string
  pinCount: number
  /** Small cover image on Pinterest's CDN. */
  thumbnail?: string
  /** Source id when this board is already connected. */
  connected?: string
}

export type PinterestDiscovery = { user: string; name: string; boards: PinterestBoard[] }

export const INSPIRATION_POLL_MINUTES = 15
