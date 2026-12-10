import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { useEditor, useValue, type Editor } from 'tldraw'
import { useBrandKit } from '../brand/store'
import { hexFromColorName } from '../colors'
import { normalizeHex } from '../shapes/designStyle'
import { Icon, IconButton } from './Icon'

type Hsv = { h: number; s: number; v: number }

export function hexToRgb(hex: string) {
  const value = parseInt(hex.slice(1), 16)
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255] as const
}

function rgbToHex(r: number, g: number, b: number) {
  return '#' + [r, g, b].map((channel) => Math.round(channel).toString(16).padStart(2, '0')).join('').toUpperCase()
}

function hexToHsv(hex: string): Hsv {
  const [r, g, b] = hexToRgb(hex).map((channel) => channel / 255)
  const max = Math.max(r, g, b)
  const delta = max - Math.min(r, g, b)
  let h = 0
  if (delta) {
    if (max === r) h = ((g - b) / delta) % 6
    else if (max === g) h = (b - r) / delta + 2
    else h = (r - g) / delta + 4
  }
  return { h: (h * 60 + 360) % 360, s: max ? delta / max : 0, v: max }
}

function hsvToHex({ h, s, v }: Hsv) {
  const f = (n: number) => {
    const k = (n + h / 60) % 6
    return 255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1)))
  }
  return rgbToHex(f(5), f(3), f(1))
}

const clamp = (value: number) => Math.min(1, Math.max(0, value))

/** Drag helper for the colour area and sliders: reports the pointer position as 0–1 fractions. */
function useDrag(onMove: (x: number, y: number) => void, onBegin?: () => void) {
  return {
    onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
      if (event.button !== 0) return
      event.preventDefault()
      onBegin?.()
      event.currentTarget.setPointerCapture(event.pointerId)
      const rect = event.currentTarget.getBoundingClientRect()
      onMove(clamp((event.clientX - rect.left) / rect.width), clamp((event.clientY - rect.top) / rect.height))
    },
    onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
      if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
      const rect = event.currentTarget.getBoundingClientRect()
      onMove(clamp((event.clientX - rect.left) / rect.width), clamp((event.clientY - rect.top) / rect.height))
    },
  }
}

/** Every distinct hex colour used on the current page (design fills/strokes and hex text colours). */
function pageColors(editor: Editor) {
  const found = new Set<string>()
  for (const shape of editor.getCurrentPageShapes()) {
    const props = shape.props as Record<string, unknown>
    const meta = shape.meta as Record<string, unknown>
    for (const value of [props.fill, props.stroke, meta.fill]) {
      const hex = typeof value === 'string' && normalizeHex(value)
      if (hex) found.add(hex)
    }
    const named = typeof props.color === 'string' && hexFromColorName(props.color)
    if (named) found.add(named)
    if (found.size >= 24) break
  }
  return [...found]
}

declare global {
  interface Window { EyeDropper?: new () => { open: () => Promise<{ sRGBHex: string }> } }
}

export type ColorPickerProps = {
  label: string
  value: string
  /** 0–1; the alpha slider and field only appear when given. */
  alpha?: number
  anchor: HTMLElement
  onChange: (hex: string, alpha?: number) => void
  /** Called once before a drag or edit, e.g. to mark an undo step. */
  onBegin?: () => void
  onClose: () => void
}

