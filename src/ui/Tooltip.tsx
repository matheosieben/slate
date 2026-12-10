import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

type Tip = { text: string; shortcut?: string; rect: DOMRect }

/**
 * One app-wide tooltip for every element with `data-tooltip` (dark in both themes, like Figma).
 * Text after two spaces is shown as the keyboard shortcut: "Rechteck  R".
 */
export function Tooltips() {
  const [tip, setTip] = useState<Tip | null>(null)
  const bubble = useRef<HTMLDivElement>(null)
  const [offset, setOffset] = useState({ left: 0, top: 0 })

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    let current: Element | null = null
    let visible = false
    const show = (element: Element) => {
      const raw = element.getAttribute('data-tooltip')?.trim()
      if (!raw || element.matches('[aria-expanded="true"], :disabled')) return
      const [text, shortcut] = raw.split(/ {2,}/)
      visible = true
      setTip({ text, shortcut, rect: element.getBoundingClientRect() })
    }
    const hide = () => {
      clearTimeout(timer)
      current = null
      visible = false
      setTip(null)
    }
    const over = (event: PointerEvent) => {
      if (event.pointerType === 'touch' || event.buttons) return
      const element = event.target instanceof Element ? event.target.closest('[data-tooltip]') : null
      if (element === current) return
      current = element
      clearTimeout(timer)
      if (!element) {
        timer = setTimeout(hide, 80)
        return
      }
      // Once a tooltip is showing, neighbours show immediately (toolbar scanning).
      if (visible) show(element)
      else timer = setTimeout(() => show(element), 450)
    }
    document.addEventListener('pointerover', over)
    document.addEventListener('pointerdown', hide, true)
    document.addEventListener('keydown', hide, true)
    document.addEventListener('wheel', hide, { passive: true, capture: true })
    addEventListener('blur', hide)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('pointerover', over)
      document.removeEventListener('pointerdown', hide, true)
      document.removeEventListener('keydown', hide, true)
      document.removeEventListener('wheel', hide, { capture: true })
      removeEventListener('blur', hide)
    }
  }, [])

  useEffect(() => {
    if (!tip || !bubble.current) return
    const { width, height } = bubble.current.getBoundingClientRect()
    const below = tip.rect.bottom + 8 + height < innerHeight - 8
    setOffset({
      left: Math.max(8, Math.min(tip.rect.left + tip.rect.width / 2 - width / 2, innerWidth - width - 8)),
      top: below ? tip.rect.bottom + 8 : tip.rect.top - height - 8,
    })
  }, [tip])

  if (!tip) return null
  return createPortal(<div ref={bubble} className="slate-tooltip" role="tooltip" style={offset}>
    <span>{tip.text}</span>{tip.shortcut && <kbd>{tip.shortcut}</kbd>}
  </div>, document.body)
}
