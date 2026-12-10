import {
  Box, createShapeId, type Editor, type TLFrameShape, type TLShape, type TLShapeId, type VecLike,
} from 'tldraw'

/**
 * Bereiche: large working areas on a board („Name“, „Logo“, „Website“ …). A Bereich is a top-level
 * tldraw frame marked with `meta.area`, so it groups, moves and clips its contents like any frame,
 * and agents see it in `list` as a frame. Shapes created inside a Bereich become its children
 * (`installAreaAdoption`), so cards, notes and images stay with it.
 */

export const AREA_SIZE = { w: 2400, h: 1600 }
const AREA_GAP = 320
const AREA_PADDING = 96
export const DEFAULT_AREA_NAME = 'Bereich'

export type Area = { id: TLShapeId; name: string; bounds: Box }

export const isArea = (shape: TLShape | undefined): shape is TLFrameShape => shape?.type === 'frame' && shape.meta.area === true

/** Bereiche of the current page, left to right (then top to bottom). */
export function getAreas(editor: Editor): Area[] {
  return editor.getSortedChildIdsForParent(editor.getCurrentPageId()).flatMap((id) => {
    const shape = editor.getShape(id)
    const bounds = isArea(shape) ? editor.getShapePageBounds(shape) : undefined
    return isArea(shape) && bounds ? [{ id: shape.id, name: shape.props.name.trim() || DEFAULT_AREA_NAME, bounds }] : []
  }).sort((a, b) => a.bounds.minX - b.bounds.minX || a.bounds.minY - b.bounds.minY)
}

/** The Bereich under a page point (the topmost, if they overlap). */
export function areaAt(editor: Editor, point: VecLike): Area | undefined {
  return getAreas(editor).reverse().find((area) => area.bounds.containsPoint(point))
}

/** The Bereich a shape lies in (via its parents). */
export function areaOf(editor: Editor, id: TLShapeId): TLShapeId | undefined {
  return editor.findShapeAncestor(id, (shape) => isArea(shape))?.id
}

/** A Bereich by id or (case-insensitive) name. */
export function findArea(editor: Editor, ref: string): Area {
  const areas = getAreas(editor)
  const needle = ref.trim().toLowerCase()
  const area = areas.find((entry) => entry.id === ref || entry.id === `shape:${ref}`) ?? areas.find((entry) => entry.name.toLowerCase() === needle)
  if (!area) throw new Error(`Bereich „${ref}“ nicht gefunden. Vorhanden: ${areas.map((entry) => entry.name).join(', ') || '–'}`)
  return area
}

/** „Logo“, „Logo 2“ … */
function uniqueAreaName(editor: Editor, wanted: string, except?: TLShapeId) {
  const base = wanted.replace(/\s+/g, ' ').trim().slice(0, 60) || DEFAULT_AREA_NAME
  const taken = new Set(getAreas(editor).filter((area) => area.id !== except).map((area) => area.name.toLowerCase()))
  if (!taken.has(base.toLowerCase())) return base
  for (let n = 2; ; n++) if (!taken.has(`${base} ${n}`.toLowerCase())) return `${base} ${n}`
}

/** Room for a new Bereich: right of the last one, else around the middle of the view. */
function nextAreaBox(editor: Editor, w: number, h: number) {
  const areas = getAreas(editor)
  if (areas.length) {
    const right = areas.reduce((best, area) => area.bounds.maxX > best.bounds.maxX ? area : best)
    return new Box(Math.round(right.bounds.maxX + AREA_GAP), Math.round(right.bounds.minY), w, h)
  }
  const center = editor.getViewportPageBounds().center
  return new Box(Math.round(center.x - w / 2), Math.round(center.y - h / 2), w, h)
}

/**
 * Creates a Bereich: around `ids` (they move into it), at `bounds`, or as an empty Bereich right of
 * the others. Returns its id.
 */
