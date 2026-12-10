import { useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { ColorPicker } from './ColorPicker'
import { Icon, type IconName } from './Icon'
import { normalizeHex } from '../shapes/designStyle'

export const MIXED = Symbol('mixed')
export type Mixed = typeof MIXED

export function sharedValue<T>(values: T[]): T | Mixed {
  const first = values[0]
  return values.length && values.every((value) => Object.is(value, first)) ? first : MIXED
}

function display(value: number | string | null | Mixed) {
  return value === MIXED || value === null ? '' : typeof value === 'number' ? String(Math.round(value * 100) / 100) : value
}

export function NumberField({ label, prefix, value, suffix, min = -Infinity, max = Infinity, onChange, disabled }: {
  label: string; prefix: ReactNode; value: number | Mixed; onChange: (value: number) => void; disabled?: boolean
  suffix?: string; min?: number; max?: number
}) {
  const input = useRef<HTMLInputElement>(null)
  const drag = useRef<{ start: number; initial: number; value: number } | null>(null)
  const [draft, setDraft] = useState<string>()
  const bound = (next: number) => Math.min(max, Math.max(min, next))
  const initial = value === MIXED ? 0 : value
  const proposed = (raw: string) => raw.trim() ? Number(raw.trim().replace(',', '.')) : NaN

  function commit(raw: string) {
    const next = proposed(raw)
    if (Number.isFinite(next) && next !== value) onChange(bound(next))
    setDraft(undefined)
  }

  return <div className="slate-input">
    <span className="slate-input-prefix" data-tooltip={label} onPointerDown={(event) => {
      if (disabled || event.button !== 0 || !event.isPrimary) return
      event.preventDefault()
      input.current?.blur()
      event.currentTarget.setPointerCapture(event.pointerId)
      drag.current = { start: event.clientX, initial, value: initial }
    }} onPointerMove={(event) => {
      const current = drag.current
      if (!current) return
      const delta = event.clientX - current.start
      current.value = bound(current.initial + delta * (event.shiftKey ? 10 : 1))
      setDraft(display(current.value))
    }} onPointerUp={() => {
      const current = drag.current
      drag.current = null
      if (current && current.initial !== current.value) onChange(current.value)
      else input.current?.focus()
      setDraft(undefined)
    }} onLostPointerCapture={() => { drag.current = null; setDraft(undefined) }}>{prefix}</span>
    <input ref={input} aria-label={label} disabled={disabled} inputMode="decimal" spellCheck={false}
      value={draft ?? display(value)} placeholder={value === MIXED ? 'Mixed' : undefined}
      onFocus={(event) => event.currentTarget.select()} onChange={(event) => setDraft(event.currentTarget.value)}
      onBlur={() => { if (draft !== undefined && !drag.current) commit(draft) }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur() }
        if (event.key === 'Escape') { event.stopPropagation(); setDraft(undefined) }
        if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
          event.preventDefault()
          event.stopPropagation()
          const raw = proposed(event.currentTarget.value)
          const next = bound((Number.isFinite(raw) ? raw : initial) + (event.key === 'ArrowUp' ? 1 : -1) * (event.shiftKey ? 10 : 1))
          onChange(next)
          setDraft(undefined)
        }
      }} />
    {suffix && <span className="slate-input-suffix">{suffix}</span>}
  </div>
}

export function TextField({ label, value, onChange, disabled }: {
  label: string; value: string | null | Mixed; onChange: (value: string) => void; disabled?: boolean
}) {
  const [draft, setDraft] = useState<string>()
  return <input aria-label={label} spellCheck={false} disabled={disabled} value={draft ?? display(value)}
    placeholder={value === MIXED ? 'Mixed' : undefined} onFocus={(event) => event.currentTarget.select()}
    onChange={(event) => setDraft(event.currentTarget.value)}
    onBlur={() => { if (draft !== undefined && draft !== value) onChange(draft); setDraft(undefined) }}
    onKeyDown={(event) => {
      if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur() }
      if (event.key === 'Escape') { event.stopPropagation(); setDraft(undefined) }
    }} />
}

