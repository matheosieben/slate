import type { Editor, TLFrameShape, TLShape, TLShapeId } from 'tldraw'
import { createShapeId } from 'tldraw'
import { placeImage } from '../images'

/** One downloaded pin, as sent by the server's inspiration sync. */
export type InspirationPlacement = { key: string; src: string; w: number; h: number; mimeType?: string; title?: string; link?: string }

const COLUMNS = 4
const COLUMN = 240
const GAP = 16
const PAD = 32
const FRAME_W = PAD * 2 + COLUMNS * COLUMN + (COLUMNS - 1) * GAP

function sourceFrame(editor: Editor, source: string) {
  return editor.getCurrentPageShapes().find((shape): shape is TLFrameShape =>
    shape.type === 'frame' && shape.meta.inspirationSource === source)
}

/** Import keys already on any page (so a retried placement never duplicates). */
function placedKeys(editor: Editor) {
  const keys = new Set<string>()
  for (const record of editor.store.allRecords()) {
    if (record.typeName === 'shape' && typeof (record as TLShape).meta.importKey === 'string') keys.add((record as TLShape).meta.importKey as string)
  }
  return keys
}

/**
 * Places pins into the source's frame as a 4-column masonry (each image into the shortest column),
 * creating the frame right of the page content on first use and growing it as needed.
 */
export function placeInspiration(editor: Editor, source: string, frameName: string, url: string, items: InspirationPlacement[]) {
  const existing = placedKeys(editor)
  const fresh = items.filter((item) => !existing.has(item.key) && item.w > 0 && item.h > 0)
  const keys = items.filter((item) => existing.has(item.key)).map((item) => item.key)
  if (!fresh.length) return { keys, placed: [] as TLShapeId[] }

  const placed: TLShapeId[] = []
  editor.markHistoryStoppingPoint('Inspiration importieren')
  editor.run(() => {
    let frame = sourceFrame(editor, source)
    if (!frame) {
      const content = editor.getCurrentPageBounds()
      const id = createShapeId()
      editor.createShape({
        id, type: 'frame', x: content ? content.maxX + 200 : 0, y: content ? content.minY : 0,
        props: { name: frameName, w: FRAME_W, h: PAD * 2 }, meta: { inspirationSource: source, sourceUrl: url },
      })
      frame = editor.getShape(id) as TLFrameShape
    }
    const heights = Array.from({ length: COLUMNS }, () => PAD)
    for (const id of editor.getSortedChildIdsForParent(frame.id)) {
      const child = editor.getShape(id)
      const bounds = child && editor.getShapeGeometry(child).bounds
      if (!child || !bounds) continue
      const column = Math.min(COLUMNS - 1, Math.max(0, Math.round((child.x - PAD) / (COLUMN + GAP))))
      heights[column] = Math.max(heights[column], child.y + bounds.h + GAP)
    }
    for (const item of fresh) {
      const column = heights.indexOf(Math.min(...heights))
      const id = placeImage(editor, { src: item.src, w: item.w, h: item.h },
        { x: PAD + column * (COLUMN + GAP), y: heights[column], parentId: frame.id }, COLUMN,
        { name: item.title || 'Pinterest', mimeType: item.mimeType ?? null })
      editor.updateShape({ id, type: 'image', meta: { importKey: item.key, sourceUrl: item.link ?? '' } })
      heights[column] += Math.round(item.h * COLUMN / item.w) + GAP
      placed.push(id)
      keys.push(item.key)
    }
    editor.updateShape({ id: frame.id, type: 'frame', props: { h: Math.max(frame.props.h, Math.max(...heights) - GAP + PAD) } })
  })
  return { keys, placed }
}
