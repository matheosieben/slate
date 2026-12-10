import { Box, type Editor, type TLFrameShape, type TLShape, type TLShapeId } from 'tldraw'
import { getEdges } from '../pipeline/connections'
import { isNode, type NodeKind } from '../pipeline/model'
import { findArea, getAreas, isArea } from './model'

/**
 * Deterministic „Aufräumen“ (tidy layout) for a single Bereich or the entire board.
 *
 * Groups connected pipeline workflows into left-to-right layered DAGs (with compact image sub-grids
 * when many references feed a card), arranges standalone cards, HTML drafts/frames, loose images
 * and notes/shapes into clean non-overlapping bands, fits each Bereich frame cleanly around its
 * tidied contents, and executes everything as one atomic, undoable (`⌘Z`) editor operation.
 */

const AREA_PADDING = 96
const AREA_GAP = 320
const MIN_AREA_W = 960
const MIN_AREA_H = 640

const WIRE_COL_GAP = 140
const CARD_GAP = 48
const CLUSTER_GAP = 96
const SECTION_GAP = 112
const IMAGE_GAP = 36
const DRAFT_GAP = 64
const MISC_GAP = 36

const CARD_ORDER: Record<NodeKind, number> = {
  agent: 0,
  notes: 1,
  generate: 2,
  effect: 3,
  prompt: 4,
  combine: 5,
  'load-image': 6,
  preview: 7,
}

type Item = {
  id: TLShapeId
  shape: TLShape
  w: number
  h: number
  origX: number
  origY: number
}

type LayoutResult = {
  placed: Map<TLShapeId, { x: number; y: number }>
  w: number
  h: number
}

export type TidyResult = {
  scope: 'area' | 'board'
  id?: TLShapeId
  name?: string
  areas: number
  moved: number
}

function isMovable(editor: Editor, shape: TLShape | undefined): shape is TLShape {
  if (!shape || shape.isLocked) return false
  if (shape.type === 'pipeline-connection') return false
  if (shape.type === 'arrow' && editor.getBindingsFromShape(shape.id, 'arrow').length > 0) return false
  return true
}

function measure(editor: Editor, shapes: TLShape[]): Item[] {
  const items: Item[] = []
  for (const shape of shapes) {
    const bounds = editor.getShapePageBounds(shape)
    if (!bounds) continue
    items.push({
      id: shape.id,
      shape,
      w: Math.max(1, Math.ceil(bounds.w)),
      h: Math.max(1, Math.ceil(bounds.h)),
      origX: bounds.minX,
      origY: bounds.minY,
    })
  }
  return items
}

/** Reading order: top-to-bottom bands, left-to-right within a band. */
function byReadingOrder(a: Item, b: Item) {
  const rowDiff = Math.round((a.origY - b.origY) / 140)
  return rowDiff || a.origX - b.origX || a.origY - b.origY || a.id.localeCompare(b.id)
}

/** Packs items left-to-right into rows without exceeding `maxWidth` (unless a single item is wider). */
function packRows(items: Item[], gap: number, maxWidth: number): LayoutResult {
  const placed = new Map<TLShapeId, { x: number; y: number }>()
  let x = 0
  let y = 0
  let rowH = 0
  let totalW = 0
  for (const item of items) {
    if (x > 0 && x + item.w > maxWidth) {
      y += rowH + gap
      x = 0
      rowH = 0
    }
    placed.set(item.id, { x, y })
    x += item.w + gap
    rowH = Math.max(rowH, item.h)
    totalW = Math.max(totalW, x - gap)
  }
  return { placed, w: totalW, h: items.length ? y + rowH : 0 }
}

/** Packs items into a fixed number of columns (column-balanced or reading-order grid). */
function packColumnsGrid(items: Item[], cols: number, gap: number): LayoutResult {
  const placed = new Map<TLShapeId, { x: number; y: number }>()
  const columnItems: Item[][] = Array.from({ length: cols }, () => [])
  const colHeights = new Array<number>(cols).fill(0)
  for (const item of items) {
    // Put each item into the currently shortest column for a balanced masonry look.
    let best = 0
    for (let i = 1; i < cols; i++) {
      if (colHeights[i] < colHeights[best]) best = i
    }
    columnItems[best].push(item)
    colHeights[best] += (colHeights[best] > 0 ? gap : 0) + item.h
  }
  let x = 0
  let maxH = 0
  for (const col of columnItems) {
    if (!col.length) continue
    let y = 0
    let colW = 0
    for (const item of col) {
      placed.set(item.id, { x, y })
      y += item.h + gap
      colW = Math.max(colW, item.w)
    }
    maxH = Math.max(maxH, y - gap)
    x += colW + gap
  }
  return { placed, w: x > 0 ? x - gap : 0, h: maxH }
}