export function ColorPicker({ label, value, alpha, anchor, onChange, onBegin, onClose }: ColorPickerProps) {
  const editor = useEditor()
  const root = useRef<HTMLDivElement>(null)
  const [hsv, setHsv] = useState<Hsv>(() => hexToHsv(value))
  const [hexDraft, setHexDraft] = useState<string>()
  const [alphaDraft, setAlphaDraft] = useState<string>()
  const [position, setPosition] = useState({ top: 0, left: 0 })
  const last = useRef(value)
  const { kit } = useBrandKit(editor)
  const onPage = useValue('slate page colours', () => pageColors(editor), [editor])
  const hex = hsvToHex(hsv)

  // Follow outside changes (undo, another selection) without losing the hue of greys.
  useEffect(() => {
    if (value.toUpperCase() !== last.current.toUpperCase()) setHsv(hexToHsv(value))
    last.current = value
  }, [value])

  useLayoutEffect(() => {
    const place = () => {
      const panel = anchor.closest('.slate-inspector') ?? anchor
      const box = panel.getBoundingClientRect()
      const target = anchor.getBoundingClientRect()
      const height = root.current?.offsetHeight ?? 420
      const width = root.current?.offsetWidth ?? 248
      const left = box.left - width - 8 >= 8 ? box.left - width - 8 : Math.max(8, target.left)
      const top = Math.max(8, Math.min(target.top - 48, innerHeight - height - 8))
      setPosition({ top, left })
    }
    place()
    addEventListener('resize', place)
    return () => removeEventListener('resize', place)
  }, [anchor])

  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target) && !anchor.contains(event.target)) onClose()
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      onClose()
      anchor.focus()
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('keydown', escape, true)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('keydown', escape, true)
    }
  }, [anchor, onClose])

  function emit(next: Hsv, nextAlpha = alpha) {
    setHsv(next)
    const color = hsvToHex(next)
    last.current = color
    onChange(color, nextAlpha)
  }

  function choose(color: string) {
    onBegin?.()
    const next = hexToHsv(color)
    setHsv(next)
    last.current = color
    onChange(color, alpha)
  }

  const area = useDrag((x, y) => emit({ ...hsv, s: x, v: 1 - y }), onBegin)
  const hue = useDrag((x) => emit({ ...hsv, h: Math.min(359.9, x * 360) }), onBegin)
  const opacity = useDrag((x) => { onChange(hex, Math.round(x * 100) / 100) }, onBegin)
  const [r, g, b] = hexToRgb(hex)
  const palettes = kit?.palettes.filter((palette) => palette.colors.length) ?? []

  const content = <div ref={root} className="slate-surface slate-color-picker" role="dialog" aria-label={`${label}: Farbe`}
    style={{ top: position.top, left: position.left }}
    onPointerDown={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
    <div className="slate-picker-header">
      <span>{label}</span>
      <IconButton icon="close" label="Schließen" size={14} onClick={onClose} />
    </div>
    <div className="slate-picker-area" style={{ backgroundColor: hsvToHex({ h: hsv.h, s: 1, v: 1 }) }} {...area}
      role="slider" aria-label="Sättigung und Helligkeit" aria-valuetext={hex} tabIndex={0}
      onKeyDown={(event) => {
        const step = event.shiftKey ? 0.1 : 0.01
        const moves: Record<string, Partial<Hsv>> = {
          ArrowLeft: { s: clamp(hsv.s - step) }, ArrowRight: { s: clamp(hsv.s + step) },
          ArrowUp: { v: clamp(hsv.v + step) }, ArrowDown: { v: clamp(hsv.v - step) },
        }
        const move = moves[event.key]
        if (!move) return
        event.preventDefault()
        emit({ ...hsv, ...move })
      }}>
      <i style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, backgroundColor: hex }} />
    </div>
    <div className="slate-picker-sliders">
      {window.EyeDropper && <IconButton icon="pipette" label="Farbe vom Bildschirm aufnehmen" onClick={() => {
        const Dropper = window.EyeDropper
        if (!Dropper) return
        new Dropper().open().then(({ sRGBHex }) => {
          const color = normalizeHex(sRGBHex) ?? (sRGBHex.startsWith('rgb') ? rgbToHex(...(sRGBHex.match(/\d+/g)!.map(Number) as [number, number, number])) : undefined)
          if (color) choose(color)
        }, () => {})
      }} />}
      <div className="slate-picker-tracks">
        <div className="slate-picker-hue" {...hue} role="slider" aria-label="Farbton" aria-valuenow={Math.round(hsv.h)}
          aria-valuemin={0} aria-valuemax={360}>
          <i style={{ left: `${hsv.h / 3.6}%`, backgroundColor: hsvToHex({ h: hsv.h, s: 1, v: 1 }) }} />
        </div>
        {alpha !== undefined && <div className="slate-picker-alpha" {...opacity} role="slider" aria-label="Deckkraft"
          aria-valuenow={Math.round(alpha * 100)} aria-valuemin={0} aria-valuemax={100}
          style={{ '--picker-rgb': `${r} ${g} ${b}` } as CSSProperties}>
          <i style={{ left: `${alpha * 100}%` }} />
        </div>}
      </div>
    </div>
    <div className="slate-picker-values">
      <span className="slate-picker-format">Hex</span>
      <input aria-label="Hexwert" spellCheck={false} value={hexDraft ?? hex.slice(1)}
        onFocus={(event) => { onBegin?.(); event.currentTarget.select() }}
        onChange={(event) => {
          setHexDraft(event.currentTarget.value)
          const color = normalizeHex(event.currentTarget.value)
          if (color && event.currentTarget.value.replace('#', '').length === 6) { setHsv(hexToHsv(color)); last.current = color; onChange(color, alpha) }
        }}
        onBlur={() => {
          const color = hexDraft !== undefined && normalizeHex(hexDraft)
          if (color) { setHsv(hexToHsv(color)); last.current = color; onChange(color, alpha) }
          setHexDraft(undefined)
        }}
        onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }} />
      {alpha !== undefined && <label className="slate-picker-percent">
        <input aria-label="Deckkraft in Prozent" inputMode="numeric" value={alphaDraft ?? String(Math.round(alpha * 100))}
          onFocus={(event) => { onBegin?.(); event.currentTarget.select() }}
          onChange={(event) => setAlphaDraft(event.currentTarget.value)}
          onBlur={() => {
            const percent = Number(alphaDraft)
            if (alphaDraft !== undefined && Number.isFinite(percent)) onChange(hex, Math.min(100, Math.max(0, percent)) / 100)
            setAlphaDraft(undefined)
          }}
          onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }} />%
      </label>}
    </div>
    {palettes.map((palette) => <div key={palette.id} className="slate-picker-swatches">
      <div className="slate-picker-group">{palette.name}</div>
      <div>{palette.colors.map((color) => <button key={color.hex + color.name} type="button" aria-label={`${color.name} ${color.hex}`}
        data-tooltip={`${color.name} · ${color.hex}`} aria-pressed={color.hex === hex}
        style={{ backgroundColor: color.hex }} onClick={() => choose(color.hex)} />)}</div>
    </div>)}
    {onPage.length > 0 && <div className="slate-picker-swatches">
      <div className="slate-picker-group">Auf dieser Seite</div>
      <div>{onPage.map((color) => <button key={color} type="button" aria-label={color} data-tooltip={color}
        aria-pressed={color === hex} style={{ backgroundColor: color }} onClick={() => choose(color)} />)}</div>
    </div>}
  </div>
  return createPortal(content, editor.getContainer())
}
