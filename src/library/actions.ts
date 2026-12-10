import type { Editor, TLShape, TLShapeId, VecLike } from 'tldraw'
import { MAX_IMAGE_REFS, type PipelineImage } from '../../shared/pipeline'
import { requestBriefing } from '../chat/briefing'
import { placeImage } from '../images'
import { describeInputs } from '../pipeline/ExecutionGraph'
import { createNode, GENERATE_LAYOUT, isNode } from '../pipeline/model'
import { addReferenceImage, focusPrompt, freeSlot, reveal } from '../pipeline/results'
import { libraryApi } from './api'

/** An image of the „Bilder“ panel: from the clipboard history or a Pinterest board. */
export type LibraryItem =
  | { kind: 'clipboard'; key: string; id: string; url: string; w: number; h: number; name: string }
  | { kind: 'pin'; key: string; src: string; w: number; h: number; name: string }

/** Drag data of panel images (JSON list of LibraryItem). */
export const LIBRARY_DRAG = 'application/x-slate-library'

type Resolved = PipelineImage & { name: string; mimeType: string | null }

const mimeOf = (src: string) => /\.png$/i.test(src) ? 'image/png' : /\.jpe?g$/i.test(src) ? 'image/jpeg'
  : /\.webp$/i.test(src) ? 'image/webp' : /\.gif$/i.test(src) ? 'image/gif' : null

/** Board asset for an item: clipboard images are copied into the board first, pins already are assets. */
async function resolve(board: string, item: LibraryItem): Promise<Resolved> {
  if (item.kind === 'pin') return { src: item.src, w: item.w, h: item.h, name: item.name || item.src.split('/').pop()!, mimeType: mimeOf(item.src) }
  const imported = await libraryApi.importClip(item.id, board)
  return { src: imported.src, w: imported.w, h: imported.h, name: imported.name, mimeType: imported.mimeType }
}

export const resolveLibraryItems = (board: string, items: LibraryItem[]) => Promise.all(items.map((item) => resolve(board, item)))

/** Puts the images side by side, centred on `point` (default: the middle of the view); selects them. */
export async function placeItems(editor: Editor, board: string, items: LibraryItem[], point?: VecLike) {
  const images = await resolveLibraryItems(board, items)
  const sizes = images.map((image) => {
    const w = Math.round(Math.min(image.w, 480 * Math.min(1, image.w / image.h + 0.4)))
    return { w, h: Math.round(image.h * w / image.w) }
  })
  const total = sizes.reduce((sum, size) => sum + size.w, 0) + 24 * (sizes.length - 1)
  const center = point ?? editor.getViewportPageBounds().center
  let x = center.x - total / 2
  const y = center.y - Math.max(...sizes.map((size) => size.h)) / 2
  const ids: TLShapeId[] = []
  editor.markHistoryStoppingPoint('Bilder auf Canvas legen')
  editor.run(() => {
    images.forEach((image, i) => {
      ids.push(placeImage(editor, image, { x, y }, sizes[i].w, { name: image.name, mimeType: image.mimeType }))
      x += sizes[i].w + 24
    })
    editor.select(...ids)
  })
  return ids
}

/** Adds the images as references of a generate card (up to the card's limit). */
export async function addToCard(editor: Editor, board: string, card: TLShapeId, items: LibraryItem[]) {
  const node = editor.getShape(card)
  if (!takesImages(node) || !isNode(node)) throw new Error('Eine Generator- oder Agent-Karte auswählen.')
  const used = node.props.kind === 'generate' ? describeInputs(editor, node).refs.reduce((sum, ref) => sum + ref.images.length, 0) : 0
  if (node.props.kind === 'generate' && used + items.length > MAX_IMAGE_REFS) {
    throw new Error(`Eine Karte nimmt höchstens ${MAX_IMAGE_REFS} Referenzen – ${MAX_IMAGE_REFS - used} sind noch frei.`)
  }
  const images = await resolveLibraryItems(board, items)
  editor.markHistoryStoppingPoint('Referenzen hinzufügen')
  const ids: TLShapeId[] = []
  editor.run(() => {
    for (const image of images) {
      const current = editor.getShape(card)
      if (!isNode(current)) break
      const id = addReferenceImage(editor, current, image, { name: image.name, mimeType: image.mimeType })
      if (id) ids.push(id)
    }
  })
  return ids
}

