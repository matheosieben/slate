import type { Editor, TLShape } from 'tldraw'
import { brandBrainContextLines, type BrandKit } from '../../shared/brand'
import type { ChatMessage } from '../../shared/chat'
import { boardKitName, getCachedBrandKit } from '../brand/store'
import { shapeName } from '../ui/shapeNames'
import { PANEL_UPDATE_MARK, splitContext } from './thread'

/**
 * Persistent context tracking for the side chat panel:
 * - First Slate message in a thread sends board link, selection (and screenshot if any) + tools.
 * - Follow-up messages send nothing when board and selection didn't change, avoiding repeated
 *   `[Slate]` headers and duplicate selection screenshot uploads.
 * - When the board or selected layers change, only a compact update (+ fresh screenshot) is sent.
 */

const STORAGE_KEY = 'slate:panel-context-state:v1'
const MAX_STORED_THREADS = 120
const MAX_DESCENDANTS = 40

export type PanelContextSnapshot = {
  board: string
  selectionKey: string
}

type StoredPanelSnapshots = Record<string, { at: number; snapshot: PanelContextSnapshot }>

function readAllSnapshots(): StoredPanelSnapshots {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as StoredPanelSnapshots : {}
  } catch {
    return {}
  }
}

export function readPanelSnapshot(threadId: string): PanelContextSnapshot | undefined {
  return readAllSnapshots()[threadId]?.snapshot
}

export function writePanelSnapshot(threadId: string, snapshot: PanelContextSnapshot) {
  try {
    const store = readAllSnapshots()
    store[threadId] = { at: Date.now(), snapshot }
    const entries = Object.entries(store)
    if (entries.length > MAX_STORED_THREADS) {
      entries.sort((a, b) => b[1].at - a[1].at)
      localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(entries.slice(0, MAX_STORED_THREADS))))
    } else {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(store))
    }
  } catch {
    /* Storage may be disabled or full. */
  }
}

function shapeDigest(shape: TLShape) {
  return JSON.stringify([shape.id, shape.type, Math.round(shape.x), Math.round(shape.y), Math.round(shape.rotation * 1000), shape.props, shape.meta?.note ?? '', shape.meta?.division ?? ''])
}

/** Stable signature of the current selection (including children of selected frames/groups). */
export function selectionSignature(editor: Editor): string {
  const selectedIds = editor.getSelectedShapeIds()
  if (!selectedIds.length) return ''
  const ids = [...editor.getShapeAndDescendantIds(selectedIds)].slice(0, MAX_DESCENDANTS)
  const parts: string[] = []
  for (const id of ids) {
    const shape = editor.getShape(id)
    if (shape) parts.push(shapeDigest(shape))
  }
  return parts.join('|')
}

function shapeNoteTag(shape: TLShape) {
  const note = typeof shape.meta?.note === 'string' ? shape.meta.note.trim() : ''
  const division = typeof shape.meta?.division === 'string' ? shape.meta.division.trim() : ''
  const parts: string[] = []
  if (division) parts.push(`Sparte: ${division}`)
  if (note) parts.push(`Notiz: „${note.slice(0, 180)}“`)
  return parts.length ? ` [${parts.join(' · ')}]` : ''
}

function shapeImageSrc(editor: Editor, shape: TLShape): string | undefined {
  if (shape.type !== 'image' || !shape.props.assetId) return undefined
  const asset = editor.getAsset(shape.props.assetId)
  return asset?.type === 'image' && asset.props.src ? asset.props.src : undefined
}

function selectionLine(editor: Editor) {
  const shapes = editor.getSelectedShapes()
  if (!shapes.length) return 'Auswahl: keine'
  const items = shapes.slice(0, 12).map((shape) => {
    const src = shapeImageSrc(editor, shape)
    return `„${shapeName(shape, editor.getShapeUtil(shape).getText(shape) ?? '')}“ (${shape.id}${src ? `, ${src}` : ''})${shapeNoteTag(shape)}`
  })
  return `Auswahl (${shapes.length}): ${items.join(', ')}${shapes.length > 12 ? ', …' : ''}`
}

function fullPanelContext(editor: Editor, board: string, kit: BrandKit | undefined) {
  const resolvedKit = kit ?? getCachedBrandKit(boardKitName(editor))
  return [
    `Gesendet aus Slate · Board „${board}“ · ${location.origin}/?board=${encodeURIComponent(board)}`,
    selectionLine(editor),
    `Slate-MCP für board "${board}": Gesamtbild mit overview, Referenzen adaptieren (Skill slate-adapt), UI studieren (Skill extract-taste), Entwürfe prüfen (Skill slate-review), Produktions-Kette (production_chain) & Effekt-Studio (effect). Generiere Bilder erst nach OK.`,
    ...brandBrainContextLines(resolvedKit),
  ].join('\n')
}

function hasAnySlateHistory(messages: ChatMessage[]) {
  return messages.some((entry) => entry.role === 'user' && splitContext(entry.text).context.length > 0)
}

function baselineFromHistory(messages: ChatMessage[], board: string): PanelContextSnapshot | undefined {
  for (let i = messages.length - 1; i >= 0; i--) {
    const entry = messages[i]
    if (entry.role !== 'user') continue
    const { context } = splitContext(entry.text)
    if (!context) continue
    const match = /Board (?:gewechselt: )?„([^“]+)“/.exec(context)
    return { board: match?.[1] ?? board, selectionKey: '' }
  }
  return undefined
}

export type PanelContextPlan = {
  context: string
  initial: boolean
  needsScreenshot: boolean
  snapshot: PanelContextSnapshot
  willSend: boolean
}

export function planPanelContext(editor: Editor, board: string, { thread, messages, enabled, kit }: {
  thread?: string; messages?: ChatMessage[]; enabled: boolean; kit?: BrandKit
}): PanelContextPlan {
  const snapshot: PanelContextSnapshot = { board, selectionKey: selectionSignature(editor) }
  if (!enabled) {
    return { context: '', initial: false, needsScreenshot: false, snapshot, willSend: false }
  }
  const hasSelection = snapshot.selectionKey.length > 0
  const stored = thread ? readPanelSnapshot(thread) : undefined
  const first = !thread || (!stored && messages !== undefined && !hasAnySlateHistory(messages))

  if (first) {
    return {
      context: fullPanelContext(editor, board, kit),
      initial: true,
      needsScreenshot: hasSelection,
      snapshot,
      willSend: true,
    }
  }

  const previous = stored ?? (messages ? baselineFromHistory(messages, board) : undefined)
  if (!previous) {
    // Thread exists, no stored snapshot and history still loading: only send selection if active.
    if (!hasSelection) return { context: '', initial: false, needsScreenshot: false, snapshot, willSend: false }
    return {
      context: [PANEL_UPDATE_MARK, selectionLine(editor)].join('\n'),
      initial: false,
      needsScreenshot: true,
      snapshot,
      willSend: true,
    }
  }

  const boardChanged = previous.board !== snapshot.board
  const selectionChanged = hasSelection && previous.selectionKey !== snapshot.selectionKey
  if (!boardChanged && !selectionChanged) {
    return { context: '', initial: false, needsScreenshot: false, snapshot, willSend: false }
  }

  const lines = [PANEL_UPDATE_MARK]
  if (boardChanged) lines.push(`Board gewechselt: „${board}“ · ${location.origin}/?board=${encodeURIComponent(board)}`)
  if (selectionChanged) lines.push(selectionLine(editor))
  return {
    context: lines.join('\n'),
    initial: false,
    needsScreenshot: selectionChanged,
    snapshot,
    willSend: true,
  }
}
