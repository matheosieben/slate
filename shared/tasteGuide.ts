// Taste 2: a brand's DNA, read from references and transferred onto our brand, as one fixed
// Guidelines card (pages 1600 × 900). Data: `assets/<board>/taste/<slug>/taste.json`; the template in
// `vendor/taste-guidelines/` draws every page from it. Spec: docs/taste-guidelines.md.

export const GUIDE_VERSION = 2
export const GUIDE_FILE = 'taste.json'
export const PAGE_W = 1600
export const PAGE_H = 900
/** Pages on the canvas: 4 per row, 80 apart, inside a frame „Guidelines · <title>“. */
export const GUIDE_GRID = { columns: 4, gap: 80, pad: 80 } as const
export const GUIDE_FRAME_PREFIX = 'Guidelines · '
export const GUIDE_ATTRIBUTION = 'Seitenrahmen nach „Basic Brand Guidelines“ von Reserve, Carlo Santi und Lauren Palma, CC BY 4.0'
/** The notepad that holds our brand's content (name, offer, audience, claims …). */
export const CONTENT_PAD = 'Marke · Inhalt'
export const CONTENT_TEMPLATE = [
  'Name: …',
  'Initialen: …',
  'Angebot: …',
  'Rolle / Untertitel: …',
  'Zielgruppe: …',
  'Claims (je Zeile einer): …',
  'Leistungen: …',
  'Ablauf: …',
  'Kontakt (Web, E-Mail, Telefon, Ort): …',
]

export const GUIDE_PURPOSES = ['dna', 'marke', 'website'] as const
export type GuidePurpose = typeof GUIDE_PURPOSES[number]

export type GuidePageKey =
  | 'dna' | 'cover' | 'attitude' | 'transfer' | 'mood' | 'marks' | 'logo-sizes' | 'color-versions' | 'palette'
  | 'color-shares' | 'type' | 'type-scale' | 'imagery-rules' | 'key-visuals' | 'elements'
  | 'applications-1' | 'applications-2' | 'primitives' | 'buttons' | 'components' | 'hero' | 'section' | 'reference'

/** `free`: the page's stage may be replaced by own HTML (`pages.<id>.html`). */
export type GuidePageDef = { id: string; key: GuidePageKey; title: string; chapter: string; purpose: GuidePurpose; free?: boolean }

export const GUIDE_PAGES: readonly GuidePageDef[] = [
  { id: '00', key: 'dna', title: 'Taste-Steckbrief', chapter: 'Stil-DNA', purpose: 'dna' },
  { id: '01', key: 'cover', title: 'Cover', chapter: 'Einführung', purpose: 'marke' },
  { id: '02', key: 'attitude', title: 'Haltung', chapter: 'Einführung', purpose: 'marke' },
  { id: '03', key: 'transfer', title: 'Übertragung', chapter: 'Herkunft', purpose: 'marke' },
  { id: '04', key: 'mood', title: 'Stimmungsbild', chapter: 'Einführung', purpose: 'marke', free: true },
  { id: '05', key: 'marks', title: 'Zeichen', chapter: 'Zeichen', purpose: 'marke' },
  { id: '06', key: 'logo-sizes', title: 'Logo-Größen', chapter: 'Zeichen', purpose: 'marke' },
  { id: '07', key: 'color-versions', title: 'Farbversionen', chapter: 'Zeichen', purpose: 'marke' },
  { id: '08', key: 'palette', title: 'Kernpalette', chapter: 'Farbe', purpose: 'marke' },
  { id: '09', key: 'color-shares', title: 'Farbanteile', chapter: 'Farbe', purpose: 'marke' },
  { id: '10', key: 'type', title: 'Schrift', chapter: 'Typografie', purpose: 'marke' },
  { id: '11', key: 'type-scale', title: 'Typo-Skala', chapter: 'Typografie', purpose: 'marke' },
  { id: '12', key: 'imagery-rules', title: 'Bildwelt · Regeln', chapter: 'Bildwelt', purpose: 'marke' },
  { id: '13', key: 'key-visuals', title: 'Bildwelt · Key Visuals', chapter: 'Bildwelt', purpose: 'marke' },
  { id: '14', key: 'elements', title: 'Grafische Elemente', chapter: 'Elemente', purpose: 'marke', free: true },
  { id: '15', key: 'applications-1', title: 'Anwendungen I', chapter: 'Anwendung', purpose: 'marke', free: true },
  { id: '16', key: 'applications-2', title: 'Anwendungen II', chapter: 'Anwendung', purpose: 'marke', free: true },
  { id: '17', key: 'primitives', title: 'Primitives', chapter: 'System', purpose: 'website' },
  { id: '18', key: 'buttons', title: 'Buttons', chapter: 'System', purpose: 'website' },
  { id: '19', key: 'components', title: 'Komponenten', chapter: 'System', purpose: 'website' },
  { id: '20', key: 'hero', title: 'Website-Hero', chapter: 'Website', purpose: 'website', free: true },
  { id: '21', key: 'section', title: 'Sektion', chapter: 'Website', purpose: 'website', free: true },
  { id: 'A', key: 'reference', title: 'Referenz', chapter: 'Anhang', purpose: 'marke' },
]