/**
 * Lays out one connected workflow component left-to-right.
 * Sources (reference images, prompts, notes) sit on the left; cards and downstream chains flow right.
 */
function layoutWorkflow(
  compItems: Item[],
  edges: { from: TLShapeId; to: TLShapeId }[],
): LayoutResult {
  const byId = new Map(compItems.map((item) => [item.id, item]))
  const outMap = new Map<TLShapeId, TLShapeId[]>()
  const inMap = new Map<TLShapeId, TLShapeId[]>()
  for (const item of compItems) {
    outMap.set(item.id, [])
    inMap.set(item.id, [])
  }
  for (const edge of edges) {
    if (!byId.has(edge.from) || !byId.has(edge.to) || edge.from === edge.to) continue
    if (!outMap.get(edge.from)!.includes(edge.to)) outMap.get(edge.from)!.push(edge.to)
    if (!inMap.get(edge.to)!.includes(edge.from)) inMap.get(edge.to)!.push(edge.from)
  }

  // Longest-path topological column assignment (cycle-safe).
  const colOf = new Map<TLShapeId, number>(compItems.map((item) => [item.id, 0]))
  for (let pass = 0; pass < compItems.length; pass++) {
    let changed = false
    for (const [from, targets] of outMap) {
      const fromCol = colOf.get(from) ?? 0
      for (const to of targets) {
        if ((colOf.get(to) ?? 0) <= fromCol) {
          colOf.set(to, Math.min(compItems.length - 1, fromCol + 1))
          changed = true
        }
      }
    }
    if (!changed) break
  }

  const maxCol = Math.max(0, ...colOf.values())
  const columns: Item[][] = Array.from({ length: maxCol + 1 }, () => [])
  for (const item of compItems) columns[colOf.get(item.id) ?? 0].push(item)

  // Initial sort of col 0 by original Y, then X.
  columns[0].sort((a, b) => a.origY - b.origY || a.origX - b.origX || a.id.localeCompare(b.id))

  // Sort downstream columns by barycenter of their predecessors to reduce wire crossings.
  const rank = new Map<TLShapeId, number>()
  columns[0].forEach((item, i) => rank.set(item.id, i))
  for (let c = 1; c <= maxCol; c++) {
    columns[c].sort((a, b) => {
      const avg = (id: TLShapeId) => {
        const preds = (inMap.get(id) ?? []).filter((p) => rank.has(p))
        return preds.length ? preds.reduce((sum, p) => sum + rank.get(p)!, 0) / preds.length : Number.POSITIVE_INFINITY
      }
      const diff = avg(a.id) - avg(b.id)
      if (Number.isFinite(diff) && Math.abs(diff) > 0.01) return diff
      const kindA = isNode(a.shape) ? CARD_ORDER[a.shape.props.kind] : 99
      const kindB = isNode(b.shape) ? CARD_ORDER[b.shape.props.kind] : 99
      return kindA - kindB || a.origY - b.origY || a.origX - b.origX
    })
    columns[c].forEach((item, i) => rank.set(item.id, i))
  }

  // Refine col 0 order by average rank of its targets so wires fan out cleanly without crossing.
  if (maxCol >= 1 && columns[0].length > 1) {
    columns[0].sort((a, b) => {
      const avg = (id: TLShapeId) => {
        const targets = (outMap.get(id) ?? []).filter((t) => rank.has(t))
        return targets.length ? targets.reduce((sum, t) => sum + rank.get(t)!, 0) / targets.length : Number.POSITIVE_INFINITY
      }
      const diff = avg(a.id) - avg(b.id)
      if (Number.isFinite(diff) && Math.abs(diff) > 0.01) return diff
      return a.origY - b.origY || a.origX - b.origX
    })
  }

  // Measure each column; pack col 0 into a compact 2–3 column sub-grid when many source images feed a card.
  const colLayouts: LayoutResult[] = columns.map((col, index) => {
    const stackedH = col.reduce((sum, item) => sum + item.h, 0) + Math.max(0, col.length - 1) * CARD_GAP
    const mostlySources = col.every((item) => !isNode(item.shape) || item.shape.props.kind === 'prompt' || item.shape.props.kind === 'load-image')
    if (index === 0 && col.length >= 4 && mostlySources && stackedH > 1100) {
      const subCols = col.length >= 9 ? 3 : 2
      return packColumnsGrid(col, subCols, IMAGE_GAP)
    }
    const placed = new Map<TLShapeId, { x: number; y: number }>()
    let y = 0
    let w = 0
    for (const item of col) {
      placed.set(item.id, { x: 0, y })
      y += item.h + CARD_GAP
      w = Math.max(w, item.w)
    }
    return { placed, w, h: col.length ? y - CARD_GAP : 0 }
  })

  const maxH = Math.max(0, ...colLayouts.map((col) => col.h))
  const placed = new Map<TLShapeId, { x: number; y: number }>()
  let x = 0
  for (let c = 0; c < colLayouts.length; c++) {
    const col = colLayouts[c]
    if (!col.placed.size) continue
    // Center single-card columns vertically against taller source galleries for a balanced look.
    const yOffset = columns[c].length === 1 && col.h < maxH ? Math.round((maxH - col.h) / 2) : 0
    for (const [id, pos] of col.placed) {
      placed.set(id, { x: x + pos.x, y: yOffset + pos.y })
    }
    x += col.w + WIRE_COL_GAP
  }
  return { placed, w: x > 0 ? x - WIRE_COL_GAP : 0, h: maxH }
}

