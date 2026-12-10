import { atom, type Atom, type Editor, type TLShape, type TLShapeId } from 'tldraw'
import { isAssetUrl, type PipelineImage } from '../../shared/pipeline'
import { isNode, type PipelineNode } from '../pipeline/model'

/**
 * The board's notepads: notes with text and attached images, stored in the document's meta, so they
 * are saved, renamed, copied and deleted together with the board. A board has a main notepad
 * („Notizblock“) and any number of further ones (e.g. one per Bereich); each note names its pad.
 * The „Notizen“ panel switches between them, a Notizblock card shows the pad in its `meta.pad`.
 */

export type NoteImage = PipelineImage & { name?: string }
/**
 * `by`: author label of a note an agent wrote („Claude“); empty for the user's own notes.
 * `collapsed`: folded to its first line (saved with the board, so panel and card agree).
 */
/** `pad`: the notepad the note belongs to; absent = the main notepad. */
export type Note = { id: string; text: string; images: NoteImage[]; at: number; by?: string; collapsed?: boolean; pad?: string }
export type Notepad = { id: string; name: string }

export const MAX_NOTE_TEXT = 8000
export const MAX_NOTES = 600
export const MAX_NOTE_IMAGES = 16
export const MAX_PADS = 60
export const MAIN_PAD = 'main'
export const MAIN_PAD_NAME = 'Notizblock'
const META_KEY = 'notes'
const PADS_KEY = 'notepads'

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

function readImage(value: unknown): NoteImage | undefined {
  if (!isObject(value) || typeof value.src !== 'string' || !isAssetUrl(value.src)) return
  const w = typeof value.w === 'number' && value.w > 0 ? value.w : 1
  const h = typeof value.h === 'number' && value.h > 0 ? value.h : 1
  return { src: value.src, w, h, ...(typeof value.name === 'string' && value.name ? { name: value.name } : {}) }
}

function readNote(value: unknown): Note | undefined {
  if (!isObject(value) || typeof value.id !== 'string' || !value.id) return
  return {
    id: value.id,
    text: typeof value.text === 'string' ? value.text : '',
    images: Array.isArray(value.images) ? value.images.flatMap((image) => readImage(image) ?? []) : [],
    at: typeof value.at === 'number' ? value.at : 0,
    ...(typeof value.by === 'string' && value.by ? { by: value.by } : {}),
    ...(value.collapsed === true ? { collapsed: true } : {}),
    ...(typeof value.pad === 'string' && value.pad && value.pad !== MAIN_PAD ? { pad: value.pad } : {}),
  }
}

/** All notes of the board, every notepad. */
function allNotes(editor: Editor): Note[] {
  const raw = editor.getDocumentSettings().meta[META_KEY]
  return Array.isArray(raw) ? raw.flatMap((note) => readNote(note) ?? []) : []
}

export const padOfNote = (note: Note) => note.pad ?? MAIN_PAD

/** Notes of one notepad (oldest first). */
export function getNotes(editor: Editor, pad: string = MAIN_PAD): Note[] {
  return allNotes(editor).filter((note) => padOfNote(note) === pad)
}

/** The board's notepads: the main one first, then the others in creation order. */
export function getPads(editor: Editor): Notepad[] {
  const raw = editor.getDocumentSettings().meta[PADS_KEY]
  const stored = (Array.isArray(raw) ? raw : []).flatMap((pad): Notepad[] =>
    isObject(pad) && typeof pad.id === 'string' && pad.id && typeof pad.name === 'string' ? [{ id: pad.id, name: pad.name.trim() || MAIN_PAD_NAME }] : [])
  const main = stored.find((pad) => pad.id === MAIN_PAD) ?? { id: MAIN_PAD, name: MAIN_PAD_NAME }
  const seen = new Set([MAIN_PAD])
  return [main, ...stored.filter((pad) => !seen.has(pad.id) && seen.add(pad.id))]
}

/** A notepad by id or (case-insensitive) name. */
export function findPad(editor: Editor, ref: string | undefined): Notepad {
  const pads = getPads(editor)
  if (!ref) return pads[0]
  const needle = ref.trim().toLowerCase()
  const pad = pads.find((entry) => entry.id === ref) ?? pads.find((entry) => entry.name.toLowerCase() === needle)
  if (!pad) throw new Error(`Notizblock „${ref}“ nicht gefunden. Vorhanden: ${pads.map((entry) => entry.name).join(', ')}`)
  return pad
}

export const padName = (editor: Editor, pad: string) => getPads(editor).find((entry) => entry.id === pad)?.name ?? MAIN_PAD_NAME

/** The notepad a Notizblock card shows (a deleted pad falls back to the main one). */
export function padOfCard(editor: Editor, shape: TLShape | undefined): string {
  const pad = shape?.meta.pad
  return typeof pad === 'string' && getPads(editor).some((entry) => entry.id === pad) ? pad : MAIN_PAD
}