/** True when the taste is a compact 1-page DNA card (default) rather than the full 17–22 page Guidelines deck. */
export function isCompactTaste(purpose: readonly string[]) {
  return !purpose.includes('marke') && !purpose.includes('website')
}

/** The pages of a guide in their fixed order: 1 compact DNA sheet by default, or full „marke“ (+ „website“) Guidelines. */
export function guidePages(purpose: readonly string[]) {
  if (isCompactTaste(purpose)) return GUIDE_PAGES.filter((page) => page.purpose === 'dna')
  const wanted = new Set<string>(['marke', ...purpose.filter((entry) => entry !== 'dna')])
  return GUIDE_PAGES.filter((page) => wanted.has(page.purpose))
}

/** Top-left corner of page n (0-based) inside the guidelines frame. */
export function pageSlot(index: number, top = GUIDE_GRID.pad) {
  const { columns, gap, pad } = GUIDE_GRID
  return { x: pad + (index % columns) * (PAGE_W + gap), y: top + Math.floor(index / columns) * (PAGE_H + gap) }
}

// ── Data ─────────────────────────────────────────────────────────────────────────────────────────

export const COLOR_ROLES = ['ground', 'ink', 'accent', 'deep', 'surface', 'muted', 'support'] as const
export type ColorRole = typeof COLOR_ROLES[number]
export type GuideColor = { name: string; hex: string; role: ColorRole; share?: number; token?: string; cmyk?: number[]; note?: string }

export const TYPE_FAMILIES = { serif: 'Geist Serif', sans: 'Geist', mono: 'Geist Mono' } as const
export type TypeFamily = keyof typeof TYPE_FAMILIES
export type GuideTypeRole = {
  role: string; name?: string; family: TypeFamily; weight: number; size: number; line: number; tracking: number
  case?: 'upper' | 'none'; sample?: string; use?: string
  /** The reference's own face this role stands in for, e.g. „Didone-Serif (DARC)“. */
  from?: string
}

export const ELEMENT_KINDS = ['oval', 'line', 'pattern', 'seal', 'frame', 'svg'] as const
export type GuideElement = { kind: typeof ELEMENT_KINDS[number]; name: string; note?: string; svg?: string }

export type GuideImage = { src: string; note?: string; why?: string; prompt?: string; card?: string }
export type GuideReference = { id: string; src: string; note?: string; url?: string }

export type TasteGuide = {
  version: 2
  title: string
  purpose: GuidePurpose[]
  motif: string
  year: number
  /** Read all references of a project together („ganze Referenz“). */
  whole: boolean
  references: GuideReference[]
  dna: {
    attitude: { traits: string[]; text: string }
    imagery: { rules: string[]; light?: string; grade?: string; motion?: string; crop?: string; grain?: string }
    mark: { construction: string; rules: string[] }
    type: GuideTypeRole[]
    colors: GuideColor[]
    composition: string[]
    elements: GuideElement[]
    rules: string[]
    avoid: string
    /** Ready-to-use English visual style prompt for image generation presets (`taste kit`). */
    prompt?: string
    evidence: Record<string, string[]>
  }
  transfer: { from: string; to: string; note?: string }[]
  content: {
    name: string; initials: string; offer: string; role?: string; audience?: string; tagline?: string; claims: string[]
    services?: { title: string; text: string }[]; process?: { title: string; text: string }[]
    contact?: { web?: string; email?: string; phone?: string; city?: string }
    /** true = all content is tentative; or the keys that are („claims“, „contact.email“ …). */
    placeholder?: boolean | string[]
  }
  marks: {
    wordmark?: string; monogram?: string; symbol?: string
    lockups: { horizontal?: string; stacked?: string; seal?: string }
    /** Smallest size of the horizontal lockup on screen (px) and in print (mm). */
    minPx?: number; minMm?: number
    /** Variant the agent chose and why, from the Werkstatt runs. */
    chosen?: string
  }
  imagery: { pins: GuideImage[]; generated: GuideImage[] }
  mood: { image?: string; layout: 'center' | 'seal' | 'corner'; captions: { left?: string; right?: string; bottom?: string; top?: string }; dim: number }
  primitives?: {
    unit: number; radius: { control: number; card: number; pill: number }; stroke: number[]
    grid: { columns: number; gutter?: number; margin?: number }; motion: { ease: string; ms: number }
    shadow?: string
  }
  components?: Record<string, unknown>
  /** Per page: own texts (title, bullets, text) and, for free pages, own HTML for the stage. */
  pages: Record<string, { title?: string; bullets?: string[]; text?: string; html?: string }>
}

