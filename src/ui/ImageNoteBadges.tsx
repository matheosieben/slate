import { useEditor, useValue } from 'tldraw'
import { useBrandKit } from '../brand/store'

/**
 * Renders compact, non-intrusive reference note / division pills directly above annotated canvas
 * images so the user and reviewers immediately see *why* each reference sits on the board.
 * Mounted inside `CanvasOverlays` (automatically hidden during `?capture=1`).
 */
export function ImageNoteBadges() {
  const editor = useEditor()
  const { kit } = useBrandKit(editor)
  const items = useValue('annotated image badges', () => {
    const zoom = editor.getZoomLevel()
    if (zoom < 0.22) return []
    const viewport = editor.getViewportScreenBounds()
    const selected = new Set(editor.getSelectedShapeIds())
    const shapes = editor.getCurrentPageShapes()
    const out: { id: string; x: number; y: number; maxW: number; note: string; division: string }[] = []
    for (const shape of shapes) {
      if (shape.type !== 'image' || shape.meta.hidden === true) continue
      const note = typeof shape.meta.note === 'string' ? shape.meta.note.trim() : ''
      const division = typeof shape.meta.division === 'string' ? shape.meta.division.trim() : ''
      if (!note && !division) continue
      const bounds = editor.getShapePageBounds(shape)
      if (!bounds) continue
      const tl = editor.pageToScreen({ x: bounds.minX, y: bounds.minY })
      const br = editor.pageToScreen({ x: bounds.maxX, y: bounds.maxY })
      const x = tl.x - viewport.x
      const y = tl.y - viewport.y
      const w = br.x - tl.x
      if (x + w < 0 || x > viewport.w || y + (br.y - tl.y) < 0 || y > viewport.h + 40 || w < 64) continue
      // Tuck cleanly inside the top-left corner while selected so it never collides with tldraw's image toolbar above.
      const isSelected = selected.has(shape.id)
      out.push({
        id: shape.id,
        x: isSelected ? x + 8 : x,
        y: isSelected ? y + 8 : y - 24,
        maxW: Math.min(340, Math.max(120, Math.round(isSelected ? w - 16 : w))),
        note,
        division,
      })
    }
    return out
  }, [editor])

  if (!items.length) return null
  const divMap = new Map((kit?.divisions ?? []).map((d) => [d.id, d]))
  return <div className="slate-note-badges" aria-hidden="true">
    {items.map((item) => {
      const div = item.division ? divMap.get(item.division) : undefined
      return <div key={item.id} className="slate-note-badge" style={{ transform: `translate(${Math.round(item.x)}px, ${Math.round(item.y)}px)`, maxWidth: item.maxW }}>
        {div && <i style={{ background: div.accent }} />}
        {div && !item.note && <span>{div.name}</span>}
        {item.note && <span>{item.note}</span>}
      </div>
    })}
  </div>
}
