import { DefaultColorStyle, type Editor, type TLDefaultColor, type TLDefaultColorStyle } from 'tldraw'
import { normalizeHex } from './shapes/designStyle'
import { slateThemes } from './theme'

// Free hex colours for tldraw's own shapes (text, note, draw, arrow, geo …). tldraw only knows named
// colours, so every hex in use is registered as a theme colour named `c` + six hex digits, e.g.
// `c0f172a`. Shapes store that name; the board registers what it uses before loading.

const NAME = /^c[0-9a-f]{6}$/

export const isHexColorName = (name: string) => NAME.test(name)
export const hexColorName = (hex: string) => `c${hex.slice(1).toLowerCase()}` as TLDefaultColorStyle
export const hexFromColorName = (name: string) => isHexColorName(name) ? `#${name.slice(1).toUpperCase()}` : undefined

function channels(hex: string) {
  const value = parseInt(hex.slice(1), 16)
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255]
}

function mix(hex: string, other: string, amount: number) {
  const a = channels(hex)
  const b = channels(other)
  return '#' + a.map((channel, i) => Math.round(channel + (b[i] - channel) * amount).toString(16).padStart(2, '0')).join('')
}

export function luminance(hex: string) {
  const [r, g, b] = channels(hex).map((channel) => {
    const value = channel / 255
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function variants(hex: string): TLDefaultColor {
  const dark = luminance(hex) < 0.4
  return {
    solid: hex, fill: hex, linedFill: mix(hex, '#ffffff', 0.15), semi: mix(hex, '#ffffff', 0.85), pattern: mix(hex, '#ffffff', 0.2),
    frameHeadingStroke: hex, frameHeadingFill: mix(hex, '#ffffff', 0.9), frameStroke: hex, frameFill: mix(hex, '#ffffff', 0.95),
    frameText: '#000000', noteFill: hex, noteText: dark ? '#ffffff' : '#000000', highlightSrgb: hex, highlightP3: hex,
  }
}

/** Makes sure every given hex (or colour name) is usable as a tldraw colour; returns the names. */
export function ensureHexColors(editor: Editor, colors: Iterable<string>) {
  const missing = new Map<string, string>()
  const names: TLDefaultColorStyle[] = []
  for (const color of colors) {
    const hex = color.startsWith('#') ? normalizeHex(color) : hexFromColorName(color)
    if (!hex) continue
    const name = hexColorName(hex)
    names.push(name)
    if (!DefaultColorStyle.values.includes(name) || !(name in editor.getCurrentTheme().colors.light)
      || !(name in slateThemes.default.colors.light)) missing.set(name, hex)
  }
  if (missing.size) {
    // tldraw re-runs registerColorsFromThemes(<themes prop>) on every editor render and drops colour
    // names the prop doesn't contain – so the prop object itself must carry them too, otherwise
    // pasting/duplicating a shape with a hex colour fails validation later.
    for (const [name, hex] of missing) {
      const value = variants(hex)
      ;(slateThemes.default.colors.light as Record<string, unknown>)[name] = value
      ;(slateThemes.default.colors.dark as Record<string, unknown>)[name] = value
    }
    editor.updateThemes((themes) => Object.fromEntries(Object.entries(themes).map(([id, theme]) => {
      const add = Object.fromEntries([...missing].map(([name, hex]) => [name, variants(hex)]))
      return [id, { ...theme, colors: { light: { ...theme.colors.light, ...add }, dark: { ...theme.colors.dark, ...add } } }]
    })) as ReturnType<Editor['getThemes']>)
    const unregistered = [...missing.keys()].filter((name) => !DefaultColorStyle.values.includes(name as TLDefaultColorStyle))
    if (unregistered.length) DefaultColorStyle.addValues(...unregistered as TLDefaultColorStyle[])
  }
  return names
}

/** Hex colour names used anywhere in a serialized board (props.color / props.labelColor). */
export function colorNamesIn(snapshot: unknown) {
  const names = new Set<string>()
  for (const match of JSON.stringify(snapshot ?? null).matchAll(/"(?:color|labelColor)":"(c[0-9a-f]{6})"/g)) names.add(match[1])
  return names
}