// ── Parsing ──────────────────────────────────────────────────────────────────────────────────────

type Issues = { problems: string[]; warnings: string[] }
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const record = (value: unknown) => isRecord(value) ? value : {}
const list = (value: unknown) => Array.isArray(value) ? value : []
const str = (value: unknown, max = 4000) => typeof value === 'string' ? value.trim().slice(0, max) : ''
const strs = (value: unknown, max = 64, len = 1000) => list(value).slice(0, max).map((item) => str(item, len)).filter(Boolean)
const num = (value: unknown, min: number, max: number, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback

export function normalizeHex(value: unknown) {
  if (typeof value !== 'string') return undefined
  const hex = value.trim().replace(/^#/, '')
  if (/^[0-9a-f]{3}$/i.test(hex)) return '#' + [...hex.toUpperCase()].map((digit) => digit.repeat(2)).join('')
  if (/^[0-9a-f]{6}$/i.test(hex)) return '#' + hex.toUpperCase()
}

/** Relative file in the taste folder (`marks/x.svg`, `kv.png`) or a board asset URL. */
export function isGuideFile(value: string) {
  return /^\/assets\/[a-z0-9_-]+\/[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9]+)?$/.test(value) ||
    (/^(?:(?:marks|pages|elements)\/)?[a-zA-Z0-9_-]+\.[a-zA-Z0-9]+$/.test(value))
}

/**
 * Reads untrusted taste.json: returns a complete guide (missing parts empty) plus what is wrong
 * (`problems`: the file must change) and what is missing or doubtful (`warnings`).
 */
export function parseTasteGuide(input: unknown): { guide: TasteGuide } & Issues {
  const problems: string[] = []
  const warnings: string[] = []
  const raw = record(input)
  if (raw.version !== GUIDE_VERSION) problems.push(`version muss ${GUIDE_VERSION} sein.`)
  const purpose = [...new Set(strs(raw.purpose))].flatMap((value) => {
    if ((GUIDE_PURPOSES as readonly string[]).includes(value)) return [value as GuidePurpose]
    problems.push(`purpose: unbekannter Zweck „${value}“ (dna, marke, website).`)
    return []
  })
  if (!purpose.length) purpose.push('dna')
  else if (purpose.includes('website') && !purpose.includes('marke')) purpose.unshift('marke')

  const file = (value: unknown, where: string) => {
    const path = str(value, 400)
    if (!path) return undefined
    if (!isGuideFile(path)) { problems.push(`${where}: „${path}“ ist kein Dateiname im Taste-Ordner und keine /assets/<board>/<datei>-URL.`); return undefined }
    return path
  }
  const image = (value: unknown, where: string): GuideImage | undefined => {
    const entry = typeof value === 'string' ? { src: value } : record(value)
    const src = file(entry.src, where)
    if (!src) return undefined
    return { src, ...optional({ note: str(entry.note, 300), why: str(entry.why, 300), prompt: str(entry.prompt, 4000), card: str(entry.card, 80) }) }
  }

  const references = list(raw.references).slice(0, 24).flatMap((value, i): GuideReference[] => {
    const entry = typeof value === 'string' ? { src: value } : record(value)
    const url = str(entry.url, 2000)
    const src = str(entry.src, 400)
    if (!src && !url) return []
    if (src && !isGuideFile(src)) { problems.push(`references.${i}: „${src}“ ist keine Bilddatei des Boards.`); return [] }
    return [{ id: str(entry.id, 40) || `ref-${i + 1}`, src, ...optional({ note: str(entry.note, 300), url }) }]
  })

  const dnaRaw = record(raw.dna)
  const attitudeRaw = record(dnaRaw.attitude)
  const imageryRaw = record(dnaRaw.imagery)
  const markRaw = record(dnaRaw.mark)
  const colors = list(dnaRaw.colors).slice(0, 10).flatMap((value, i): GuideColor[] => {
    const entry = record(value)
    const hex = normalizeHex(entry.hex)
    if (!hex) { problems.push(`dna.colors.${i}: ungültiger HEX-Wert „${String(entry.hex)}“.`); return [] }
    const role = (COLOR_ROLES as readonly string[]).includes(String(entry.role)) ? entry.role as ColorRole : 'support'
    if (entry.role !== undefined && role !== entry.role) warnings.push(`dna.colors.${i}: unbekannte Rolle „${String(entry.role)}“ – gilt als support.`)
    const cmyk = list(entry.cmyk).length === 4 ? list(entry.cmyk).map((n) => num(n, 0, 100, 0)) : undefined
    const share = typeof entry.share === 'number' ? num(entry.share > 1 ? entry.share / 100 : entry.share, 0, 1, 0) : undefined
    return [{ name: str(entry.name, 40) || `Farbe ${i + 1}`, hex, role, ...optional({ token: str(entry.token, 60), note: str(entry.note, 300) }),
      ...(share !== undefined ? { share } : {}), ...(cmyk ? { cmyk } : {}) }]
  })
  const type = list(dnaRaw.type).slice(0, 8).flatMap((value, i): GuideTypeRole[] => {
    const entry = record(value)
    let family = Object.keys(TYPE_FAMILIES).find((key) => key === entry.family) as TypeFamily | undefined
    const geist = str(entry.geist, 40)
    if (!family && geist) family = (Object.entries(TYPE_FAMILIES).find(([, name]) => name.toLowerCase() === geist.toLowerCase())?.[0]) as TypeFamily | undefined
    if (!family) { problems.push(`dna.type.${i}: family muss serif, sans oder mono sein (Geist Serif, Geist, Geist Mono).`); return [] }
    const role = str(entry.role, 30) || `rolle-${i + 1}`
    const tracking = num(entry.tracking, -0.2, 0.6, 0)
    return [{
      role, family, weight: Math.round(num(entry.weight, 100, 900, 400) / 100) * 100, size: num(entry.size, 6, 400, 16),
      line: num(entry.line ?? entry.lineHeight, 0.7, 3, 1.3), tracking,
      ...(entry.case === 'upper' ? { case: 'upper' as const } : {}),
      ...optional({ name: str(entry.name, 40), sample: str(entry.sample, 200), use: str(entry.use, 200), from: str(entry.from, 120) }),
    }]
  })
  const elements = list(dnaRaw.elements).slice(0, 8).flatMap((value, i): GuideElement[] => {
    if (typeof value === 'string') return value.trim() ? [{ kind: 'line', name: value.trim().slice(0, 120) }] : []
    const entry = record(value)
    const kind = ELEMENT_KINDS.find((k) => k === entry.kind)
    if (!kind) { problems.push(`dna.elements.${i}: kind muss ${ELEMENT_KINDS.join(', ')} sein.`); return [] }
    const svg = kind === 'svg' ? file(entry.svg, `dna.elements.${i}.svg`) : undefined
    return [{ kind, name: str(entry.name, 120) || kind, ...optional({ note: str(entry.note, 300), svg }) }]
  })
  const evidence = Object.fromEntries(Object.entries(record(dnaRaw.evidence)).slice(0, 80)
    .map(([key, refs]) => [key.slice(0, 80), strs(refs, 12, 40)] as const))

  const contentRaw = record(raw.content)
  const contactRaw = record(contentRaw.contact)
  const pairs = (value: unknown) => list(value).slice(0, 8).flatMap((item) => {
    const entry = record(item)
    const title = str(entry.title, 80)
    return title ? [{ title, text: str(entry.text, 400) }] : []
  })
  const placeholder = contentRaw.placeholder === true ? true : Array.isArray(contentRaw.placeholder) ? strs(contentRaw.placeholder, 40, 60) : undefined
  const contact = optional({ web: str(contactRaw.web, 120), email: str(contactRaw.email, 120), phone: str(contactRaw.phone, 60), city: str(contactRaw.city, 80) })

  const marksRaw = record(raw.marks)
  const lockRaw = record(marksRaw.lockups)
  const imageryData = record(raw.imagery)
  const moodRaw = record(raw.mood)
  const layout = (['center', 'seal', 'corner'] as const).find((value) => value === moodRaw.layout) ?? 'center'
  const captionsRaw = record(moodRaw.captions)

  const primitivesRaw = isRecord(raw.primitives) ? raw.primitives : undefined
  const radiusRaw = record(primitivesRaw?.radius)
  const gridRaw = record(primitivesRaw?.grid)
  const motionRaw = record(primitivesRaw?.motion)

  const pages: TasteGuide['pages'] = {}
  for (const [id, value] of Object.entries(record(raw.pages))) {
    const def = GUIDE_PAGES.find((page) => page.id === id)
    if (!def) { problems.push(`pages.${id}: unbekannte Seite (01–21, A).`); continue }
    const entry = record(value)
    const html = file(entry.html, `pages.${id}.html`)
    if (html && !def.free) problems.push(`pages.${id}.html: Seite ${id} (${def.title}) zeichnet die Vorlage aus den Daten – eigenes HTML nur für 04, 14, 15, 16, 20, 21.`)
    const bullets = strs(entry.bullets, 6, 200)
    pages[id] = { ...optional({ title: str(entry.title, 80), text: str(entry.text, 1400), html: def.free ? html : undefined }), ...(bullets.length ? { bullets } : {}) }
  }

  const guide: TasteGuide = {
    version: 2,
    title: str(raw.title, 120) || 'Ohne Titel',
    purpose,
    motif: str(raw.motif, 300),
    year: Math.round(num(raw.year, 2000, 2100, new Date().getFullYear())),
    whole: raw.whole === true,
    references,
    dna: {
      attitude: { traits: strs(attitudeRaw.traits, 6, 60), text: str(attitudeRaw.text, 1400) },
      imagery: { rules: strs(imageryRaw.rules, 8, 300), ...optional({ light: str(imageryRaw.light, 300), grade: str(imageryRaw.grade, 300),
        motion: str(imageryRaw.motion, 300), crop: str(imageryRaw.crop, 300), grain: str(imageryRaw.grain, 300) }) },
      mark: { construction: str(markRaw.construction, 1000), rules: strs(markRaw.rules, 8, 300) },
      type, colors,
      composition: strs(dnaRaw.composition, 8, 300),
      elements,
      rules: strs(dnaRaw.rules, 10, 300),
      avoid: str(dnaRaw.avoid, 1000),
      ...optional({ prompt: str(dnaRaw.prompt, 2000) }),
      evidence,
    },
    transfer: list(raw.transfer).slice(0, 12).flatMap((value) => {
      const entry = record(value)
      const from = str(entry.from, 120), to = str(entry.to, 120)
      return from && to ? [{ from, to, ...optional({ note: str(entry.note, 200) }) }] : []
    }),
    content: {
      name: str(contentRaw.name, 80), initials: str(contentRaw.initials, 6), offer: str(contentRaw.offer, 200),
      claims: strs(contentRaw.claims, 6, 200),
      ...optional({ role: str(contentRaw.role, 120), audience: str(contentRaw.audience, 300), tagline: str(contentRaw.tagline, 200) }),
      ...(pairs(contentRaw.services).length ? { services: pairs(contentRaw.services) } : {}),
      ...(pairs(contentRaw.process).length ? { process: pairs(contentRaw.process) } : {}),
      ...(Object.keys(contact).length ? { contact } : {}),
      ...(placeholder !== undefined ? { placeholder } : {}),
    },
    marks: {
      ...optional({ wordmark: file(marksRaw.wordmark, 'marks.wordmark'), monogram: file(marksRaw.monogram, 'marks.monogram'),
        symbol: file(marksRaw.symbol, 'marks.symbol'), chosen: str(marksRaw.chosen, 600) }),
      lockups: optional({ horizontal: file(lockRaw.horizontal, 'marks.lockups.horizontal'), stacked: file(lockRaw.stacked, 'marks.lockups.stacked'),
        seal: file(lockRaw.seal, 'marks.lockups.seal') }),
      ...(typeof marksRaw.minPx === 'number' ? { minPx: num(marksRaw.minPx, 8, 400, 24) } : {}),
      ...(typeof marksRaw.minMm === 'number' ? { minMm: num(marksRaw.minMm, 3, 200, 15) } : {}),
    },
    imagery: {
      pins: list(imageryData.pins).slice(0, 12).flatMap((value, i) => image(value, `imagery.pins.${i}`) ?? []),
      generated: list(imageryData.generated).slice(0, 6).flatMap((value, i) => image(value, `imagery.generated.${i}`) ?? []),
    },
    mood: {
      ...optional({ image: file(moodRaw.image, 'mood.image') }), layout,
      captions: optional({ left: str(captionsRaw.left, 80), right: str(captionsRaw.right, 80), bottom: str(captionsRaw.bottom, 80), top: str(captionsRaw.top, 80) }),
      dim: num(moodRaw.dim, 0, 0.9, 0.25),
    },
    ...(primitivesRaw ? { primitives: {
      unit: num(primitivesRaw.unit, 2, 32, 8),
      radius: { control: num(radiusRaw.control, 0, 64, 0), card: num(radiusRaw.card, 0, 64, 0), pill: num(radiusRaw.pill, 0, 999, 999) },
      stroke: list(primitivesRaw.stroke).slice(0, 4).map((n) => num(n, 0.5, 8, 1)),
      grid: { columns: Math.round(num(gridRaw.columns, 2, 24, 12)), ...(typeof gridRaw.gutter === 'number' ? { gutter: num(gridRaw.gutter, 0, 200, 24) } : {}),
        ...(typeof gridRaw.margin === 'number' ? { margin: num(gridRaw.margin, 0, 400, 80) } : {}) },
      motion: { ease: str(motionRaw.ease, 80) || 'cubic-bezier(.2,.8,.2,1)', ms: Math.round(num(motionRaw.ms, 0, 4000, 200)) },
      ...optional({ shadow: str(primitivesRaw.shadow, 200) }),
    } } : {}),
    ...(isRecord(raw.components) ? { components: raw.components } : {}),
    pages,
  }
  return { guide, problems, warnings }
}

/** Drops empty strings and undefined values. */
function optional<T extends Record<string, string | undefined>>(values: T) {
  return Object.fromEntries(Object.entries(values).filter(([, value]) => value)) as { [K in keyof T]?: string }
}

/**
 * Our content from the „Marke · Inhalt“ notepad: lines „Feld: Wert“ (template CONTENT_TEMPLATE);
 * values still „…“ stay empty, so the pages show a marked placeholder.
 */
const CONTENT_KEYS = ['name', 'initialen', 'monogramm', 'angebot', 'rolle', 'untertitel', 'zielgruppe', 'claim', 'tagline', 'leitsatz', 'leistung', 'ablauf', 'kontakt']
export function contentFromNotes(text: string): TasteGuide['content'] {
  const fields: Record<string, string> = {}
  let last = ''
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*([\p{L}][\p{L}\d ,/()·.-]{1,47}?)\s*:\s*(.*)$/u.exec(line)
    if (match && CONTENT_KEYS.some((key) => match[1].toLowerCase().startsWith(key))) {
      last = match[1].toLowerCase()
      fields[last] = match[2].trim()
    } else if (!line.trim()) last = '' // a blank line ends the field (notes are joined with blank lines)
    else if (last) fields[last] += '\n' + line.trim()
  }
  const value = (...keys: string[]) => {
    const key = Object.keys(fields).find((name) => keys.some((wanted) => name.startsWith(wanted)))
    const found = key ? fields[key].trim() : ''
    return /^(…|\.\.\.)$/.test(found) ? '' : found.replace(/^(…|\.\.\.)\n/, '')
  }
  const lines = (raw: string) => raw.split(/\n|;/).map((item) => item.replace(/^[-•]\s*/, '').trim()).filter((item) => item && item !== '…')
  const pairs = (raw: string) => lines(raw).map((item) => {
    const [title, ...rest] = item.split(/\s[–-]\s|:\s/)
    return { title: title.trim(), text: rest.join(' – ').trim() }
  })
  const contact: NonNullable<TasteGuide['content']['contact']> = {}
  for (const part of lines(value('kontakt'))) {
    for (const piece of part.split(/,\s*/)) {
      if (/@/.test(piece)) contact.email = piece
      else if (/^\+?[\d ()/-]{6,}$/.test(piece)) contact.phone = piece
      else if (/\.[a-z]{2,}(\/|$)/i.test(piece)) contact.web = piece
      else if (piece) contact.city = piece
    }
  }
  const name = value('name')
  return {
    name, initials: value('initialen', 'monogramm') || name.split(/\s+/).map((word) => word[0] ?? '').join('').toUpperCase().slice(0, 3),
    offer: value('angebot'), claims: lines(value('claim')).slice(0, 6),
    ...optional({ role: value('rolle', 'untertitel'), audience: value('zielgruppe'), tagline: value('tagline', 'leitsatz') }),
    ...(value('leistung') ? { services: pairs(value('leistung')).slice(0, 6) } : {}),
    ...(value('ablauf') ? { process: pairs(value('ablauf')).slice(0, 6) } : {}),
    ...(Object.keys(contact).length ? { contact } : {}),
  }
}

