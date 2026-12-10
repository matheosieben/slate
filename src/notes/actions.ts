import type { Editor, TLShape, TLShapeId } from 'tldraw'
import { MAX_IMAGE_REFS, MAX_PROMPT_LENGTH } from '../../shared/pipeline'
import { openAgent } from '../agent/open'
import { uploadBoardAsset } from '../assets'
import { imageSize } from '../images'
import { resolveLibraryItems, type LibraryItem } from '../library/actions'
import { describeInputs } from '../pipeline/ExecutionGraph'
import { createNode, GENERATE_LAYOUT, isNode, NODE_DEFS, sourceValue } from '../pipeline/model'
import { addReferenceImage, focusPrompt, freeSlot, reveal } from '../pipeline/results'
import { shapeName } from '../ui/shapeNames'
import { NOTES_DRAFT } from './drafts'
import { areaAt, areaOf } from '../areas/model'
import {
  activePad, attachToNote, createPad, findNote, getNotes, isNotesCard, MAIN_PAD, MAIN_PAD_NAME, notesCards, notesDropTarget, padName, padOfCard, padOfNote,
  type NoteImage, type NotesDropTarget,
} from './model'


const PNG_NAME = /[^\p{L}\p{N}]+/gu

/** Shapes of a selection that can go into a note (no wires, no Notizblock cards). */
function attachable(editor: Editor, ids: TLShapeId[]) {
  return ids.flatMap((id) => {
    const shape = editor.getShape(id)
    return shape && shape.type !== 'pipeline-connection' && !isNotesCard(shape) ? [shape] : []
  })
}

/** Images a shape already is: a canvas image, or the shown results of a generate card. */
function ownImages(editor: Editor, shape: TLShape): NoteImage[] | undefined {
  if (isNode(shape)) {
    return shape.props.kind === 'generate' && shape.props.images.length
      ? shape.props.images.map((image) => ({ ...image, name: shapeName(shape) })) : undefined
  }
  const value = sourceValue(editor, shape)
  return Array.isArray(value) ? value.map((image) => ({ ...image, name: shapeName(shape) })) : undefined
}

/**
 * What a canvas selection adds to a note: images and generate-card results as they are; anything
 * else (drawings, texts, mixed selections) as one PNG of the selection, saved in the board.
 */
export async function selectionImages(editor: Editor, board: string, ids: TLShapeId[]): Promise<NoteImage[]> {
  const shapes = attachable(editor, ids)
  if (!shapes.length) throw new Error('Nichts ausgewählt, das sich anhängen lässt.')
  const own = shapes.map((shape) => ownImages(editor, shape))
  if (own.every(Boolean)) return own.flatMap((images) => images!)
  const { blob, width, height } = await editor.toImage(shapes.map((shape) => shape.id), {
    format: 'png', background: true, padding: 24, pixelRatio: 2,
  })
  const label = shapeName(shapes[0]).replace(PNG_NAME, '-').replace(/^-|-$/g, '').slice(0, 40) || 'Auswahl'
  const { src } = await uploadBoardAsset(board, new File([blob], `Notiz-${label}.png`, { type: 'image/png' }))
  return [{ src, w: width, h: height, name: shapes.length === 1 ? shapeName(shapes[0]) : `${shapes.length} Ebenen` }]
}

/** Image files (Finder, screenshots, paste) uploaded into the board. */
export async function fileImages(board: string, files: Iterable<File>): Promise<NoteImage[]> {
  const images: NoteImage[] = []
  for (const file of files) {
    if (!file.type.startsWith('image/')) continue
    const { src } = await uploadBoardAsset(board, file)
    images.push({ src, ...(await imageSize(src)), name: file.name })
  }
  if (!images.length) throw new Error('Nur Bilder lassen sich anhängen.')
  return images
}

/** Images of the „Bilder“ panel (clipboard history, Pinterest) or of other notes. */
export async function libraryImages(board: string, items: LibraryItem[]): Promise<NoteImage[]> {
  return (await resolveLibraryItems(board, items)).map(({ src, w, h, name }) => ({ src, w, h, name }))
}

