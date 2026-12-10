import {
  SelectionForegroundOverlayUtil, Vec, useEditor, useValue, type TLSelectionForegroundOverlay,
} from 'tldraw'
import { slateAccent } from '../theme'

export class SlateSelectionOverlay extends SelectionForegroundOverlayUtil {
  override options = { zIndex: 100, lineWidth: 1 }

  override render(ctx: CanvasRenderingContext2D, overlays: TLSelectionForegroundOverlay[]) {
    super.render(ctx, overlays)
    const editor = this.editor
    const zoom = editor.getZoomLevel()
    const rotation = editor.getSelectionRotation()
    const resizing = editor.isIn('select.resizing')
    const bounds = editor.getSelectionRotatedPageBounds()
    ctx.save()
    if (resizing && bounds && editor.getOnlySelectedShape()?.type !== 'text') {
      ctx.save()
      ctx.translate(bounds.x, bounds.y)
      ctx.rotate(rotation)
      ctx.lineWidth = 1 / zoom
      ctx.strokeStyle = slateAccent
      ctx.strokeRect(0, 0, bounds.width, bounds.height)
      ctx.restore()
    }
    if (!editor.isIn('select.crop')) {
      ctx.fillStyle = '#FFFFFF'
      const side = 7 / zoom
      for (const overlay of overlays) {
        if (overlay.props.overlayType !== 'resize_handle' || !overlay.props.handle.includes('_')) continue
        const point = this.getGeometry(overlay)?.bounds.center
        if (!point) continue
        ctx.save()
        ctx.translate(point.x, point.y)
        ctx.rotate(rotation)
        ctx.fillRect(-side / 2, -side / 2, side, side)
        ctx.restore()
      }
    }
    ctx.restore()
  }
}

export function SelectionSize() {
  const editor = useEditor()
  const position = useValue('slate selection badge', () => {
    if (!editor.isInAny('select.idle', 'select.resizing', 'select.pointing_resize_handle', 'select.translating', 'select.rotating')) return
    const bounds = editor.getSelectionRotatedPageBounds()
    const pageBounds = editor.getSelectionPageBounds()
    if (!bounds || !pageBounds) return
    const viewport = editor.pageToViewport(new Vec(pageBounds.midX, pageBounds.maxY))
    return { x: viewport.x, y: viewport.y + 9, w: Math.round(bounds.w), h: Math.round(bounds.h) }
  }, [editor])

  if (!position) return null
  return <div className="slate-size-badge" style={{ left: position.x, top: position.y }}>
    {position.w} × {position.h}
  </div>
}
