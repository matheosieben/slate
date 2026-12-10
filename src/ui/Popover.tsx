import { useEffect, useRef, useState, type ReactNode } from 'react'

export function Popover({ label, trigger, children, side = 'down', align = 'start', className = '' }: {
  label: string; trigger: ReactNode; children: (close: () => void) => ReactNode
  side?: 'up' | 'down'; align?: 'start' | 'end'; className?: string
}) {
  const root = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)

  useEffect(() => {
    if (!open) return
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setOpen(false)
      if (root.current?.contains(document.activeElement)) button.current?.focus()
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [open])

  return <div ref={root} className={`slate-popover ${className}`} data-open={open}>
    <button ref={button} type="button" className="slate-popover-trigger" data-tooltip={label} aria-label={label}
      aria-expanded={open} onClick={() => setOpen((value) => !value)}>{trigger}</button>
    {open && <div className="slate-surface slate-popover-content" role="menu" data-side={side} data-align={align}>{children(close)}</div>}
  </div>
}
