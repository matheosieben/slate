/**
 * Board history („Verlauf“): what was generated or created on a board – generate-card runs (PNG/SVG
 * with the agent's actual brief), taste extractions and agent work via MCP/CLI (HTML designs, images,
 * cut-outs, palettes, notes). Read by the side panel and by agents (`slate history`).
 */

export const HISTORY_CHANGED = 'slate:history'

export type HistoryKind = 'generate' | 'taste' | 'agent'

export type HistorySection = { label: string; text: string; mono?: boolean }

export type HistoryEntry = {
  id: string
  at: number
  kind: HistoryKind
  /** One line: the prompt, the taste title or what the agent did. */
  title: string
  /** Who made it: model and effort, „Claude“, „Codex“, „CLI“ … */
  by: string
  /** Results (and for agent entries, what was placed) as asset URLs. */
  images: string[]
  /** Reference images of a generation. */
  refs?: string[]
  /** Canvas shapes to show: the card that ran, or what the agent created. */
  shapes?: string[]
  /** Collapsible details: prompt, brief, settings, arguments. */
  sections: HistorySection[]
  /** Local files (absolute paths) – outputs, sidecars, taste folder. */
  files: string[]
  /** A page to open, e.g. the taste canvas or an HTML design. */
  link?: string
}

/**
 * Bridge commands that count as work worth listing in the history when an agent runs them. Card
 * operations (add/set/run) are left out: the generation itself appears with its own entry.
 */
export const HISTORY_COMMANDS: Record<string, string> = {
  'add-html': 'HTML-Entwurf angelegt',
  'html-write': 'HTML-Entwurf überarbeitet',
  'add-image': 'Bild platziert',
  'remove-background': 'Bild freigestellt',
  'extract-palette': 'Palette aus Bild extrahiert',
  'place-palette': 'Palette platziert',
  'notes-add': 'Notiz hinzugefügt',
  'area-add': 'Bereich angelegt',
  taste: 'Taste',
}
