import { createShapeId, toRichText, type Editor, type TLShape } from 'tldraw'
import { tasteUrl } from '../../shared/taste'
import { ensureHexColors } from '../colors'
import { reloadHtmlSource } from '../shapes/HtmlShapeUtil'
import type { Taste } from './read'

export function tasteMeta(shape: TLShape) {
  const meta = shape.meta.taste
  return meta && typeof meta === 'object' && !Array.isArray(meta) ? meta : undefined
}

export function tasteFrame(editor: Editor, slug: string) {
  const shapes = editor.getCurrentPageShapes().filter(shape => tasteMeta(shape)?.slug === slug)
  return shapes.find(shape => shape.type === 'frame') ?? shapes.find(shape => shape.type === 'html')
}

const gap = 48
export function placeTaste(editor: Editor, board: string, taste: Taste, heights: Record<string, number>, x?: number, y?: number) {
  const { slug, title, feels, rules, swaps, avoid } = taste
  const shapes = editor.getCurrentPageShapes().filter(shape => tasteMeta(shape)?.slug === slug)
  const frame = shapes.find(shape => shape.type === 'frame')
  const frameId = frame?.id ?? createShapeId()
  const header = shapes.find(shape => shape.type === 'text')
  const headerId = header?.id ?? createShapeId()
  const bounds = editor.getCurrentPageBounds()
  const name = 'Taste · ' + title
  const summary = [feels && 'Eindruck · ' + feels, ...rules.map(rule => '• ' + rule),
    swaps && 'Ersetzt · ' + swaps, avoid && 'Vermeiden · ' + avoid].filter(Boolean).join('\n')
  const pieces = new Set(taste.pieces.map(p => p.id))
  const headerWidth = Math.min(1960, Math.max(640, taste.pieces.reduce((sum, p) => sum + p.w + gap, -gap)))
  editor.markHistoryStoppingPoint('Taste platzieren')
  editor.run(() => {
    if (!frame) editor.createShape({ id: frameId, type: 'frame', x: x ?? (bounds ? bounds.maxX + 64 : 0), y: y ?? bounds?.minY ?? 0,
      props: { name, w: headerWidth + 2 * gap, h: 480 }, meta: { taste: { slug, piece: null } } })
    const props = { color: ensureHexColors(editor, ['#252525'])[0], richText: toRichText(summary), font: 'sans' as const, size: 's' as const, w: headerWidth, autoSize: false }
    if (header) editor.updateShape({ id: headerId, type: 'text', props })
    else editor.createShape({ id: headerId, parentId: frameId, type: 'text', x: gap, y: gap, props, meta: { taste: { slug, piece: null } } })
    editor.deleteShapes(shapes.filter(shape => shape.type === 'html' && !pieces.has(String(tasteMeta(shape)?.piece))).map(shape => shape.id))
    const inFrame = (shape: TLShape) => shape.parentId === frameId
    const moved = (shape: TLShape) => shape.meta.tasteX !== shape.x || shape.meta.tasteY !== shape.y
    const obstacles = shapes.filter(shape => shape.type === 'html' && inFrame(shape) && moved(shape) && pieces.has(String(tasteMeta(shape)?.piece)))
      .map(shape => ({ ...editor.getShapeGeometry(shape).bounds.toJson(), x: shape.x, y: shape.y }))
    let left = gap
    let top = (header?.y ?? gap) + editor.getShapeGeometry(headerId).bounds.h + gap
    let bottom = top
    for (const piece of taste.pieces) {
      const current = shapes.find(shape => shape.type === 'html' && tasteMeta(shape)?.piece === piece.id)
      const w = piece.w, h = piece.h ?? heights[piece.id] ?? 480
      const props = { src: reloadHtmlSource(tasteUrl(board, slug) + '?solo=' + encodeURIComponent(piece.id)), title: piece.name, w, h }
      if (current && (moved(current) || !inFrame(current))) {
        editor.updateShape({ id: current.id, type: 'html', props })
        continue
      }
      while (true) {
        if (left > gap && left + w > 2000 + gap) { left = gap; top = bottom + gap }
        const occupied = obstacles.find(r => left < r.x + r.w + gap && left + w + gap > r.x && top < r.y + r.h + gap && top + h + gap > r.y)
        if (!occupied) break
        bottom = Math.max(bottom, occupied.y + occupied.h)
        left = occupied.x + occupied.w + gap
      }
      const meta = { taste: { slug, piece: piece.id }, tasteX: left, tasteY: top }
      if (current) editor.updateShape({ id: current.id, type: 'html', x: left, y: top, props, meta: { ...current.meta, ...meta } })
      else editor.createShape({ id: createShapeId(), type: 'html', parentId: frameId, x: left, y: top, props, meta })
      left += w + gap
      bottom = Math.max(bottom, top + h)
    }
    let w = headerWidth + 2 * gap, h = gap
    for (const id of editor.getSortedChildIdsForParent(frameId)) {
      const child = editor.getShape(id)!
      const box = editor.getShapeGeometry(id).bounds
      w = Math.max(w, child.x + box.w + gap)
      h = Math.max(h, child.y + box.h + gap)
    }
    editor.updateShape({ id: frameId, type: 'frame', props: { name, w, h } })
  })
  return { id: frameId, name, pieces: taste.pieces.length }
}