/** Attaches a canvas selection to a note (or a new note in `pad`); returns the note id. */
export async function attachSelection(editor: Editor, board: string, note: string | null, ids = editor.getSelectedShapeIds(), pad = MAIN_PAD) {
  const images = await selectionImages(editor, board, ids)
  const exists = note && getNotes(editor, pad).some((entry) => entry.id === note)
  return attachToNote(editor, exists ? note : undefined, images, pad).id
}

/** Puts a Notizblock card for `pad` in the middle of the view (inside the Bereich there, if any). */
function placeNotesCard(editor: Editor, pad: string) {
  const { w, h } = NODE_DEFS.notes
  const center = editor.getViewportPageBounds().center
  const slot = freeSlot(editor, Math.round(center.x - w / 2), Math.round(center.y - h / 2), w, h)
  const id = createNode(editor, 'notes', slot)
  const card = editor.getShape(id)!
  editor.updateShape({ id, type: card.type, meta: { ...card.meta, pad, name: padName(editor, pad) } })
  return id
}

/** Shows the card of a notepad (default: the main one) – or puts one in the middle of the view. */
export function showNotesCard(editor: Editor, { select = true, pad = MAIN_PAD }: { select?: boolean; pad?: string } = {}) {
  let id = notesCards(editor, pad)[0]
  if (!id) {
    editor.markHistoryStoppingPoint('Notizblock auf den Canvas')
    id = placeNotesCard(editor, pad)
  }
  activePad(editor).set(pad)
  if (select) editor.select(id)
  reveal(editor, [id])
  return id
}

/**
 * „Notizblock“ from the toolbar: a notepad for where the user is working. In a Bereich without a
 * notepad card a new pad named after the Bereich; otherwise the main notepad while it has no card,
 * else a further notepad. Returns the card id.
 */
export function newNotepadHere(editor: Editor, name?: string) {
  const area = areaAt(editor, editor.getViewportPageBounds().center)
  const areaCard = area && notesCards(editor).find((card) => areaOf(editor, card) === area.id)
  if (!name && areaCard) {
    const pad = padOfCard(editor, editor.getShape(areaCard))
    activePad(editor).set(pad)
    editor.select(areaCard)
    reveal(editor, [areaCard])
    return areaCard
  }
  editor.markHistoryStoppingPoint('Notizblock anlegen')
  const mainFree = !name && !area && !notesCards(editor, MAIN_PAD).length
  const pad = mainFree ? MAIN_PAD : createPad(editor, name ?? area?.name ?? MAIN_PAD_NAME).id
  const id = placeNotesCard(editor, pad)
  activePad(editor).set(pad)
  editor.select(id)
  reveal(editor, [id])
  return id
}

/** A Claude card wired to a notepad (its card is put on the canvas first if needed). */
export function discussNotes(editor: Editor, card?: TLShapeId, pad = MAIN_PAD) {
  const id = card ?? showNotesCard(editor, { select: false, pad })
  return openAgent(editor, id, { draft: NOTES_DRAFT })
}

/**
 * „In Generierung übernehmen“: the note's text becomes the prompt and its images the references –
 * of the selected generate card (text appended), or of a new card next to the notepad.
 */
