// Brand kit: the brand's reusable building blocks (palettes, generation styles, type roles),
// stored as `brands/<name>.json` so the UI, agents (CLI/bridge) and other projects share one source.
import { ASPECTS, isAssetUrl, OUTPUT_MODES, type Aspect, type OutputMode } from './pipeline.ts'
import { parseEffectParams, type EffectPreset } from './effects.ts'
import { isTasteSlug } from './taste.ts'
import { BOARD_NAME_PATTERN, isBoardName } from './slate.ts'

export const DEFAULT_BRAND_KIT = 'brand'
export const BRAND_CHANGED = 'slate:brand-changed'
export const BRAND_KIT_PATTERN = BOARD_NAME_PATTERN
const kitName = new RegExp(`^${BRAND_KIT_PATTERN}$`)

/** `role` (ground, ink, accent …) comes from a taste guide: what the colour does in the brand. */
export type BrandColor = { hex: string; name: string; role?: string }
/** The first palette is the brand's main palette; `source` is the image it was extracted from. */
export type BrandPalette = { id: string; name: string; colors: BrandColor[]; source?: string }
/** A generation preset: prompt fragment, reference images (local asset URLs) and optional defaults. */
export type BrandPreset = {
  id: string; name: string; prompt: string; refs: string[]
  /** Palette id ('' = none); a generator's own palette choice wins. */
  palette: string; aspect?: Aspect; mode?: OutputMode
  /** Generate with a transparent background (cut-out logos, marks). */
  transparent?: boolean
}
/** Exact brand artwork (crest, logo variants) and saved reference images (with optional Brand Brain annotations). */
export type BrandAsset = {
  id: string; name: string; src: string; w: number; h: number; role: 'logo' | 'reference'
  /** Why this reference/asset matters (e.g. "Offset white dither + motion blur for the premium line"). */
  note?: string
  tags?: string[]
  /** Optional division id this asset belongs to (e.g. "premium"). */
  division?: string
}
export type FontFamily = 'sans' | 'serif' | 'mono'
export type BrandTypeRole = {
  id: string; name: string; family: FontFamily; weight: number; size: number; lineHeight: number; tracking: number
}
export type BrandTaste = {
  id: string; name: string; board: string; slug: string; source?: string
  feels: string; rules: string[]; swaps: string; avoid: string; values: Record<string, string>
}
/** Structured offer/product pillar in the Brand Brain. */
export type BrandOffer = {
  id: string; name: string; division?: string; summary: string; deliverables: string[]
}
/** Open strategic or touchpoint idea tracked in the Brand Brain. */
export type BrandIdea = {
  id: string; title: string; note: string; status: 'option' | 'active' | 'parked'
}
/** Core business & content identity of the brand. */
export type BrandIdentity = {
  positioning: string
  audience: string
  voice: string
  offers: BrandOffer[]
  ideas: BrandIdea[]
}
/** Sub-brand / division (e.g. a consulting vs. a premium line) with its own signature colour and mood. */
export type BrandDivision = {
  id: string; name: string; subtitle: string; accent: string; palette: string
  mood: string; whenToUse: string; preset?: string
}
/** One motif inside the brand's motif family (prevents repetitive single-motif usage). */
export type BrandMotif = {
  id: string; name: string; meaning: string; useFor: string
}
/** Visual motif grammar, signature craft techniques and explicit anti-slop boundaries. */
export type BrandMotifs = {
  principle: string
  family: BrandMotif[]
  signatures: string[]
  avoid: string
}
/** Reusable approved HTML section / UI block stored in the Brand Brain (e.g. Footer, Hero, Sparten-Split). */
export type BrandBlock = {
  id: string
  name: string
  src: string
  w: number
  h: number
  division?: string
  note?: string
}
export type BrandKit = {
  tastes: BrandTaste[]
  version: 1
  name: string
  /** Short brand brief; added to generation prompts when a style, division or palette is used. */
  description: string
  /** Brand Brain: strategy, offers, tone of voice and open ideas. */
  identity?: BrandIdentity
  /** Brand Brain: sub-brands / divisions with dedicated accent colours and moods. */
  divisions?: BrandDivision[]
  /** Brand Brain: motif family, signature visual techniques and explicit avoid rules. */
  motifs?: BrandMotifs
  /** Custom saved Effect Studio presets for this brand. */
  effectPresets?: EffectPreset[]
  /** Reusable approved HTML sections/blocks saved from the canvas. */
  blocks?: BrandBlock[]
  /** Optional local repo handoff folder (e.g. ~/Developer/my-site/brand-kit) for 1-click brand export sync. */
  exportTarget?: string
  palettes: BrandPalette[]
  presets: BrandPreset[]
  type: BrandTypeRole[]
  assets: BrandAsset[]
}

