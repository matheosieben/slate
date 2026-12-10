// Clipboard history: images copied anywhere on the Mac, kept for a while (see server/clipboard.ts).

export const CLIPBOARD_CHANGED = 'slate:clipboard-changed'
/** Every clipboard API request carries this header; with the origin check it keeps other sites out. */
export const CLIPBOARD_HEADER = 'x-slate-clipboard'
export const CLIPBOARD_KEEP_DAYS = 7
export const CLIPBOARD_MAX_ENTRIES = 80

export type ClipboardEntry = {
  id: string
  /** File in `clipboard/`, served at `url`; `path` is the absolute file (for agents). */
  file: string
  url: string
  path: string
  w: number
  h: number
  /** Last time it was copied (ms). */
  at: number
  /** File name when an image file was copied in the Finder, else empty. */
  name: string
  kind: 'image' | 'file'
  bytes: number
}

export type ClipboardState = {
  /** False when the watcher cannot run (not macOS, osascript missing or failing). */
  available: boolean
  /** Paused by the user when false. */
  enabled: boolean
  /** Watcher is running right now. */
  watching: boolean
  error?: string
  keepDays: number
  entries: ClipboardEntry[]
}

/** An entry imported into a board's assets (for the canvas and as a generation reference). */
export type ClipboardImport = { src: string; w: number; h: number; name: string; mimeType: string }
