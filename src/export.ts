import type { Editor, TLImageExportOptions, TLShapeId } from 'tldraw'
import { shapeName } from './ui/shapeNames'

export const exportFormats = ['png', 'svg'] as const
export const exportScales = [1, 2, 3] as const
export type ExportFormat = typeof exportFormats[number]
export type ExportScale = typeof exportScales[number]

export function renderDesignImage(editor: Editor, ids: TLShapeId[], options: TLImageExportOptions) {
  const shape = ids.length === 1 ? editor.getShape(ids[0]) : undefined
  if (shape?.type !== 'frame') return editor.toImage(ids, options)

  // tldraw substitutes its theme background when a single frame is the only requested ID.
  // Expanding the request keeps the frame's own SVG paint and tldraw's clipping.
  const composition = [...editor.getShapeAndDescendantIds(ids)]
  if (composition.length === 1) composition.push(shape.id)
  return editor.toImage(composition, {
    ...options, bounds: editor.getShapeMaskedPageBounds(shape), padding: 0, background: false,
  })
}

export async function exportDesign(editor: Editor, board: string, ids: TLShapeId[], format: ExportFormat, scale: ExportScale) {
  const visible = ids.filter((id) => !editor.isShapeHidden(id))
  if (!visible.length) throw new Error('Keine sichtbaren Ebenen zum Exportieren.')
  const shape = visible.length === 1 ? editor.getShape(visible[0]) : undefined
  const label = shape ? shapeName(shape, editor.getShapeUtil(shape).getText(shape)) : board
  const safe = label.normalize('NFC').replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 64)
  const filename = `${safe || board}@${scale}x.${format}`
  const { blob, width, height } = await renderDesignImage(editor, visible, {
    format, scale, pixelRatio: format === 'png' ? 1 : undefined, padding: 0, background: false,
  })
  const response = await fetch(`/api/exports/${encodeURIComponent(board)}/${encodeURIComponent(filename)}`, {
    method: 'POST', headers: { 'Content-Type': blob.type }, body: blob,
  })
  if (!response.ok) throw new Error(`Export konnte nicht gespeichert werden (${response.status}).`)
  return { blob, width, height, filename, path: `exports/${board}/${filename}` }
}

export function downloadExport(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
