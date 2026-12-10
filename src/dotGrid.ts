import { react, type Editor } from 'tldraw'

const PAGE_GAP = 24
const MIN_SCREEN_GAP = 12

function offset(value: number, gap: number) {
  return ((value % gap) + gap) % gap
}

export function installDotGrid(editor: Editor): () => void {
  const { style } = editor.getContainer()
  return react('slate canvas grid', () => {
    const { x, y, z } = editor.getCamera()
    let gap = PAGE_GAP * z
    while (gap < MIN_SCREEN_GAP) gap *= 4
    const pixels = Math.min(1, Math.max(0, (z - 4) / 4))
    style.setProperty('--slate-grid-gap', `${gap}px`)
    style.setProperty('--slate-grid-x', `${offset(x * z, gap) - gap / 2}px`)
    style.setProperty('--slate-grid-y', `${offset(y * z, gap) - gap / 2}px`)
    style.setProperty('--slate-dots-opacity', String(1 - pixels))
    style.setProperty('--slate-pixels-opacity', String(pixels))
    style.setProperty('--slate-pixel-gap', `${z}px`)
    style.setProperty('--slate-pixel-x', `${offset(x * z, z)}px`)
    style.setProperty('--slate-pixel-y', `${offset(y * z, z)}px`)
  })
}