/** Arranges an arbitrary set of sibling shapes into neat, non-overlapping visual bands. */
function layoutShapes(editor: Editor, items: Item[]): LayoutResult {
  if (!items.length) return { placed: new Map(), w: 0, h: 0 }
  const itemById = new Map(items.map((item) => [item.id, item]))

  // 1) Extract internal pipeline edges and group connected workflows.
  const internalEdges = getEdges(editor)
    .map((edge) => ({ from: edge.from.nodeId, to: edge.to.nodeId }))
    .filter((edge) => itemById.has(edge.from) && itemById.has(edge.to) && edge.from !== edge.to)

  const neighbors = new Map<TLShapeId, Set<TLShapeId>>()
  for (const edge of internalEdges) {
    if (!neighbors.has(edge.from)) neighbors.set(edge.from, new Set())
    if (!neighbors.has(edge.to)) neighbors.set(edge.to, new Set())
    neighbors.get(edge.from)!.add(edge.to)
    neighbors.get(edge.to)!.add(edge.from)
  }

  const visited = new Set<TLShapeId>()
  const components: Item[][] = []
  for (const item of items) {
    if (!neighbors.has(item.id) || visited.has(item.id)) continue
    const comp: Item[] = []
    const queue = [item.id]
    visited.add(item.id)
    while (queue.length) {
      const current = queue.shift()!
      comp.push(itemById.get(current)!)
      for (const next of neighbors.get(current) ?? []) {
        if (!visited.has(next)) {
          visited.add(next)
          queue.push(next)
        }
      }
    }
    if (comp.length >= 2) components.push(comp)
  }

  // Sort components top-to-bottom / left-to-right by their existing bounding box.
  components.sort((a, b) => {
    const ay = Math.min(...a.map((item) => item.origY))
    const by = Math.min(...b.map((item) => item.origY))
    const ax = Math.min(...a.map((item) => item.origX))
    const bx = Math.min(...b.map((item) => item.origX))
    return Math.round((ay - by) / 200) || ax - bx || ay - by
  })

  const workflowIds = new Set(components.flatMap((comp) => comp.map((item) => item.id)))
  const workflowLayouts = components.map((comp) => layoutWorkflow(comp, internalEdges))
  const maxWorkflowW = Math.max(0, ...workflowLayouts.map((layout) => layout.w))

  // 2) Categorize unconnected items into clean visual groups.
  const free = items.filter((item) => !workflowIds.has(item.id))
  const cards = free.filter((item) => isNode(item.shape)).sort((a, b) => {
    const ka = isNode(a.shape) ? CARD_ORDER[a.shape.props.kind] : 99
    const kb = isNode(b.shape) ? CARD_ORDER[b.shape.props.kind] : 99
    return ka - kb || byReadingOrder(a, b)
  })
  const drafts = free.filter((item) => !isNode(item.shape) && (item.shape.type === 'html' || item.shape.type === 'frame')).sort(byReadingOrder)
  const images = free.filter((item) => item.shape.type === 'image').sort(byReadingOrder)
  const misc = free.filter((item) => !isNode(item.shape) && item.shape.type !== 'html' && item.shape.type !== 'frame' && item.shape.type !== 'image').sort((a, b) => {
    const rankType = (type: string) => type === 'note' ? 0 : type === 'text' ? 1 : type === 'group' ? 2 : 3
    return rankType(a.shape.type) - rankType(b.shape.type) || byReadingOrder(a, b)
  })

  const targetRowW = Math.max(1800, Math.min(3600, maxWorkflowW || 2200))
  const sections: LayoutResult[] = []

  // Section A: Wired workflows stacked cleanly so wires never cross between independent clusters.
  if (workflowLayouts.length) {
    const placed = new Map<TLShapeId, { x: number; y: number }>()
    let y = 0
    let w = 0
    for (const layout of workflowLayouts) {
      for (const [id, pos] of layout.placed) placed.set(id, { x: pos.x, y: y + pos.y })
      y += layout.h + CLUSTER_GAP
      w = Math.max(w, layout.w)
    }
    sections.push({ placed, w, h: y - CLUSTER_GAP })
  }

  // Section B: Standalone cards (Agent, Notes, Generate, Prompt …).
  if (cards.length) sections.push(packRows(cards, CARD_GAP, targetRowW))

  // Section C: HTML drafts & sub-frames (Guidelines, Website concepts …).
  if (drafts.length) sections.push(packRows(drafts, DRAFT_GAP, Math.max(2400, targetRowW)))

  // Section D: Loose reference images.
  if (images.length) sections.push(packRows(images, IMAGE_GAP, targetRowW))

  // Section E: Texts, sticky notes, shapes & groups.
  if (misc.length) sections.push(packRows(misc, MISC_GAP, Math.min(1800, targetRowW)))

  // Combine sections top-to-bottom with clear breathing room.
  const placed = new Map<TLShapeId, { x: number; y: number }>()
  let y = 0
  let totalW = 0
  for (const section of sections) {
    if (!section.placed.size) continue
    for (const [id, pos] of section.placed) placed.set(id, { x: pos.x, y: y + pos.y })
    y += section.h + SECTION_GAP
    totalW = Math.max(totalW, section.w)
  }
  return { placed, w: totalW, h: y > 0 ? y - SECTION_GAP : 0 }
}