export const FONT_FAMILIES: Record<FontFamily, string> = { sans: 'Geist', serif: 'Geist Serif', mono: 'Geist Mono' }

export function isBrandKitName(name: string) {
  return kitName.test(name)
}

export function emptyBrandKit(name = 'Brand'): BrandKit {
  return {
    version: 1,
    name,
    description: '',
    palettes: [],
    presets: [],
    tastes: [],
    assets: [],
    type: [
      { id: 'display', name: 'Display', family: 'serif', weight: 400, size: 64, lineHeight: 1.05, tracking: -0.02 },
      { id: 'headline', name: 'Headline', family: 'sans', weight: 600, size: 32, lineHeight: 1.15, tracking: -0.01 },
      { id: 'body', name: 'Body', family: 'sans', weight: 400, size: 16, lineHeight: 1.5, tracking: 0 },
      { id: 'label', name: 'Label', family: 'mono', weight: 500, size: 12, lineHeight: 1.4, tracking: 0.04 },
    ],
  }
}

export function normalizeHexColor(value: unknown) {
  if (typeof value !== 'string') return undefined
  const hex = value.trim().replace(/^#/, '')
  if (/^[0-9a-f]{3}$/i.test(hex)) return '#' + [...hex.toUpperCase()].map((digit) => digit.repeat(2)).join('')
  if (/^[0-9a-f]{6}$/i.test(hex)) return '#' + hex.toUpperCase()
}

export function brandId(name: string, taken: Iterable<string> = []) {
  const used = new Set(taken)
  const base = name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'item'
  let id = base
  for (let i = 2; used.has(id); i++) id = `${base}-${i}`
  return id
}

/**
 * A readable palette name for an image file stem: technical names (Pinterest hashes, generator
 * runs, upload ids) become „Aus Pinterest-Bild“ / „Aus generiertem Bild“ / „Aus Bild“.
 */
export function imagePaletteName(stem: string) {
  const clean = stem.replace(/\.[a-z0-9]+$/i, '').replace(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-/i, '')
  if (/^pinterest-[0-9a-f]+$/i.test(clean)) return 'Aus Pinterest-Bild'
  if (/^(gen|run|out)-[\w-]*\d/i.test(clean)) return 'Aus generiertem Bild'
  if (/^(zwischenablage|chat-auswahl)/i.test(clean) || !clean || /^[0-9a-f-]{12,}$/i.test(clean)) return 'Aus Bild'
  // Image titles can be whole captions („Designed by … Get in touch via …“): first sentence, ~32 chars.
  const words = clean.replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim()
  const sentence = words.split(/(?<=\S)[.!?|•·]\s/)[0]
  if (sentence.length <= 32) return `Aus ${sentence}`
  const cut = sentence.slice(0, 32).replace(/\s+\S*$/, '')
  return `Aus ${cut.length >= 12 ? cut : sentence.slice(0, 32)} …`
}

/** `base`, or `base 2`, `base 3` … when taken. */
export function uniqueName(base: string, taken: Iterable<string>) {
  const used = new Set(taken)
  let name = base
  for (let n = 2; used.has(name); n++) name = `${base} ${n}`
  return name
}

const text = (value: unknown, max: number) => typeof value === 'string' ? value.trim().slice(0, max) : ''
const record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {}
const list = (value: unknown) => Array.isArray(value) ? value : []
const clamp = (value: unknown, min: number, max: number, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback

/** Validates and normalizes untrusted kit JSON (from disk, the UI or an agent). Throws on bad structure. */
export function parseBrandKit(input: unknown): BrandKit {
  const raw = record(input)
  if (raw.version !== undefined && raw.version !== 1) throw new Error('Unbekannte Brand-Kit-Version.')
  const ids = new Set<string>()
  const uniqueId = (value: unknown, name: string) => {
    const wanted = text(value, 40)
    const id = wanted && /^[a-z0-9][a-z0-9-]*$/.test(wanted) && !ids.has(wanted) ? wanted : brandId(name, ids)
    ids.add(id)
    return id
  }
  // Older extractions were named after the file („Aus pinterest-0b51…“); they get readable names.
  const technicalName = /^Aus ((?:pinterest-[0-9a-f]{8,}|(?:gen|run|out)-\d[\w-]*|[0-9a-f-]{12,}))$/i
  const rawPalettes = list(raw.palettes).slice(0, 50)
  const paletteNames = rawPalettes.map((entry) => text(record(entry).name, 80)).filter((name) => name && !technicalName.test(name))
  const palettes = rawPalettes.map((entry, i): BrandPalette => {
    const palette = record(entry)
    let name = text(palette.name, 80) || `Palette ${i + 1}`
    const technical = name.match(technicalName)
    if (technical) {
      name = uniqueName(imagePaletteName(technical[1]), paletteNames)
      paletteNames.push(name)
    }
    const colors = list(palette.colors).slice(0, 32).flatMap((value) => {
      const color = typeof value === 'string' ? { hex: value } : record(value)
      const hex = normalizeHexColor(color.hex)
      const role = text(color.role, 20)
      return hex ? [{ hex, name: text(color.name, 60), ...(/^[a-z]+$/.test(role) ? { role } : {}) }] : []
    })
    return { id: uniqueId(palette.id, name), name, colors, ...(text(palette.source, 2048) ? { source: text(palette.source, 2048) } : {}) }
  })
  const paletteIds = new Set(palettes.map(({ id }) => id))
  const presets = list(raw.presets ?? raw.styles).slice(0, 50).map((entry, i): BrandPreset => {
    const preset = record(entry)
    const name = text(preset.name, 80) || `Preset ${i + 1}`
    const refs = list(preset.refs).filter(isAssetUrl).slice(0, 6)
    const palette = typeof preset.palette === 'string' && paletteIds.has(preset.palette) ? preset.palette : ''
    const aspect = ASPECTS.find((value) => value === preset.aspect)
    const mode = OUTPUT_MODES.find((value) => value === preset.mode)
    return { id: uniqueId(preset.id, name), name, prompt: text(preset.prompt, 4000), refs, palette,
      ...(aspect ? { aspect } : {}), ...(mode ? { mode } : {}), ...(preset.transparent === true ? { transparent: true } : {}) }
  })
  const presetIds = new Set(presets.map(({ id }) => id))
  const divisionIds = new Set<string>()
  const uniqueDivisionId = (value: unknown, name: string) => {
    const wanted = text(value, 40)
    const id = wanted && /^[a-z0-9][a-z0-9-]*$/.test(wanted) && !divisionIds.has(wanted) ? wanted : brandId(name, divisionIds)
    divisionIds.add(id)
    return id
  }
  const divisions: BrandDivision[] = list(raw.divisions).slice(0, 16).map((entry, i): BrandDivision => {
    const div = record(entry)
    const name = text(div.name, 60) || `Sparte ${i + 1}`
    const palette = typeof div.palette === 'string' && paletteIds.has(div.palette) ? div.palette : ''
    const preset = typeof div.preset === 'string' && presetIds.has(div.preset) ? div.preset : undefined
    const accent = normalizeHexColor(div.accent) ?? '#010D3D'
    return {
      id: uniqueDivisionId(div.id, name),
      name,
      subtitle: text(div.subtitle, 120),
      accent,
      palette,
      mood: text(div.mood, 400),
      whenToUse: text(div.whenToUse, 400),
      ...(preset ? { preset } : {}),
    }
  })

  const rawIdentity = raw.identity ? record(raw.identity) : undefined
  const offerIds = new Set<string>()
  const ideaIds = new Set<string>()
  const identity: BrandIdentity | undefined = rawIdentity ? (() => {
    const positioning = text(rawIdentity.positioning, 1500)
    const audience = text(rawIdentity.audience, 800)
    const voice = text(rawIdentity.voice, 1000)
    const offers: BrandOffer[] = list(rawIdentity.offers).slice(0, 20).map((entry, i): BrandOffer => {
      const item = record(entry)
      const name = text(item.name, 80) || `Angebot ${i + 1}`
      const wanted = text(item.id, 40)
      const id = wanted && /^[a-z0-9][a-z0-9-]*$/.test(wanted) && !offerIds.has(wanted) ? wanted : brandId(name, offerIds)
      offerIds.add(id)
      const division = typeof item.division === 'string' && divisionIds.has(item.division) ? item.division : undefined
      return {
        id, name, ...(division ? { division } : {}),
        summary: text(item.summary, 600),
        deliverables: list(item.deliverables).slice(0, 16).map((d) => text(d, 160)).filter(Boolean),
      }
    })
    const ideas: BrandIdea[] = list(rawIdentity.ideas).slice(0, 30).map((entry, i): BrandIdea => {
      const item = record(entry)
      const title = text(item.title, 100) || `Idee ${i + 1}`
      const wanted = text(item.id, 40)
      const id = wanted && /^[a-z0-9][a-z0-9-]*$/.test(wanted) && !ideaIds.has(wanted) ? wanted : brandId(title, ideaIds)
      ideaIds.add(id)
      const status = item.status === 'active' || item.status === 'parked' ? item.status : 'option'
      return { id, title, note: text(item.note, 800), status }
    })
    return positioning || audience || voice || offers.length || ideas.length
      ? { positioning, audience, voice, offers, ideas }
      : undefined
  })() : undefined

  const rawMotifs = raw.motifs ? record(raw.motifs) : undefined
  const motifIds = new Set<string>()
  const motifs: BrandMotifs | undefined = rawMotifs ? (() => {
    const principle = text(rawMotifs.principle, 600)
    const family: BrandMotif[] = list(rawMotifs.family).slice(0, 24).map((entry, i): BrandMotif => {
      const item = record(entry)
      const name = text(item.name, 60) || `Motiv ${i + 1}`
      const wanted = text(item.id, 40)
      const id = wanted && /^[a-z0-9][a-z0-9-]*$/.test(wanted) && !motifIds.has(wanted) ? wanted : brandId(name, motifIds)
      motifIds.add(id)
      return { id, name, meaning: text(item.meaning, 240), useFor: text(item.useFor, 240) }
    })
    const signatures = list(rawMotifs.signatures).slice(0, 24).map((s) => text(s, 120)).filter(Boolean)
    const avoid = text(rawMotifs.avoid, 1200)
    return principle || family.length || signatures.length || avoid
      ? { principle, family, signatures, avoid }
      : undefined
  })() : undefined

  const assets = list(raw.assets).slice(0, 100).flatMap((entry, i): BrandAsset[] => {
    const asset = record(entry)
    if (!isAssetUrl(asset.src)) return []
    const name = text(asset.name, 80) || `Asset ${i + 1}`
    const note = text(asset.note, 600)
    const tags = list(asset.tags).slice(0, 12).map((t) => text(t, 40)).filter(Boolean)
    const division = typeof asset.division === 'string' && divisionIds.has(asset.division) ? asset.division : undefined
    return [{
      id: uniqueId(asset.id, name), name, src: asset.src, w: clamp(asset.w, 1, 20000, 512), h: clamp(asset.h, 1, 20000, 512),
      role: asset.role === 'logo' ? 'logo' : 'reference',
      ...(note ? { note } : {}),
      ...(tags.length ? { tags } : {}),
      ...(division ? { division } : {}),
    }]
  })
  const families = Object.keys(FONT_FAMILIES) as FontFamily[]
  const type = list(raw.type).slice(0, 24).map((entry, i) => {
    const role = record(entry)
    const name = text(role.name, 60) || `Rolle ${i + 1}`
    const family = families.find((value) => value === role.family) ?? 'sans'
    return {
      id: uniqueId(role.id, name), name, family,
      weight: Math.round(clamp(role.weight, 100, 900, 400) / 100) * 100,
      size: clamp(role.size, 6, 400, 16),
      lineHeight: clamp(role.lineHeight, 0.8, 3, 1.3),
      tracking: clamp(role.tracking, -0.2, 0.5, 0),
    }
  })
  if (raw.tastes !== undefined && !Array.isArray(raw.tastes)) throw new Error('Taste muss eine Liste sein.')
  const tastes = list(raw.tastes).slice(0, 50).map((value): BrandTaste => {
    const entry = record(value)
    if (typeof entry.board !== 'string' || !isBoardName(entry.board) || !isTasteSlug(entry.slug)) {
      throw new Error('Taste benötigt einen gültigen Boardnamen und Slug.')
    }
    const name = text(entry.name, 80) || entry.slug
    const values = Object.entries(record(entry.values)).filter(([key, val]) =>
      /^--taste-[\w-]{1,100}$/.test(key) && typeof val === 'string').slice(0, 64)
    return {
      id: uniqueId(entry.id, name), name, board: entry.board, slug: entry.slug,
      ...(text(entry.source, 2048) ? { source: text(entry.source, 2048) } : {}),
      feels: text(entry.feels, 2000), rules: list(entry.rules).slice(0, 32).map(rule => text(rule, 1000)).filter(Boolean),
      swaps: text(entry.swaps, 2000), avoid: text(entry.avoid, 2000),
      values: Object.fromEntries(values.map(([key, val]) => [key, text(val, 1000)])),
    }
  })
  const effectPresetIds = new Set<string>()
  const effectPresets: EffectPreset[] = list(raw.effectPresets).slice(0, 30).map((entry, i): EffectPreset => {
    const item = record(entry)
    const name = text(item.name, 80) || `Effekt ${i + 1}`
    const wanted = text(item.id, 40)
    const id = wanted && /^[a-z0-9][a-z0-9-]*$/.test(wanted) && !effectPresetIds.has(wanted) ? wanted : brandId(name, effectPresetIds)
    effectPresetIds.add(id)
    const params = parseEffectParams(item.params)
    params.preset = id
    return { id, name, subtitle: text(item.subtitle, 200), params }
  })

  const blockIds = new Set<string>()
  const blocks: BrandBlock[] = list(raw.blocks).slice(0, 40).flatMap((entry, i): BrandBlock[] => {
    const item = record(entry)
    if (typeof item.src !== 'string' || !/^\/assets\/[a-z0-9][a-z0-9-]*\/[^\s/]+\.html$/i.test(item.src)) return []
    const name = text(item.name, 80) || `Baustein ${i + 1}`
    const wanted = text(item.id, 40)
    const id = wanted && /^[a-z0-9][a-z0-9-]*$/.test(wanted) && !blockIds.has(wanted) ? wanted : brandId(name, blockIds)
    blockIds.add(id)
    const division = typeof item.division === 'string' && divisionIds.has(item.division) ? item.division : undefined
    const note = text(item.note, 400)
    return [{
      id, name, src: item.src, w: clamp(item.w, 120, 4000, 1280), h: clamp(item.h, 80, 4000, 720),
      ...(division ? { division } : {}),
      ...(note ? { note } : {}),
    }]
  })

  const exportTarget = text(raw.exportTarget, 300)

  return {
    version: 1,
    name: text(raw.name, 80) || 'Brand',
    description: text(raw.description, 4000),
    ...(identity ? { identity } : {}),
    ...(divisions.length ? { divisions } : {}),
    ...(motifs ? { motifs } : {}),
    ...(effectPresets.length ? { effectPresets } : {}),
    ...(blocks.length ? { blocks } : {}),
    ...(exportTarget ? { exportTarget } : {}),
    palettes, presets, type, assets, tastes,
  }
}

/** Design tokens for code (e.g. a website): CSS custom properties. */
export function brandTokensCss(kit: BrandKit) {
  const slug = (value: string) => value.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  const lines = [`/* ${kit.name} – generated by Slate */`, ':root {']
  for (const palette of kit.palettes) {
    palette.colors.forEach((color, i) => {
      lines.push(`  --${slug(palette.name)}-${slug(color.name) || i + 1}: ${color.hex};`)
    })
  }
  // Roles of the main palette (from a taste guide): --color-ground, --color-ink, --color-accent …
  const roles = new Set<string>()
  for (const color of kit.palettes[0]?.colors ?? []) {
    if (color.role && !roles.has(color.role)) { roles.add(color.role); lines.push(`  --color-${color.role}: ${color.hex};`) }
  }
  for (const division of kit.divisions ?? []) {
    lines.push(`  --division-${division.id}-accent: ${division.accent};`)
  }
  for (const role of kit.type) {
    const name = slug(role.name)
    lines.push(`  --font-${name}-family: "${FONT_FAMILIES[role.family]}";`)
    lines.push(`  --font-${name}-weight: ${role.weight};`)
    lines.push(`  --font-${name}-size: ${role.size}px;`)
    lines.push(`  --font-${name}-line-height: ${role.lineHeight};`)
    lines.push(`  --font-${name}-tracking: ${role.tracking}em;`)
  }
  lines.push('}')
  return lines.join('\n') + '\n'
}

/** The prompt text, references and colours a division, preset and palette add to a generation request. */
export function brandPromptParts(kit: BrandKit | undefined, presetId?: string, paletteId?: string, divisionId?: string) {
  const division = kit?.divisions?.find(({ id }) => id === divisionId)
  const preset = kit?.presets.find(({ id }) => id === (presetId || division?.preset))
  const palette = kit?.palettes.find(({ id }) => id === (paletteId || preset?.palette || division?.palette))
  const parts: string[] = []
  if (division) {
    parts.push(`Brand division: "${division.name}"${division.subtitle ? ` (${division.subtitle})` : ''}.${division.mood ? ` Visual mood: ${division.mood}` : ''} Signature accent: ${division.accent}.`)
  }
  if (preset?.prompt) parts.push(`Style direction: ${preset.prompt}`)
  const colors: BrandColor[] = palette?.colors.length
    ? palette.colors
    : division ? [{ hex: division.accent, name: division.name }] : []
  if (colors.length) {
    parts.push(`Use this colour palette and no other dominant colours: ${colors
      .map((color) => color.name ? `${color.hex} (${color.name})` : color.hex).join(', ')}.`)
  }
  const brandBrief = kit?.description || kit?.identity?.positioning
  if ((division || preset || palette) && brandBrief) parts.push(`Brand context: ${brandBrief}`)
  if ((division || preset || palette) && kit?.motifs?.principle) parts.push(`Visual principle: ${kit.motifs.principle}`)
  const avoid = kit?.motifs?.avoid?.trim() ?? ''
  return { parts, refs: preset?.refs ?? [], colors, preset, palette, division, avoid }
}

/** Compact, high-signal Brand Brain summary injected into every Slate Agent card. */
export function brandBrainContextLines(kit: BrandKit | undefined, divisionId?: string): string[] {
  if (!kit) return []
  const clip = (s: string, max: number) => {
    const flat = s.replace(/\s+/g, ' ').trim()
    return flat.length > max ? `${flat.slice(0, max)} …` : flat
  }
  const lines: string[] = []
  const activeDiv = divisionId ? kit.divisions?.find((d) => d.id === divisionId) : undefined
  lines.push(`Brand Brain („${kit.name}“${activeDiv ? ` · Fokus Sparte: ${activeDiv.name}` : ''}):`)
  const brief = kit.identity?.positioning || kit.description
  if (brief) lines.push(`  Positionierung: ${clip(brief, 400)}`)
  if (kit.identity?.audience) lines.push(`  Zielgruppe: ${clip(kit.identity.audience, 240)}`)
  if (kit.identity?.voice) lines.push(`  Tonalität: ${clip(kit.identity.voice, 260)}`)
  if (kit.identity?.offers.length) {
    lines.push(`  Angebote: ${kit.identity.offers.map((o) => `${o.name}${o.summary ? ` (${clip(o.summary, 110)})` : ''}`).join(' | ')}`)
  }
  if (kit.divisions?.length) {
    lines.push(`  Sparten: ${kit.divisions.map((d) => {
      const mark = d.id === divisionId ? ' [AKTIV]' : ''
      return `${d.id} „${d.name}“${mark} (${d.accent}${d.subtitle ? `, ${d.subtitle}` : ''}${d.mood ? ` – ${clip(d.mood, 100)}` : ''})`
    }).join(' | ')}`)
  }
  if (kit.motifs?.principle) lines.push(`  Visuelles Leitprinzip: ${clip(kit.motifs.principle, 300)}`)
  if (kit.motifs?.family.length) {
    lines.push(`  Motiv-Familie (für Abwechslung statt Wiederholung): ${kit.motifs.family.map((m) => `${m.name}${m.useFor ? ` (${clip(m.useFor, 70)})` : ''}`).join(' · ')}`)
  }
  if (kit.motifs?.signatures.length) lines.push(`  Signature-Techniken: ${kit.motifs.signatures.join(' · ')}`)
  if (kit.motifs?.avoid) lines.push(`  Vermeiden (strikt): ${clip(kit.motifs.avoid, 320)}`)
  if (kit.identity?.ideas.length) {
    const active = kit.identity.ideas.filter((i) => i.status !== 'parked')
    if (active.length) lines.push(`  Offene Ideen: ${active.map((i) => `${i.title} [${i.status}]`).join(' · ')}`)
  }
  if (kit.presets.length) lines.push(`  Presets im Marken-Kit: ${kit.presets.map((entry) => `${entry.id} („${entry.name}“)`).join(', ')}`)
  if (kit.palettes.length) {
    const shown = kit.palettes.slice(0, 6)
    lines.push(`  Paletten im Marken-Kit: ${shown.map((entry) => `${entry.id} („${entry.name}“: ${entry.colors.slice(0, 4).map((c) => c.hex).join(' ')})`).join(', ')}${kit.palettes.length > 6 ? ` (+${kit.palettes.length - 6} weitere)` : ''}`)
  }
  const annotated = kit.assets.filter((a) => a.note || a.role === 'logo').slice(0, 8)
  if (annotated.length) {
    lines.push(`  Marken-Assets & kuratierte Referenzen: ${annotated.map((a) => `${a.role === 'logo' ? '[Logo] ' : ''}${a.name}${a.division ? ` [${a.division}]` : ''}${a.note ? `: ${clip(a.note, 110)}` : ''} (${a.src})`).join(' | ')}`)
  }
  if (kit.effectPresets?.length) {
    lines.push(`  Eigene Effekt-Presets: ${kit.effectPresets.map((p) => `${p.id} („${p.name}“)`).join(', ')}`)
  }
  if (kit.blocks?.length) {
    lines.push(`  Kuratierte HTML-Bausteine: ${kit.blocks.slice(0, 8).map((b) => `${b.name}${b.division ? ` [${b.division}]` : ''} (${b.src})`).join(' · ')}`)
  }
  return lines
}

/** Markdown specification of the Brand Brain for exporting to downstream repos (e.g. a website repo). */
export function brandBriefMarkdown(kit: BrandKit): string {
  const sections: string[] = [`# ${kit.name} — Brand Brain\n`, `_Exportiert aus Slate_\n`]
  if (kit.description || kit.identity?.positioning) {
    sections.push('## Positionierung & Kern')
    if (kit.identity?.positioning) sections.push(kit.identity.positioning)
    else if (kit.description) sections.push(kit.description)
    if (kit.identity?.audience) sections.push(`\n**Zielgruppe:** ${kit.identity.audience}`)
    if (kit.identity?.voice) sections.push(`**Tonalität:** ${kit.identity.voice}`)
  }
  if (kit.divisions?.length) {
    sections.push('\n## Sparten-Architektur')
    for (const d of kit.divisions) {
      sections.push(`- **${d.name}** (\`${d.id}\`) · Akzent \`${d.accent}\`${d.subtitle ? ` — ${d.subtitle}` : ''}`)
      if (d.mood) sections.push(`  - Stimmung: ${d.mood}`)
      if (d.whenToUse) sections.push(`  - Einsatz: ${d.whenToUse}`)
    }
  }
  if (kit.identity?.offers.length) {
    sections.push('\n## Angebote')
    for (const o of kit.identity.offers) {
      sections.push(`- **${o.name}**${o.division ? ` (\`${o.division}\`)` : ''}: ${o.summary}`)
      if (o.deliverables.length) sections.push(`  - Bestandteile: ${o.deliverables.join(', ')}`)
    }
  }
  if (kit.motifs) {
    sections.push('\n## Visuelle Grammatik & Motiv-Familie')
    if (kit.motifs.principle) sections.push(`**Leitprinzip:** ${kit.motifs.principle}`)
    if (kit.motifs.family.length) {
      sections.push('\n### Motiv-Familie')
      for (const m of kit.motifs.family) {
        sections.push(`- **${m.name}**${m.meaning ? ` — ${m.meaning}` : ''}${m.useFor ? ` *(Einsatz: ${m.useFor})*` : ''}`)
      }
    }
    if (kit.motifs.signatures.length) sections.push(`\n**Signature-Techniken:** ${kit.motifs.signatures.join(' · ')}`)
    if (kit.motifs.avoid) sections.push(`\n**Vermeiden:** ${kit.motifs.avoid}`)
  }
  if (kit.palettes.length) {
    sections.push('\n## Farben')
    for (const p of kit.palettes.slice(0, 6)) {
      sections.push(`- **${p.name}** (\`${p.id}\`): ${p.colors.map((c) => `\`${c.hex}\`${c.name ? ` ${c.name}` : ''}${c.role ? ` [${c.role}]` : ''}`).join(', ')}`)
    }
  }
  if (kit.type.length) {
    sections.push('\n## Typografie (Geist / Geist Serif / Geist Mono)')
    for (const r of kit.type) {
      sections.push(`- **${r.name}**: ${FONT_FAMILIES[r.family]} · ${r.weight} · ${r.size}px / ${r.lineHeight} · tracking ${r.tracking}em`)
    }
  }
  if (kit.assets.length) {
    sections.push('\n## Logos & kuratierte Referenzen')
    for (const a of kit.assets) {
      sections.push(`- **${a.name}** (${a.role}${a.division ? `, \`${a.division}\`` : ''}): \`${a.src}\`${a.note ? ` — ${a.note}` : ''}`)
    }
  }
  if (kit.effectPresets?.length) {
    sections.push('\n## Gespeicherte Effekt-Studio-Presets')
    for (const p of kit.effectPresets) {
      sections.push(`- **${p.name}** (\`${p.id}\`) — Modus: \`${p.params.mode}\`, Ebene: \`${p.params.composite}\`, Farblook: \`${p.params.grade}\`${p.subtitle ? ` · ${p.subtitle}` : ''}`)
    }
  }
  if (kit.blocks?.length) {
    sections.push('\n## Kuratierte HTML-Bausteine')
    for (const b of kit.blocks) {
      sections.push(`- **${b.name}**${b.division ? ` (\`${b.division}\`)` : ''}: \`${b.src}\` (${b.w}×${b.h})${b.note ? ` — ${b.note}` : ''}`)
    }
  }
  return sections.join('\n') + '\n'
}