function savePads(editor: Editor, pads: Notepad[]) {
  const meta = editor.getDocumentSettings().meta
  const stored = pads.filter((pad) => pad.id !== MAIN_PAD || pad.name !== MAIN_PAD_NAME).map(({ id, name }) => ({ id, name }))
  editor.run(() => editor.updateDocumentSettings({ meta: { ...meta, [PADS_KEY]: stored } }), { history: 'ignore' })
}

/** „Logo“, „Logo 2“ … – names stay unique, so agents can address a pad by name. */
function uniquePadName(pads: Notepad[], wanted: string, except?: string) {
  const base = wanted.replace(/\s+/g, ' ').trim().slice(0, 60) || MAIN_PAD_NAME
  const taken = new Set(pads.filter((pad) => pad.id !== except).map((pad) => pad.name.toLowerCase()))
  if (!taken.has(base.toLowerCase())) return base
  for (let n = 2; ; n++) if (!taken.has(`${base} ${n}`.toLowerCase())) return `${base} ${n}`
}

export function createPad(editor: Editor, name: string): Notepad {
  const pads = getPads(editor)
  if (pads.length >= MAX_PADS) throw new Error(`Ein Board fasst höchstens ${MAX_PADS} Notizblöcke.`)
  const pad = { id: `p${crypto.randomUUID().replace(/-/g, '').slice(0, 9)}`, name: uniquePadName(pads, name) }
  savePads(editor, [...pads, pad])
  return pad
}

/** Renames a notepad; its cards carry the name as layer name. */
export function renamePad(editor: Editor, id: string, name: string): Notepad {
  const pads = getPads(editor)
  if (!pads.some((pad) => pad.id === id)) throw new Error('Diesen Notizblock gibt es nicht.')
  const next = uniquePadName(pads, name, id)
  savePads(editor, pads.map((pad) => pad.id === id ? { ...pad, name: next } : pad))
  const cards = notesCards(editor, id).map((card) => editor.getShape(card)!).filter((card) => card.meta.name !== next)
  if (cards.length) editor.run(() => editor.updateShapes(cards.map((card) => ({ id: card.id, type: card.type, meta: { ...card.meta, name: next } }))), { history: 'ignore' })
  return { id, name: next }
}

/** Deletes a notepad with its notes and cards. The main notepad stays (it is only emptied). */
export function removePad(editor: Editor, id: string) {
  if (!getPads(editor).some((pad) => pad.id === id)) throw new Error('Diesen Notizblock gibt es nicht.')
  const cards = notesCards(editor, id)
  save(editor, allNotes(editor).filter((note) => padOfNote(note) !== id))
  if (id !== MAIN_PAD) savePads(editor, getPads(editor).filter((pad) => pad.id !== id))
  if (cards.length && id !== MAIN_PAD) editor.deleteShapes(cards)
}

/** Shows another notepad on a Notizblock card. */
export function setCardPad(editor: Editor, card: TLShapeId, pad: string) {
  const shape = editor.getShape(card)
  if (!isNotesCard(shape)) throw new Error('Das ist keine Notizblock-Karte.')
  const name = padName(editor, pad)
  editor.updateShape({ id: card, type: shape.type, meta: { ...shape.meta, pad, name } })
}

/** JSON without `undefined` (document meta is validated as JSON). */
const plain = (note: Note) => ({
  id: note.id, text: note.text, at: note.at,
  images: note.images.map(({ src, w, h, name }) => (name ? { src, w, h, name } : { src, w, h })),
  ...(note.by ? { by: note.by } : {}),
  ...(note.collapsed ? { collapsed: true } : {}),
  ...(note.pad && note.pad !== MAIN_PAD ? { pad: note.pad } : {}),
})

/** Notes are not part of the canvas undo stack (typing would flood it); deleting asks first instead. */
function save(editor: Editor, notes: Note[]) {
  const meta = editor.getDocumentSettings().meta
  editor.run(() => editor.updateDocumentSettings({ meta: { ...meta, [META_KEY]: notes.map(plain) } }), { history: 'ignore' })
}

export const newNoteId = () => `n${crypto.randomUUID().replace(/-/g, '').slice(0, 9)}`

const clampText = (text: string) => text.slice(0, MAX_NOTE_TEXT)

export function addNote(editor: Editor, { id = newNoteId(), text = '', images = [], by, pad = MAIN_PAD }: Partial<Note>) {
  const notes = allNotes(editor)
  if (notes.length >= MAX_NOTES) throw new Error(`Die Notizblöcke eines Boards fassen höchstens ${MAX_NOTES} Notizen.`)
  if (notes.some((note) => note.id === id)) throw new Error('Diese Notiz gibt es schon.')
  if (!getPads(editor).some((entry) => entry.id === pad)) throw new Error('Diesen Notizblock gibt es nicht.')
  const note: Note = {
    id, text: clampText(text), images: images.slice(0, MAX_NOTE_IMAGES), at: Date.now(),
    ...(by ? { by } : {}), ...(pad !== MAIN_PAD ? { pad } : {}),
  }
  save(editor, [...notes, note])
  return note
}