/**
 * A new generate card in the middle of the view with the images as references – then the prompt
 * gets focus, or („Besprechen“) the chat opens with the card's briefing.
 */
export async function generatorWith(editor: Editor, board: string, items: LibraryItem[], { briefing = false } = {}) {
  if (items.length > MAX_IMAGE_REFS) throw new Error(`Höchstens ${MAX_IMAGE_REFS} Bilder als Referenzen.`)
  const images = await resolveLibraryItems(board, items)
  const center = editor.getViewportPageBounds().center
  // The references go left of the card, so the card sits a little right of the middle – below
  // whatever already is there.
  const position = freeSlot(editor, Math.round(center.x - GENERATE_LAYOUT.w / 2 + 160), Math.round(center.y - GENERATE_LAYOUT.base / 2),
    GENERATE_LAYOUT.w, GENERATE_LAYOUT.base)
  editor.markHistoryStoppingPoint('Generator mit Bildern')
  let card: TLShapeId | undefined
  editor.run(() => {
    card = createNode(editor, 'generate', position)
    for (const image of images) {
      const node = editor.getShape(card)
      if (isNode(node)) addReferenceImage(editor, node, image, { name: image.name, mimeType: image.mimeType })
    }
    editor.select(card)
  })
  if (!card) throw new Error('Die Karte konnte nicht angelegt werden.')
  reveal(editor, [card])
  if (briefing) requestBriefing(editor, card)
  else focusPrompt(editor, card)
  return card
}

/** Cards that take panel images: generate cards (references) and agent cards (context, e.g. a taste brief). */
const takesImages = (shape: TLShape | undefined) => isNode(shape) && (shape.props.kind === 'generate' || shape.props.kind === 'agent')

/** The card under a page point, if any (drops on a card add references). */
export function cardAt(editor: Editor, point: VecLike) {
  const shape = editor.getShapeAtPoint(point, { hitInside: true, margin: 4, filter: takesImages })
  return shape?.id
}

/** Selected generate or agent card (exactly one), for „Zur Karte“. */
export function selectedCard(editor: Editor) {
  const shapes = editor.getSelectedShapes()
  return shapes.length === 1 && takesImages(shapes[0]) ? shapes[0].id : undefined
}

/** Toast text after adding references. */
export const addedRefs = (count: number) => `${count} ${count === 1 ? 'Referenz' : 'Referenzen'} hinzugefügt`

/** Accepts panel images dropped on the canvas: on a generate card as references, elsewhere placed. */
export function installLibraryDrop(editor: Editor, board: string, report: (error: unknown, done?: string) => void) {
  const container = editor.getContainer()
  // A notepad (panel or card) takes its drops itself; a second installation (panel and notepad
  // both open) sees the drop as handled.
  const accepts = (event: DragEvent) => !!event.dataTransfer?.types.includes(LIBRARY_DRAG) && !event.defaultPrevented
    && !(event.target instanceof Element && event.target.closest('[data-notes-drop]'))
  const over = (event: DragEvent) => {
    if (!accepts(event)) return
    event.preventDefault()
    event.stopPropagation()
    event.dataTransfer!.dropEffect = 'copy'
  }
  const drop = (event: DragEvent) => {
    if (!accepts(event)) return
    event.preventDefault()
    event.stopPropagation()
    let items: LibraryItem[]
    try {
      items = JSON.parse(event.dataTransfer!.getData(LIBRARY_DRAG))
    } catch {
      return
    }
    const point = editor.screenToPage({ x: event.clientX, y: event.clientY })
    const card = cardAt(editor, point)
    const task = card
      ? addToCard(editor, board, card, items).then(() => report(null, addedRefs(items.length)))
      : placeItems(editor, board, items, point).then(() => report(null))
    task.catch((error) => report(error))
  }
  container.addEventListener('dragover', over, true)
  container.addEventListener('drop', drop, true)
  return () => {
    container.removeEventListener('dragover', over, true)
    container.removeEventListener('drop', drop, true)
  }
}