export function createArea(editor: Editor, { name, ids = [], bounds }: { name?: string; ids?: TLShapeId[]; bounds?: Box } = {}) {
  const shapes = ids.map((id) => editor.getShape(id)).filter((shape): shape is TLShape => !!shape && !isArea(shape))
  // Only the outermost selected shapes move; children follow their parent.
  const roots = shapes.filter((shape) => !shapes.some((other) => other.id !== shape.id && editor.hasAncestor(shape, other.id)))
  const boxes = roots.flatMap((shape) => editor.getShapePageBounds(shape) ?? [])
  const box = bounds ?? (boxes.length ? Box.Common(boxes).expandBy(AREA_PADDING) : nextAreaBox(editor, AREA_SIZE.w, AREA_SIZE.h))
  const id = createShapeId()
  editor.run(() => {
    editor.createShape<TLFrameShape>({
      id, type: 'frame', x: Math.round(box.x), y: Math.round(box.y), meta: { area: true },
      props: { name: uniqueAreaName(editor, name ?? DEFAULT_AREA_NAME), w: Math.round(box.w), h: Math.round(box.h), fill: null } as never,
    })
    // Behind everything else on the page, so it reads as a background region.
    const bottom = editor.getSortedChildIdsForParent(editor.getCurrentPageId())[0]
    if (bottom && bottom !== id) editor.sendToBack([id])
    if (roots.length) editor.reparentShapes(roots.map((shape) => shape.id), id)
  })
  return id
}

export function renameArea(editor: Editor, id: TLShapeId, name: string) {
  const shape = editor.getShape(id)
  if (!isArea(shape)) throw new Error('Das ist kein Bereich.')
  const next = uniqueAreaName(editor, name, id)
  editor.updateShape<TLFrameShape>({ id, type: 'frame', props: { name: next } })
  return next
}

/** Turns a plain frame into a Bereich (or back). */
export function setArea(editor: Editor, id: TLShapeId, on: boolean) {
  const shape = editor.getShape(id)
  if (shape?.type !== 'frame') throw new Error('Nur Rahmen können Bereiche werden.')
  if (on && shape.parentId !== editor.getCurrentPageId()) throw new Error('Nur Rahmen direkt auf der Seite können Bereiche werden.')
  const meta = { ...shape.meta }
  if (on) meta.area = true
  else delete meta.area
  editor.updateShape({ id, type: 'frame', meta })
}

/**
 * Removes a Bereich. By default its contents stay where they are (moved onto the page);
 * `withContents` deletes them too.
 */
export function removeArea(editor: Editor, id: TLShapeId, { withContents = false } = {}) {
  const shape = editor.getShape(id)
  if (!isArea(shape)) throw new Error('Das ist kein Bereich.')
  editor.run(() => {
    const children = editor.getSortedChildIdsForParent(id)
    if (!withContents && children.length) editor.reparentShapes(children, editor.getCurrentPageId())
    editor.deleteShapes([id])
  })
}

/** Zooms the view onto a Bereich. */
export function focusArea(editor: Editor, id: TLShapeId, { animate = true } = {}) {
  const bounds = editor.getShapePageBounds(id)
  if (!bounds) return
  editor.zoomToBounds(bounds, { inset: 48, animation: animate ? { duration: 320 } : undefined })
}

/** Number of top-level shapes in a Bereich (wires not counted). */
export function areaContentCount(editor: Editor, id: TLShapeId) {
  return editor.getSortedChildIdsForParent(id).filter((child) => editor.getShape(child)?.type !== 'pipeline-connection').length
}

// Wires span cards (they are positioned in page space); Bereiche never nest.
const NEVER_ADOPTED = new Set(['pipeline-connection', 'arrow'])

/**
 * New shapes put directly on the page inside a Bereich become its children – whether the user drew,
 * pasted or duplicated them, a card was placed there or an agent added them. Tools that already
 * pick a parent (e.g. drawing inside a frame) are left alone.
 */
export function installAreaAdoption(editor: Editor) {
  return editor.sideEffects.registerBeforeCreateHandler('shape', (shape, source) => {
    if (source !== 'user' || shape.parentId !== editor.getCurrentPageId() || NEVER_ADOPTED.has(shape.type) || isArea(shape)) return shape
    const props = shape.props as { w?: unknown; h?: unknown }
    const w = typeof props.w === 'number' ? props.w : 0
    const h = typeof props.h === 'number' ? props.h : 0
    const area = areaAt(editor, { x: shape.x + w / 2, y: shape.y + h / 2 })
    const frame = area && editor.getShape(area.id)
    if (!frame || frame.rotation !== 0) return shape
    // Keeps the order of a batch (paste, duplicate): their own indexes when they already lie on top.
    const free = editor.getHighestIndexForParent(frame.id)
    return { ...shape, parentId: frame.id, x: shape.x - frame.x, y: shape.y - frame.y, index: shape.index >= free ? shape.index : free }
  })
}