/** Moves shapes so each visual bounding box top-left lands at `(originX + pos.x, originY + pos.y)`. */
function applyPlacements(editor: Editor, placed: Map<TLShapeId, { x: number; y: number }>, originX: number, originY: number) {
  const updates: { id: TLShapeId; type: TLShape['type']; x: number; y: number }[] = []
  for (const [id, pos] of placed) {
    const shape = editor.getShape(id)
    const bounds = shape && editor.getShapePageBounds(shape)
    if (!shape || !bounds) continue
    const dx = (originX + pos.x) - bounds.minX
    const dy = (originY + pos.y) - bounds.minY
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue
    updates.push({ id: shape.id, type: shape.type, x: Math.round(shape.x + dx), y: Math.round(shape.y + dy) })
  }
  if (updates.length) editor.updateShapes(updates)
  return updates.length
}

/** Internal tidy for one Bereich (caller owns history stopping point & transaction). */
function tidyAreaInternal(editor: Editor, areaId: TLShapeId) {
  const frame = editor.getShape(areaId)
  if (!isArea(frame)) throw new Error('Das ist kein Bereich.')
  const areaBounds = editor.getShapePageBounds(frame)
  if (!areaBounds) return 0

  const childIds = editor.getSortedChildIdsForParent(areaId)
  const children = childIds.map((id) => editor.getShape(id)).filter((shape): shape is TLShape => !!shape && shape.type !== 'pipeline-connection')
  const movable = children.filter((shape) => isMovable(editor, shape))
  const locked = children.filter((shape) => shape.isLocked)
  if (!movable.length) return 0

  const items = measure(editor, movable)
  const layout = layoutShapes(editor, items)
  const originX = areaBounds.minX + AREA_PADDING
  const originY = areaBounds.minY + AREA_PADDING
  const moved = applyPlacements(editor, layout.placed, originX, originY)

  // Fit the Bereich frame cleanly around tidied children (also keeping any locked children inside).
  const boxes = [new Box(areaBounds.minX, areaBounds.minY, Math.max(MIN_AREA_W, layout.w + AREA_PADDING * 2), Math.max(MIN_AREA_H, layout.h + AREA_PADDING * 2))]
  for (const shape of locked) {
    const bounds = editor.getShapePageBounds(shape)
    if (bounds) boxes.push(bounds.clone().expandBy(AREA_PADDING))
  }
  const fit = Box.Common(boxes)
  const nextW = Math.round(fit.maxX - areaBounds.minX)
  const nextH = Math.round(fit.maxY - areaBounds.minY)
  if (!frame.isLocked && (Math.abs(nextW - frame.props.w) >= 1 || Math.abs(nextH - frame.props.h) >= 1)) {
    editor.updateShape<TLFrameShape>({ id: frame.id, type: 'frame', props: { w: nextW, h: nextH } })
  }
  return moved
}

