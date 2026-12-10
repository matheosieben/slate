import { useMemo, useState } from 'react'
import { useEditor } from 'tldraw'
import { dragColor } from '../brand/actions'
import { useBrandKit } from '../brand/store'
import { normalizeHex } from '../shapes/designStyle'
import { colorHarmonies, type ColorRow } from './colorHarmony'
import { Icon } from './Icon'

const OPEN_KEY = 'slate:color-suggestions'
const MODE_KEY = 'slate:color-suggestions-mode'
const MODES = [['harmony', 'Zu dieser Farbe'], ['brand', 'Marken-Kit']] as const
type Mode = typeof MODES[number][0]

function readMode(): Mode {
  try { return localStorage.getItem(MODE_KEY) === 'brand' ? 'brand' : 'harmony' } catch { return 'harmony' }
}

function readOpen() {
  try { return localStorage.getItem(OPEN_KEY) === '1' } catch { return false }
}

/**
 * Collapsible „Passende Farben“ below a colour field: the brand kit's palettes plus tones,
 * harmonies and tinted neutrals of the current colour. A click applies the swatch.
 */
export function ColorSuggestions({ value, onPick, disabled }: {
  value: string | null; onPick: (hex: string) => void; disabled?: boolean
}) {
  const editor = useEditor()
  const { kit } = useBrandKit(editor)
  const [open, setOpenState] = useState(readOpen)
  const hex = value ? normalizeHex(value) : undefined
  const [preferredMode, setPreferredMode] = useState<Mode>(readMode)
  const brand = (kit?.palettes ?? []).slice(0, 4)
  const harmonies = useMemo(() => hex ? colorHarmonies(hex) : [], [hex])
  const mode = brand.length && (preferredMode === 'brand' || !harmonies.length) ? 'brand' : 'harmony'
  const rows: ColorRow[] = mode === 'harmony' ? harmonies : brand.map((palette) => ({
    id: palette.id, name: palette.name, hint: palette.name,
    colors: palette.colors.slice(0, 10).map((color) => color.hex.toUpperCase()),
  }))
  if (!rows.length) return null

  function setMode(next: Mode) {
    setPreferredMode(next)
    try { localStorage.setItem(MODE_KEY, next) } catch { /* Storage may be disabled. */ }
  }

  function setOpen(next: boolean) {
    setOpenState(next)
    try { localStorage.setItem(OPEN_KEY, next ? '1' : '0') } catch { /* Storage may be disabled. */ }
  }

  const current = hex?.toUpperCase()
  return <div className="slate-suggest">
    <button type="button" className="slate-suggest-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
      <Icon name="chevron" size={12} />Passende Farben
      {!open && <span className="slate-suggest-peek" aria-hidden>
        {rows[0].colors.slice(0, 6).map((color, i) => <i key={i} style={{ background: color }} />)}
      </span>}
    </button>
    {open && brand.length > 0 && harmonies.length > 0 &&
      <div className="slate-segmented slate-suggest-switch" role="group" aria-label="Farbvorschläge">
        {MODES.map(([value, label]) => <button key={value} type="button" aria-pressed={mode === value}
          onClick={() => setMode(value)}>{label}</button>)}
      </div>}
    {open && rows.map((row) => <div key={row.id} className="slate-suggest-row" data-brand={mode === 'brand' || undefined}>
      <span data-tooltip={row.hint}>{row.name}</span>
      <div role="group" aria-label={row.name}>
        {row.colors.map((color, i) => <button key={`${color}-${i}`} type="button" disabled={disabled}
          aria-label={`${row.name}: ${color}`} data-tooltip={`${color} · Ziehen: auf eine Ebene anwenden`} aria-pressed={color === current}
          draggable={!disabled} onDragStart={(event) => dragColor(event.dataTransfer, color)}
          style={{ background: color }} onClick={() => onPick(color)} />)}
      </div>
    </div>)}
  </div>
}
