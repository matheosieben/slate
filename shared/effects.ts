/**
 * Procedural Effect Studio parameters, presets and validators shared between Canvas UI,
 * Bridge/CLI/MCP and live web-component export.
 */

export const EFFECT_MODES = ['bayer', 'stipple', 'ascii', 'halftone', 'floyd', 'duotone'] as const
export type EffectMode = typeof EFFECT_MODES[number]

export const EFFECT_MASKS = ['full', 'edges', 'shadows', 'highlights'] as const
export type EffectMask = typeof EFFECT_MASKS[number]

export const EFFECT_COMPOSITES = ['replace', 'overlay'] as const
export type EffectComposite = typeof EFFECT_COMPOSITES[number]

export const EFFECT_GRADES = ['none', 'executive-orange', 'opacity-glow', 'advisory-paper', 'graphite-noir'] as const
export type EffectGrade = typeof EFFECT_GRADES[number]

export const EFFECT_GRADE_LABELS: Record<EffectGrade, string> = {
  none: 'Original',
  'executive-orange': 'Executive Orange',
  'opacity-glow': 'Opacity Glow',
  'advisory-paper': 'Advisory Papier',
  'graphite-noir': 'Graphit Noir',
}

export type EffectParams = {
  preset: string
  mode: EffectMode
  composite: EffectComposite
  mask: EffectMask
  /** Optional editorial colour-grading / atmospheric gradient map applied to the base image before overlay. */
  grade: EffectGrade
  /** Colour-grading blend strength (0–100). */
  gradeStrength: number
  /** Cell / dot / glyph pitch in pixels at 1000 px reference width (2–20). */
  scale: number
  /** Brightness / density bias (-80 to 80). */
  threshold: number
  /** Pre-contrast boost (-50 to 100). */
  contrast: number
  invert: boolean
  /** Ink / dither / ASCII colour (#RRGGBB). */
  fg: string
  /** Background colour when `composite === 'replace'` and `!transparentBg` (#RRGGBB). */
  bg: string
  /** Transparent alpha background in `replace` mode (ideal for website footers/overlays). */
  transparentBg: boolean
  /** Directional slow-shutter motion blur on the base image (0–40 px). */
  motionBlur: number
  /** Motion blur angle in degrees (-90 to 90; 0 = horizontal panning). */
  motionAngle: number
  /** Horizontal offset of the dither/ASCII overlay layer in px (-40 to 40). */
  offsetX: number
  /** Vertical offset of the dither/ASCII overlay layer in px (-40 to 40). */
  offsetY: number
  /** Organic edge / trail dispersion of stipple & dither dots (0–100, Mustang stardust drift). */
  scatter: number
  /** Opacity of the dither/ASCII overlay layer in `overlay` mode (0.1–1). */
  overlayOpacity: number
  /** Analog monochrome film grain strength (0–100). */
  grain: number
  /** Character ramp from sparse to dense for `ascii` mode. */
  charset: string
}

export type EffectPreset = {
  id: string
  name: string
  subtitle: string
  params: EffectParams
}

export const EFFECT_MODE_LABELS: Record<EffectMode, string> = {
  bayer: 'Bayer',
  stipple: 'Stipple',
  ascii: 'ASCII',
  halftone: 'Halftone',
  floyd: 'Floyd',
  duotone: 'Duotone',
}

export const EFFECT_MASK_LABELS: Record<EffectMask, string> = {
  full: 'Voll',
  edges: 'Kanten',
  shadows: 'Schatten',
  highlights: 'Lichter',
}

export const DEFAULT_EFFECT_PARAMS: EffectParams = {
  preset: 'advisory-dither',
  mode: 'bayer',
  composite: 'replace',
  mask: 'full',
  grade: 'none',
  gradeStrength: 0,
  scale: 4,
  threshold: 6,
  contrast: 22,
  invert: false,
  fg: '#010D3D',
  bg: '#FFFFFF',
  transparentBg: true,
  motionBlur: 0,
  motionAngle: 0,
  offsetX: 0,
  offsetY: 0,
  scatter: 0,
  overlayOpacity: 0.9,
  grain: 0,
  charset: ' .:o0',
}