export function findNote(editor: Editor, id: string) {
  const note = allNotes(editor).find((entry) => entry.id === id)
  if (!note) throw new Error(`Notiz „${id}“ nicht gefunden.`)
  return note
}

export function updateNote(editor: Editor, id: string, change: Partial<Pick<Note, 'text' | 'images' | 'by' | 'collapsed' | 'pad'>>) {
  findNote(editor, id)
  if (change.pad !== undefined && !getPads(editor).some((entry) => entry.id === change.pad)) throw new Error('Diesen Notizblock gibt es nicht.')
  let updated: Note | undefined
  save(editor, allNotes(editor).map((note) => {
    if (note.id !== id) return note
    const { by, collapsed, pad, ...rest } = { ...note, ...change }
    updated = {
      ...rest, text: clampText(rest.text), images: rest.images.slice(0, MAX_NOTE_IMAGES),
      ...(by ? { by } : {}), ...(collapsed ? { collapsed: true } : {}), ...(pad && pad !== MAIN_PAD ? { pad } : {}),
    }
    return updated
  }))
  return updated!
}

export function removeNote(editor: Editor, id: string) {
  findNote(editor, id)
  save(editor, allNotes(editor).filter((note) => note.id !== id))
}

/** Attaches images to a note – or, without `id`, to a new note in `pad`. Returns the note. */
export function attachToNote(editor: Editor, id: string | undefined, images: NoteImage[], pad: string = MAIN_PAD) {
  if (!images.length) throw new Error('Nichts zum Anhängen.')
  if (!id) return addNote(editor, { images, pad })
  const note = findNote(editor, id)
  const known = new Set(note.images.map((image) => image.src))
  const next = [...note.images, ...images.filter((image) => !known.has(image.src))]
  if (next.length > MAX_NOTE_IMAGES) throw new Error(`Eine Notiz fasst höchstens ${MAX_NOTE_IMAGES} Bilder.`)
  return updateNote(editor, id, { images: next })
}

/** Whether a note has more than its first line to fold away. */
export const isFoldable = (note: Note) => note.images.length > 0 || note.text.trim().includes('\n') || note.text.trim().length > 48

/** The first line shown for a collapsed note, and how much is hidden behind it. */
export function noteSummary(note: Note) {
  const lines = note.text.trim().split('\n').filter((line) => line.trim())
  const images = note.images.length
  const parts = [
    lines.length > 1 ? `+${lines.length - 1} ${lines.length === 2 ? 'Zeile' : 'Zeilen'}` : '',
    images ? `${images} ${images === 1 ? 'Bild' : 'Bilder'}` : '',
  ].filter(Boolean)
  return { first: lines[0]?.trim() ?? '', hidden: parts.join(' · ') }
}

/** What a notepad feeds into a wire: all texts (blank line between notes) or all images. */
export const notesText = (notes: Note[]) => notes.map((note) => note.text.trim()).filter(Boolean).join('\n\n')
export const notesImages = (notes: Note[]): PipelineImage[] => notes.flatMap((note) => note.images.map(({ src, w, h }) => ({ src, w, h })))

export const isNotesCard = (shape: TLShape | undefined): shape is PipelineNode => isNode(shape) && shape.props.kind === 'notes'

/** Notizblock cards on the current page – all, or those showing `pad`. */
export function notesCards(editor: Editor, pad?: string) {
  return editor.getCurrentPageShapes().filter(isNotesCard)
    .filter((shape) => pad === undefined || padOfCard(editor, shape) === pad).map((shape) => shape.id)
}

const activePads = new WeakMap<Editor, Atom<string>>()

/** The notepad the „Notizen“ panel shows (follows the selected Notizblock card). */
export function activePad(editor: Editor) {
  let state = activePads.get(editor)
  if (!state) {
    state = atom<string>('slate active notepad', MAIN_PAD)
    activePads.set(editor, state)
  }
  return state
}

/** Where a canvas selection dragged over a notepad would land: a note, or a new note (`note: null`). */
export type NotesDropTarget = { zone: 'panel' | TLShapeId; note: string | null }

const dropTargets = new WeakMap<Editor, Atom<NotesDropTarget | null>>()

export function notesDropTarget(editor: Editor) {
  let state = dropTargets.get(editor)
  if (!state) {
    state = atom<NotesDropTarget | null>('slate notes drop target', null)
    dropTargets.set(editor, state)
  }
  return state
}

/** Short relative time for a note („gerade eben“, „vor 5 Min.“, „12.3.“). */
export function noteTime(at: number, now = Date.now()) {
  if (!at) return ''
  const minutes = Math.floor((now - at) / 60_000)
  if (minutes < 1) return 'gerade eben'
  if (minutes < 60) return `vor ${minutes} Min.`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `vor ${hours} Std.`
  return new Date(at).toLocaleDateString('de-DE', { day: 'numeric', month: 'numeric' })
}
