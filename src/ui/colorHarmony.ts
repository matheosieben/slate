// Colour suggestions for the inspector: tints/shades, harmonies and tinted neutrals of one colour,
// computed in OKLCH so steps look even (a royal blue gets a navy, a mist blue, a warm gold …).

type Lch = { l: number; c: number; h: number }

const toLinear = (v: number) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
const toGamma = (v: number) => v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055

function hexToLch(hex: string): Lch | null {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!match) return null
  const n = parseInt(match[1], 16)
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => toLinear(v / 255))
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  return { l: L, c: Math.hypot(A, B), h: ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360 }
}

function lchToRgb({ l, c, h }: Lch) {
  const a = c * Math.cos((h * Math.PI) / 180)
  const b = c * Math.sin((h * Math.PI) / 180)
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ]
}

/** Nearest displayable colour: lowers chroma until the colour fits into sRGB. */
function lchToHex(color: Lch) {
  let c = color.c
  let rgb = lchToRgb({ ...color, c })
  while (c > 0 && rgb.some((v) => v < -0.0005 || v > 1.0005)) {
    c = Math.max(0, c - 0.005)
    rgb = lchToRgb({ ...color, c })
  }
  return '#' + rgb.map((v) => Math.round(Math.min(1, Math.max(0, toGamma(Math.min(1, Math.max(0, v))))) * 255)
    .toString(16).padStart(2, '0')).join('').toUpperCase()
}

const spin = (h: number, by: number) => (h + by + 360) % 360

export type ColorRow = { id: string; name: string; hint: string; colors: string[] }

export function colorHarmonies(hex: string): ColorRow[] {
  const base = hexToLch(hex)
  if (!base) return []
  const { c, h } = base
  const chroma = Math.max(c, 0.02)
  const tones = [0.22, 0.33, 0.44, 0.56, 0.68, 0.81, 0.94].map((l) =>
    lchToHex({ l, c: chroma * (l > 0.85 ? 0.35 : l < 0.3 ? 0.7 : 1), h }))
  const neutrals = [0.16, 0.29, 0.44, 0.61, 0.8, 0.96].map((l) =>
    lchToHex({ l, c: Math.min(0.025, chroma * 0.18), h }))
  const at = (by: number, l: number) => lchToHex({
    l, c: Math.max(c * 0.8, 0.09), h: spin(c < 0.015 ? 250 : h, by),
  })
  const lightness = Math.min(0.74, Math.max(0.54, base.l))
  return [
    { id: 'tones', name: 'Abstufungen', hint: 'Dieselbe Farbe heller und dunkler', colors: tones },
    { id: 'neutrals', name: 'Neutrale', hint: 'Grautöne mit einem Hauch dieser Farbe', colors: neutrals },
    { id: 'accents', name: 'Akzente', hint: 'Zwei Nachbarfarben, die Gegenfarbe und ihre beiden Nachbarn',
      colors: [at(-30, lightness), at(30, lightness), at(180, 0.66), at(150, 0.72), at(210, 0.59)] },
  ]
}