/** Swatch + hex field; the swatch opens the Figma-like colour picker. */
export function ColorField({ label, value, alpha, onChange, onBegin, disabled }: {
  label: string; value: string | null | Mixed; onChange: (value: string, alpha?: number) => void; disabled?: boolean
  /** 0–1: shows the opacity slider in the picker. */
  alpha?: number
  /** Called once before an interactive change (picker drag, typing), e.g. to mark an undo step. */
  onBegin?: () => void
}) {
  const hex = typeof value === 'string' ? normalizeHex(value) : undefined
  const swatch = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  return <div className="slate-input slate-color-input">
    <button ref={swatch} type="button" className="slate-swatch" aria-label={`${label}: Farbe wählen`} data-tooltip="Farbe wählen"
      aria-expanded={open} disabled={disabled} data-mixed={value === MIXED || undefined}
      style={{ '--swatch': hex ?? 'transparent' } as CSSProperties} onClick={() => setOpen(!open)} />
    <TextField label={`${label} Hex`} value={value === MIXED ? value : hex ?? null} disabled={disabled}
      onChange={(raw) => { const color = normalizeHex(raw); if (color) { onBegin?.(); onChange(color, alpha) } }} />
    {open && swatch.current && <ColorPicker label={label} value={hex ?? '#D9D9D9'} alpha={alpha} anchor={swatch.current}
      onChange={onChange} onBegin={onBegin} onClose={() => setOpen(false)} />}
  </div>
}

export function Section({ title, icon, action, children }: {
  title: string; icon?: IconName; action?: ReactNode; children?: ReactNode
}) {
  return <section className="slate-section">
    <div className="slate-section-title">{icon && <Icon name={icon} size={14} />}<h3>{title}</h3>{action}</div>
    {children}
  </section>
}

/** Styled select with Slate's crisp chevron (replaces raw OS select chrome). */
export function SelectControl({ label, value, onChange, disabled, children, className }: {
  label: string; value: string | number; onChange: (value: string) => void; disabled?: boolean; children: ReactNode; className?: string
}) {
  return <span className={`slate-select ${className ?? ''}`}>
    <select aria-label={label} disabled={disabled} value={value} onChange={(event) => onChange(event.currentTarget.value)}>
      {children}
    </select>
    <Icon name="chevron" size={12} className="slate-select-chevron" />
  </span>
}

export function ChoiceField<T extends string>({ label, value, choices, onChange, disabled }: {
  label: string; value: T | Mixed; choices: readonly (readonly [T, string])[]
  onChange: (value: T) => void; disabled?: boolean
}) {
  return <label className="slate-choice">
    <span>{label}</span>
    <SelectControl label={label} disabled={disabled} value={value === MIXED ? '' : value} onChange={(next) => {
      const option = choices.find(([key]) => key === next)
      if (option) onChange(option[0])
    }}>
      {value === MIXED && <option value="" disabled>Mixed</option>}
      {choices.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
    </SelectControl>
  </label>
}

/** Figma-like row of toggle buttons (font, size, alignment) instead of a dropdown. */
export function SegmentField<T extends string>({ label, value, choices, onChange, disabled }: {
  label: string; value: T | Mixed
  /** key, accessible name (also the tooltip), visible content */
  choices: readonly (readonly [T, string, ReactNode])[]
  onChange: (value: T) => void; disabled?: boolean
}) {
  return <div className="slate-segment-field">
    <span>{label}</span>
    <div className="slate-segmented" role="group" aria-label={label} style={{ '--count': choices.length } as CSSProperties}>
      {choices.map(([key, name, content]) => <button key={key} type="button" aria-label={name} data-tooltip={name}
        aria-pressed={value === key} disabled={disabled} onClick={() => { if (value !== key) onChange(key) }}>{content}</button>)}
    </div>
  </div>
}