export const EFFECT_PRESETS: EffectPreset[] = [
  {
    id: 'advisory-dither',
    name: 'Advisory · Architektur-Dither',
    subtitle: 'Monochromes Bayer-Raster in #010D3D auf Transparent (Dabir-Stil)',
    params: { ...DEFAULT_EFFECT_PARAMS },
  },
  {
    id: 'executive-offset',
    name: 'Executive · Offset-Dither',
    subtitle: 'Executive-Orange-Farblook + Motion Blur + verwehtes weißes Punktraster + Korn (Mustang-Stil)',
    params: {
      ...DEFAULT_EFFECT_PARAMS,
      preset: 'executive-offset',
      mode: 'stipple',
      composite: 'overlay',
      mask: 'shadows',
      grade: 'executive-orange',
      gradeStrength: 86,
      scale: 5,
      threshold: 4,
      contrast: 22,
      fg: '#FFFFFF',
      bg: '#FF4D00',
      transparentBg: false,
      motionBlur: 22,
      motionAngle: 0,
      offsetX: 14,
      offsetY: 6,
      scatter: 42,
      overlayOpacity: 0.88,
      grain: 24,
    },
  },
  {
    id: 'editorial-ascii',
    name: 'Editorial · Edge-ASCII',
    subtitle: 'Atmosphärischer Opacity-Verlauf + leuchtendes Kanten-ASCII (0 o : .) + Korn',
    params: {
      ...DEFAULT_EFFECT_PARAMS,
      preset: 'editorial-ascii',
      mode: 'ascii',
      composite: 'overlay',
      mask: 'edges',
      grade: 'opacity-glow',
      gradeStrength: 76,
      scale: 10,
      threshold: 0,
      contrast: 22,
      fg: '#FFFFFF',
      bg: '#141312',
      transparentBg: false,
      motionBlur: 0,
      offsetX: 0,
      offsetY: 0,
      scatter: 0,
      overlayOpacity: 0.92,
      grain: 20,
      charset: ' .:o0',
    },
  },
  {
    id: 'executive-signal',
    name: 'Executive · Signal-Dither',
    subtitle: 'Scharfes Bayer-Dither in Signalorange #FF4D00 auf Tiefgraphit',
    params: {
      ...DEFAULT_EFFECT_PARAMS,
      preset: 'executive-signal',
      mode: 'bayer',
      composite: 'replace',
      mask: 'full',
      scale: 4,
      threshold: 4,
      contrast: 24,
      invert: true,
      fg: '#FF4D00',
      bg: '#141312',
      transparentBg: false,
      grain: 14,
    },
  },
  {
    id: 'print-duotone',
    name: 'Print · Duotone & Korn',
    subtitle: 'Ruhiger Editorial-Zweiton in Nachtblau & Steincreme mit analogem Korn',
    params: {
      ...DEFAULT_EFFECT_PARAMS,
      preset: 'print-duotone',
      mode: 'duotone',
      composite: 'replace',
      mask: 'full',
      scale: 3,
      threshold: 0,
      contrast: 16,
      fg: '#010D3D',
      bg: '#E6E7E0',
      transparentBg: false,
      grain: 26,
    },
  },
]

const clamp = (value: unknown, min: number, max: number, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback

const hex = (value: unknown, fallback: string) =>
  typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value.trim()) ? value.trim().toUpperCase() : fallback

export function presetById(id: string | undefined, extra: EffectPreset[] = []): EffectPreset | undefined {
  return [...EFFECT_PRESETS, ...extra].find((p) => p.id === id)
}

/** Normalizes any partial or stored effect config into valid `EffectParams`. */
export function parseEffectParams(raw: unknown, base: EffectParams = DEFAULT_EFFECT_PARAMS, extraPresets: EffectPreset[] = []): EffectParams {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ...base }
  const input = raw as Record<string, unknown>
  const presetMatch = typeof input.preset === 'string' ? presetById(input.preset, extraPresets) : undefined
  const seed = presetMatch && Object.keys(input).length === 1 ? presetMatch.params : base
  const mode = EFFECT_MODES.find((m) => m === input.mode) ?? seed.mode
  const composite = EFFECT_COMPOSITES.find((c) => c === input.composite) ?? seed.composite
  const mask = EFFECT_MASKS.find((m) => m === input.mask) ?? seed.mask
  const grade = EFFECT_GRADES.find((g) => g === input.grade) ?? seed.grade
  const charsetRaw = typeof input.charset === 'string' ? input.charset.slice(0, 24) : seed.charset
  return {
    preset: typeof input.preset === 'string' ? input.preset : seed.preset,
    mode,
    composite,
    mask,
    grade,
    gradeStrength: Math.round(clamp(input.gradeStrength, 0, 100, seed.gradeStrength)),
    scale: Math.round(clamp(input.scale, 2, 20, seed.scale)),
    threshold: Math.round(clamp(input.threshold, -80, 80, seed.threshold)),
    contrast: Math.round(clamp(input.contrast, -50, 100, seed.contrast)),
    invert: typeof input.invert === 'boolean' ? input.invert : seed.invert,
    fg: hex(input.fg, seed.fg),
    bg: hex(input.bg, seed.bg),
    transparentBg: typeof input.transparentBg === 'boolean' ? input.transparentBg : seed.transparentBg,
    motionBlur: Math.round(clamp(input.motionBlur, 0, 40, seed.motionBlur)),
    motionAngle: Math.round(clamp(input.motionAngle, -90, 90, seed.motionAngle)),
    offsetX: Math.round(clamp(input.offsetX, -40, 40, seed.offsetX)),
    offsetY: Math.round(clamp(input.offsetY, -40, 40, seed.offsetY)),
    scatter: Math.round(clamp(input.scatter, 0, 100, seed.scatter)),
    overlayOpacity: Math.round(clamp(input.overlayOpacity, 0.1, 1, seed.overlayOpacity) * 100) / 100,
    grain: Math.round(clamp(input.grain, 0, 100, seed.grain)),
    charset: charsetRaw.length >= 2 ? charsetRaw : seed.charset,
  }
}
