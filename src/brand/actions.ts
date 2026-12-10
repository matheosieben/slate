import { Box, createShapeId, DefaultColorStyle, toRichText, type Editor, type TLShape, type TLShapeId } from 'tldraw'
import type { BrandPalette } from '../../shared/brand'
import { ensureHexColors } from '../colors'
import { normalizeHex } from '../shapes/designStyle'
import { frameDesign } from '../shapes/DesignFrame'
import { recolorSvgShapes, svgImageAsset } from '../svgColor'

/** Applies a hex colour to the selection: fills of design shapes/frames, colour of text, notes and sketches. */
export function applyColor(editor: Editor, hex: string, shapes: TLShape[] = editor.getSelectedShapes()) {
  if (editor.getIsReadonly() || !shapes.length) return 0
  const [name] = ensureHexColors(editor, [hex])
  let changed = 0
  editor.markHistoryStoppingPoint('Farbe anwenden')
  editor.run(() => {
    for (const shape of shapes) {
      if (editor.isShapeOrAncestorLocked(shape)) continue
      if (shape.type === 'design-rect' || shape.type === 'design-ellipse') {
        editor.updateShape({ id: shape.id, type: shape.type, props: { fill: hex } })
      } else if (shape.type === 'frame') {
        editor.updateShape({ id: shape.id, type: 'frame', props: { ...frameDesign(shape), fill: hex } as never })
      } else if (name && editor.getShapeStyleIfExists(shape, DefaultColorStyle) !== undefined) {
        editor.updateShape({ id: shape.id, type: shape.type, props: { color: name } } as never)
      } else continue
      changed++
    }
  })
  return changed
}

const COLOR_DRAG = 'application/x-slate-color'

export function dragColor(data: DataTransfer, hex: string) {
  data.setData(COLOR_DRAG, hex)
  data.effectAllowed = 'copy'
}

export function installColorDrop(editor: Editor) {
  const container = editor.getContainer()
  const accepts = (event: DragEvent) =>
    event.dataTransfer?.types.includes(COLOR_DRAG) && event.target instanceof Element && event.target.closest('.tl-canvas')

  function over(event: DragEvent) {
    if (!accepts(event) || !event.dataTransfer) return
    event.preventDefault()
    event.stopPropagation()
    event.dataTransfer.dropEffect = 'copy'
  }

  function drop(event: DragEvent) {
    if (!accepts(event) || !event.dataTransfer) return
    event.preventDefault()
    event.stopPropagation()
    const hex = normalizeHex(event.dataTransfer.getData(COLOR_DRAG))
    if (!hex) return
    const point = editor.screenToPage({ x: event.clientX, y: event.clientY })
    // Locked layers are skipped, like a click on the canvas would.
    const shape = editor.getShapeAtPoint(point, { hitInside: true, hitFrameInside: true, hitLabels: true })
    if (shape && !editor.isShapeOrAncestorLocked(shape)) {
      if (svgImageAsset(editor, shape)) void recolorSvgShapes(editor, hex, [shape])
      else applyColor(editor, hex, [shape])
    }
  }

  container.addEventListener('dragover', over, true)
  container.addEventListener('drop', drop, true)
  return () => {
    container.removeEventListener('dragover', over, true)
    container.removeEventListener('drop', drop, true)
  }
}

/** Lays a palette out as a swatch board (frame with labelled squares) at `at` or the viewport centre. */
export function placePalette(editor: Editor, palette: BrandPalette, at?: { x: number; y: number }) {
  const size = 120
  const gap = 24
  const pad = 40
  const w = pad * 2 + palette.colors.length * size + (palette.colors.length - 1) * gap
  const h = pad * 2 + size + 56
  const center = editor.getViewportPageBounds().center
  const frame = createShapeId()
  const [label] = ensureHexColors(editor, ['#1E1E1E'])
  editor.markHistoryStoppingPoint('Palette platzieren')
  editor.run(() => {
    editor.createShape({ id: frame, type: 'frame', x: at?.x ?? center.x - w / 2, y: at?.y ?? center.y - h / 2,
      props: { name: palette.name, w: Math.max(w, 240), h, fill: '#FFFFFF' } as never })
    palette.colors.forEach((color, i) => {
      const x = pad + i * (size + gap)
      editor.createShape({ id: createShapeId(), type: 'design-rect', parentId: frame, x, y: pad,
        props: { w: size, h: size, fill: color.hex, radius: 12, stroke: color.hex.toUpperCase() === '#FFFFFF' ? '#E6E6E6' : null } as never })
      editor.createShape({ id: createShapeId(), type: 'text', parentId: frame, x, y: pad + size + 10,
        props: { richText: toRichText(color.name ? `${color.name}\n${color.hex}` : color.hex), size: 's', font: 'mono', color: label, autoSize: true } as never })
    })
  })
  editor.select(frame)
  return frame
}

/** Bounds of a set of shapes in page space. */
export function shapesBounds(editor: Editor, ids: TLShapeId[]) {
  const boxes = ids.flatMap((id) => editor.getShapePageBounds(id) ?? [])
  return boxes.length ? Box.Common(boxes) : undefined
}