export function noteToGenerator(editor: Editor, noteId: string, cardId?: TLShapeId) {
  const note = findNote(editor, noteId)
  const text = note.text.trim()
  if (!text && !note.images.length) throw new Error('Die Notiz ist leer.')
  const selected = editor.getSelectedShapes()
  const target = cardId ? editor.getShape(cardId)
    : selected.length === 1 && isNode(selected[0]) && selected[0].props.kind === 'generate' ? selected[0] : undefined
  if (cardId && !(isNode(target) && target.props.kind === 'generate')) throw new Error('Eine „Bild generieren“-Karte angeben.')
  const used = isNode(target) ? describeInputs(editor, target).refs.reduce((sum, ref) => sum + ref.images.length, 0) : 0
  if (used + note.images.length > MAX_IMAGE_REFS) {
    throw new Error(`Eine Karte nimmt höchstens ${MAX_IMAGE_REFS} Referenzen – ${Math.max(0, MAX_IMAGE_REFS - used)} sind noch frei.`)
  }
  editor.markHistoryStoppingPoint('Notiz in Generierung')
  let id = isNode(target) ? target.id : undefined
  editor.run(() => {
    if (!id) {
      const anchor = notesCards(editor, padOfNote(note)).map((card) => editor.getShapePageBounds(card)).find(Boolean)
      const center = editor.getViewportPageBounds().center
      // Right of the notepad (references go left of the card), else in the middle of the view.
      const x = anchor ? Math.round(anchor.maxX + 96 + 260) : Math.round(center.x - GENERATE_LAYOUT.w / 2 + 160)
      const y = anchor ? Math.round(anchor.minY) : Math.round(center.y - GENERATE_LAYOUT.base / 2)
      id = createNode(editor, 'generate', freeSlot(editor, x, y, GENERATE_LAYOUT.w, GENERATE_LAYOUT.base))
    }
    const card = editor.getShape(id)
    if (!isNode(card)) return
    const prompt = card.props.prompt.trim() ? `${card.props.prompt.trimEnd()}\n\n${text}` : text
    editor.updateShape({ id, type: 'pipeline-node', props: { prompt: prompt.slice(0, MAX_PROMPT_LENGTH) } })
    for (const image of note.images) {
      const current = editor.getShape(id)
      if (isNode(current)) addReferenceImage(editor, current, image, { name: image.name })
    }
    editor.select(id)
  })
  if (!id) throw new Error('Die Karte konnte nicht angelegt werden.')
  reveal(editor, [id])
  focusPrompt(editor, id)
  return id
}

const inside = (rect: DOMRect, x: number, y: number) => x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom

/**
 * The notepad (panel or card) and note under a screen point, if any. The panel lies above the
 * canvas; a card only counts where no other panel covers it.
 */
function dropTargetAt(x: number, y: number, ignore: Set<string>): NotesDropTarget | null {
  const top = document.elementFromPoint(x, y)
  const zones = [...document.querySelectorAll<HTMLElement>('[data-notes-drop]')]
    .sort((a, b) => Number(b.dataset.notesDrop === 'panel') - Number(a.dataset.notesDrop === 'panel'))
  for (const zone of zones) {
    const id = zone.dataset.notesDrop!
    if (ignore.has(id) || !inside(zone.getBoundingClientRect(), x, y)) continue
    if (id === 'panel' ? !zone.contains(top) : !top?.closest('.tl-canvas')) continue
    const note = [...zone.querySelectorAll<HTMLElement>('[data-note-id]:not([data-draft])')]
      .find((element) => inside(element.getBoundingClientRect(), x, y))
    return { zone: id === 'panel' ? 'panel' : id as TLShapeId, note: note?.dataset.noteId ?? null }
  }
  return null
}

const same = (a: NotesDropTarget | null, b: NotesDropTarget | null) => a?.zone === b?.zone && a?.note === b?.note

/**
 * Dragging a canvas selection onto the notepad (panel or card) attaches it: on release over a
 * note the move is cancelled – the shapes stay where they were – and the selection goes into the
 * note (or a new one).
 */
export function installNotesDrop(editor: Editor, board: string, report: (error: unknown, done?: string) => void) {
  const target = notesDropTarget(editor)
  const update = (event: PointerEvent) => {
    const selection = editor.getSelectedShapeIds()
    const active = editor.isIn('select.translating') && !selection.some((id) => isNotesCard(editor.getShape(id)))
    const next = active ? dropTargetAt(event.clientX, event.clientY, new Set(selection)) : null
    if (!same(next, target.get())) target.set(next)
  }
  const release = (event: PointerEvent) => {
    const drop = target.get()
    if (!drop) return
    target.set(null)
    if (event.type !== 'pointerup' || !editor.isIn('select.translating')) return
    const ids = editor.getSelectedShapeIds()
    editor.cancel()
    const pad = drop.zone === 'panel' ? activePad(editor).get() : padOfCard(editor, editor.getShape(drop.zone))
    attachSelection(editor, board, drop.note, ids, pad)
      .then(() => report(null, drop.note ? 'An die Notiz angehängt' : 'Als neue Notiz angehängt'))
      .catch((error: unknown) => report(error))
  }
  window.addEventListener('pointermove', update, true)
  window.addEventListener('pointerup', release, true)
  window.addEventListener('pointercancel', release, true)
  return () => {
    window.removeEventListener('pointermove', update, true)
    window.removeEventListener('pointerup', release, true)
    window.removeEventListener('pointercancel', release, true)
    target.set(null)
  }
}
