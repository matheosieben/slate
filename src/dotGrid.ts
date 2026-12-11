import { react, type Editor } from 'tldraw'

const PAGE_GAP = 24
const MIN_SCREEN_GAP = 12

function offset(value: number, gap: number) {
  return ((value % gap) + gap) % gap
}

/**
 * Moves the dot / pixel grid with the camera. The custom properties go on `.tl-background` (the
 * only element that uses them): set on the editor container they are inherited by every shape,
 * so each camera frame restyled the whole canvas.
 */
export function installDotGrid(editor: Editor): () => void {
  const container = editor.getContainer()
  let target: HTMLElement | null = null
  const last = new Map<string, string>()
  const set = (name: string, value: string) => {
    if (last.get(name) === value) return
    last.set(name, value)
    target!.style.setProperty(name, value)
  }
  let retry = 0
  const apply = ({ x, y, z }: { x: number; y: number; z: number }) => {
    if (!target?.isConnected) {
      target = container.querySelector<HTMLElement>('.tl-background')
      last.clear()
      if (!target) {
        // Not rendered yet: try again next frame.
        cancelAnimationFrame(retry)
        retry = requestAnimationFrame(() => apply(editor.getCamera()))
        return
      }
    }
    let gap = PAGE_GAP * z
    while (gap < MIN_SCREEN_GAP) gap *= 4
    const pixels = Math.min(1, Math.max(0, (z - 4) / 4))
    set('--slate-grid-gap', `${gap}px`)
    set('--slate-grid-x', `${offset(x * z, gap) - gap / 2}px`)
    set('--slate-grid-y', `${offset(y * z, gap) - gap / 2}px`)
    set('--slate-dots-opacity', String(1 - pixels))
    set('--slate-pixels-opacity', String(pixels))
    set('--slate-pixel-gap', `${z}px`)
    set('--slate-pixel-x', `${offset(x * z, z)}px`)
    set('--slate-pixel-y', `${offset(y * z, z)}px`)
  }
  const stop = react('slate canvas grid', () => apply(editor.getCamera()))
  return () => {
    stop()
    cancelAnimationFrame(retry)
  }
}