// ── Checks ───────────────────────────────────────────────────────────────────────────────────────

export function hexRgb(hex: string) {
  const n = parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255] as const
}
function luminance(hex: string) {
  const [r, g, b] = hexRgb(hex).map((c) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
export function contrast(a: string, b: string) {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m)
  return (x + 0.05) / (y + 0.05)
}

export const roleColor = (guide: TasteGuide, role: ColorRole) => guide.dna.colors.find((color) => color.role === role)

/** Placeholder markers `{{…}}` in any text of the guide. */
export function placeholderCount(guide: TasteGuide) {
  return (JSON.stringify(guide).match(/\{\{[^{}]+\}\}/g) ?? []).length
}

/**
 * What the template needs per page, and checks that need no files: contrast, shares, type roles,
 * content against the „Marke · Inhalt“ notepad (`notes`: its text, when the board has it).
 */
export function checkTasteGuide(guide: TasteGuide, notes?: string): Issues {
  const problems: string[] = []
  const warnings: string[] = []
  const pages = guidePages(guide.purpose)
  const need = (page: GuidePageKey, ok: unknown, what: string) => {
    const def = pages.find((entry) => entry.key === page)
    if (def && !ok) warnings.push(`Seite ${def.id} ${def.title}: ${what}`)
  }
  const { dna, marks, content, imagery } = guide
  const ground = roleColor(guide, 'ground')
  const ink = roleColor(guide, 'ink')
  if (!ground || !ink) problems.push('dna.colors braucht je eine Farbe mit role ground und ink (Grund und Schrift der Seiten).')
  if (ground && ink && contrast(ground.hex, ink.hex) < 4.5) {
    problems.push(`Kontrast Schrift ${ink.hex} auf Grund ${ground.hex} ist ${contrast(ground.hex, ink.hex).toFixed(1)}:1 – mindestens 4,5:1.`)
  }
  const deep = roleColor(guide, 'deep')
  if (deep && ground && contrast(deep.hex, ground.hex) < 4.5) warnings.push(`Kontrast Grund ${ground.hex} auf Dunkel ${deep.hex} ist ${contrast(deep.hex, ground.hex).toFixed(1)}:1 – unter 4,5:1.`)
  const muted = roleColor(guide, 'muted')
  if (muted && ground && contrast(muted.hex, ground.hex) < 4.5) warnings.push(`muted ${muted.hex} auf Grund erreicht nur ${contrast(muted.hex, ground.hex).toFixed(1)}:1 – nur für große Schrift oder Flächen.`)
  const shares = dna.colors.filter((color) => color.share !== undefined)
  const sum = shares.reduce((total, color) => total + (color.share ?? 0), 0)
  if (shares.length && Math.abs(sum - 1) > 0.05) warnings.push(`Farbanteile ergeben ${Math.round(sum * 100)} % statt 100 %.`)

  // Compact 1-page Taste DNA card: lightweight essentials only (no notepad, pins, generated visuals, or 3 SVGs required).
  if (isCompactTaste(guide.purpose)) {
    need('dna', dna.attitude.traits.length >= 2 && dna.attitude.text, 'dna.attitude braucht mindestens zwei traits und einen kurzen text.')
    need('dna', dna.colors.length >= 2, 'mindestens zwei Farben in dna.colors (ground + ink).')
    need('dna', dna.type.length >= 2, 'mindestens zwei Typo-Rollen in dna.type.')
    need('dna', dna.imagery.rules.length >= 2 || dna.prompt, 'mindestens zwei Bildwelt-Regeln oder ein dna.prompt-Rezept.')
    need('dna', guide.references.some((ref) => ref.src || ref.url), 'keine Referenzen hinterlegt.')
    for (const role of dna.type) {
      if (role.case === 'upper' && role.tracking < 0.02) warnings.push(`dna.type ${role.role}: Versalien ohne Laufweite (tracking ≥ 0.02 empfohlen).`)
    }
    return { problems, warnings }
  }

  need('cover', content.name || marks.wordmark, 'content.name oder marks.wordmark fehlt.')
  need('attitude', dna.attitude.traits.length >= 3 && dna.attitude.text, 'dna.attitude braucht drei traits und text.')
  need('transfer', guide.references.length, 'references fehlen.')
  need('transfer', guide.transfer.length, 'transfer (Referenz → wir) fehlt.')
  need('mood', guide.mood.image || imagery.generated.length || guide.pages['04']?.html, 'mood.image oder ein Key Visual fehlt.')
  for (const key of ['wordmark', 'monogram', 'symbol'] as const) {
    need('marks', marks[key], `marks.${key} fehlt – die Seite zeigt einen Platzhalter.`)
  }
  need('logo-sizes', marks.lockups.horizontal || marks.wordmark, 'marks.lockups.horizontal (oder wordmark) fehlt.')
  need('palette', dna.colors.length >= 3, 'mindestens drei Farben in dna.colors.')
  need('color-shares', shares.length >= 2, 'share je Farbe fehlt (Anteile 0–1).')
  need('type', dna.type.length >= 3, 'mindestens drei Typo-Rollen in dna.type.')
  need('imagery-rules', dna.imagery.rules.length >= 4, 'vier bis sechs Regeln in dna.imagery.rules.')
  need('imagery-rules', imagery.pins.length >= 6, `${imagery.pins.length} Pinterest-Pins in imagery.pins – Ziel 6–8.`)
  need('key-visuals', imagery.generated.length >= 2, `${imagery.generated.length} Key Visuals in imagery.generated – Ziel 2–4.`)
  need('elements', dna.elements.length >= 2 || guide.pages['14']?.html, 'mindestens zwei grafische Elemente in dna.elements.')
  need('primitives', guide.primitives, 'primitives fehlen (unit, radius, stroke, grid, motion).')
  need('reference', guide.references.some((ref) => ref.src), 'keine Referenzbilder.')
  for (const role of dna.type) {
    if (role.case === 'upper' && role.tracking < 0.02) warnings.push(`dna.type ${role.role}: Versalien ohne Laufweite (tracking ≥ 0.02 empfohlen).`)
  }
  const refIds = new Set(guide.references.map((ref) => ref.id))
  for (const [key, ids] of Object.entries(dna.evidence)) {
    const unknown = ids.filter((id) => !refIds.has(id))
    if (unknown.length) warnings.push(`dna.evidence.${key}: unbekannte Referenz ${unknown.join(', ')} (vorhanden: ${[...refIds].join(', ') || '–'}).`)
  }
  if (!dna.type.some((role) => role.from)) warnings.push('dna.type: keine Rolle nennt die Schrift der Referenz (from) – Zuordnung zu Geist nachvollziehbar machen.')

  // Content that is neither in the notepad nor marked as placeholder.
  if (notes !== undefined && content.placeholder !== true) {
    const marked = new Set(Array.isArray(content.placeholder) ? content.placeholder : [])
    const haystack = notes.toLowerCase()
    const fields: [string, string | undefined][] = [
      ['name', content.name], ['initials', content.initials], ['offer', content.offer], ['role', content.role],
      ['audience', content.audience], ['tagline', content.tagline],
      ...content.claims.map((claim, i): [string, string] => [`claims.${i}`, claim]),
      ...Object.entries(content.contact ?? {}).map(([key, value]): [string, string] => [`contact.${key}`, value]),
    ]
    for (const [key, value] of fields) {
      if (!value || /\{\{[^{}]+\}\}/.test(value) || marked.has(key) || marked.has(key.split('.')[0])) continue
      if (!haystack.includes(value.toLowerCase())) {
        warnings.push(`content.${key} „${value.slice(0, 60)}“ steht nicht im Notizblock „${CONTENT_PAD}“ – dort ergänzen oder als Platzhalter markieren ({{…}} oder content.placeholder).`)
      }
    }
  }
  return { problems, warnings }
}