/** Human-readable toast text for a completed tidy run. */
export function tidySummary(result: TidyResult) {
  const title = result.scope === 'area' ? `Bereich „${result.name}“ aufgeräumt` : 'Board aufgeräumt'
  if (result.moved === 0) return { title, description: 'Alles ist bereits ordentlich angeordnet.' }
  const what = result.moved === 1 ? '1 Element geordnet' : `${result.moved} Elemente geordnet`
  return { title, description: `${what} · Rückgängig mit ⌘Z` }
}

/**
 * Tidies one Bereich (by id or name): organizes its wired workflows, cards, drafts, images and
 * texts with zero overlaps and fits the Bereich frame around them. Fully undoable with ⌘Z.
 */
export function tidyArea(editor: Editor, ref: string | TLShapeId): TidyResult {
  const area = findArea(editor, ref)
  editor.markHistoryStoppingPoint(`Bereich „${area.name}“ aufräumen`)
  let moved = 0
  editor.run(() => {
    moved = tidyAreaInternal(editor, area.id)
  })
  return { scope: 'area', id: area.id, name: area.name, areas: 1, moved }
}

/**
 * Tidies the entire current page:
 * 1) Tidies every Bereich internally and fits each Bereich frame.
 * 2) Arranges all Bereiche in a clean balanced grid with generous spacing.
 * 3) Tidies any loose top-level shapes outside Bereiche and places them neatly below.
 * Fully undoable with ⌘Z.
 */
export function tidyBoard(editor: Editor): TidyResult {
  const pageId = editor.getCurrentPageId()
  const areas = getAreas(editor)
  editor.markHistoryStoppingPoint('Board aufräumen')
  let moved = 0

  editor.run(() => {
    // 1) Tidy every Bereich internally.
    for (const area of areas) {
      moved += tidyAreaInternal(editor, area.id)
    }

    // 2) Arrange all Bereiche in a balanced, non-overlapping grid anchored near their current origin.
    const refreshedAreas = getAreas(editor)
    let originX = 0
    let originY = 0
    let areasBottom = 0

    if (refreshedAreas.length) {
      originX = Math.round(Math.min(...refreshedAreas.map((area) => area.bounds.minX)))
      originY = Math.round(Math.min(...refreshedAreas.map((area) => area.bounds.minY)))
      const cols = refreshedAreas.length <= 3 ? refreshedAreas.length : Math.ceil(Math.sqrt(refreshedAreas.length))
      const updates: { id: TLShapeId; type: 'frame'; x: number; y: number }[] = []
      let rowY = originY
      for (let start = 0; start < refreshedAreas.length; start += cols) {
        const row = refreshedAreas.slice(start, start + cols)
        let x = originX
        let rowH = 0
        for (const area of row) {
          const frame = editor.getShape(area.id)
          if (isArea(frame) && !frame.isLocked) {
            const dx = x - area.bounds.minX
            const dy = rowY - area.bounds.minY
            if (Math.abs(dx) >= 0.5 || Math.abs(dy) >= 0.5) {
              updates.push({ id: frame.id, type: 'frame', x: Math.round(frame.x + dx), y: Math.round(frame.y + dy) })
            }
          }
          x += Math.round(area.bounds.w) + AREA_GAP
          rowH = Math.max(rowH, Math.round(area.bounds.h))
        }
        rowY += rowH + AREA_GAP
      }
      if (updates.length) {
        editor.updateShapes(updates)
        moved += updates.length
      }
      areasBottom = rowY
    }

    // 3) Tidy loose top-level shapes outside Bereiche.
    const areaIds = new Set(refreshedAreas.map((area) => area.id))
    const looseShapes = editor
      .getSortedChildIdsForParent(pageId)
      .filter((id) => !areaIds.has(id))
      .map((id) => editor.getShape(id))
      .filter((shape): shape is TLShape => isMovable(editor, shape))

    if (looseShapes.length) {
      const items = measure(editor, looseShapes)
      const layout = layoutShapes(editor, items)
      const looseOriginX = refreshedAreas.length ? originX : Math.round(Math.min(...items.map((item) => item.origX)))
      const looseOriginY = refreshedAreas.length ? areasBottom : Math.round(Math.min(...items.map((item) => item.origY)))
      moved += applyPlacements(editor, layout.placed, looseOriginX, looseOriginY)
    }
  })

  return { scope: 'board', areas: areas.length, moved }
}
