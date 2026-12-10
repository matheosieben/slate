import { AssetRecordType, type Editor, type TLImageAsset, type TLImageShape, type TLShape } from 'tldraw'
import { uploadBoardAsset } from './assets'
import { normalizeHex } from './shapes/designStyle'

const SVG_URL = /\.svg($|\?)/i
const ASSET_BOARD = /^\/assets\/([a-z0-9][a-z0-9_-]{0,63})\//i
const PAINT_ATTRS = ['fill', 'stroke', 'color'] as const
const SKIP_SUBTREE = new Set(['mask', 'clippath', 'defs', 'metadata', 'title', 'desc'])
const MULTI_TAGS = new Set(['lineargradient', 'radialgradient', 'image', 'pattern'])
const GRAPHIC_TAGS = new Set(['path', 'rect', 'circle', 'ellipse', 'polygon', 'text'])

const NAMED_COLORS: Record<string, string> = {
  black: '#000000',
  white: '#FFFFFF',
  red: '#FF0000',
  green: '#008000',
  blue: '#0000FF',
  navy: '#000080',
  gray: '#808080',
  grey: '#808080',
  silver: '#C0C0C0',
  ivory: '#FFFFF0',
  beige: '#F5F5DC',
  gold: '#FFD700',
  orange: '#FFA500',
}

type ParsedColor = { kind: 'ignore' } | { kind: 'current' } | { kind: 'hex'; hex: string } | { kind: 'unknown' }

function parseCssColor(raw: string | null | undefined): ParsedColor {
  const value = raw?.trim().toLowerCase()
  if (!value || value === 'none' || value === 'transparent' || value === 'inherit' || value === 'unset' || value === 'initial') {
    return { kind: 'ignore' }
  }
  if (value === 'currentcolor') return { kind: 'current' }
  if (value.startsWith('url(')) return { kind: 'unknown' }
  const hex = normalizeHex(value)
  if (hex) return { kind: 'hex', hex }
  if (NAMED_COLORS[value]) return { kind: 'hex', hex: NAMED_COLORS[value] }
  const rgb = /^rgba?\(\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(value)
  if (rgb) {
    const [r, g, b] = [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])]
    if (r <= 255 && g <= 255 && b <= 255) {
      if (rgb[4] !== undefined && Number.parseFloat(rgb[4]) === 0) return { kind: 'ignore' }
      return { kind: 'hex', hex: `#${[r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('').toUpperCase()}` }
    }
  }
  return { kind: 'unknown' }
}

/** Returns the SVG image shape and its asset, or undefined for non-SVG shapes. */
export function svgImageAsset(editor: Editor, shape: TLShape | undefined): {
  shape: TLImageShape; asset: TLImageAsset; src: string
} | undefined {
  if (!shape || shape.type !== 'image' || !shape.props.assetId) return
  const asset = editor.getAsset(shape.props.assetId)
  if (asset?.type !== 'image' || !asset.props.src) return
  if (asset.props.mimeType !== 'image/svg+xml' && !SVG_URL.test(asset.props.src)) return
  return { shape, asset, src: asset.props.src }
}

function walkArtwork(node: Element, inheritedFill: boolean, visit: (el: Element, inheritedFill: boolean) => boolean): boolean {
  const tag = node.localName.toLowerCase()
  if (MULTI_TAGS.has(tag)) return false
  if (SKIP_SUBTREE.has(tag)) return true
  const hasOwnFill = node.hasAttribute('fill') || parseStyleDeclarations(node.getAttribute('style') ?? '').some(([k]) => k === 'fill')
  const nextFill = inheritedFill || hasOwnFill
  if (!visit(node, nextFill)) return false
  for (const child of Array.from(node.children)) {
    if (!walkArtwork(child, nextFill, visit)) return false
  }
  return true
}

function parseStyleDeclarations(style: string): [string, string][] {
  return style.split(';').flatMap((part) => {
    const idx = part.indexOf(':')
    if (idx === -1) return []
    const key = part.slice(0, idx).trim().toLowerCase()
    const val = part.slice(idx + 1).trim().replace(/\s*!important$/i, '')
    return key && val ? [[key, val]] : []
  })
}

const PAINT_SET = new Set<string>(PAINT_ATTRS)

function parseSvgDocument(svgText: string): Document | null {
  const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml')
  const root = doc.documentElement
  if (!root || root.localName.toLowerCase() !== 'svg' || doc.querySelector('parsererror')) return null
  return doc
}

/**
 * Detects whether an SVG uses a single solid colour across all artwork elements.
 * Returns the uppercase #RRGGBB colour, or null for multi-colour / gradient / complex SVGs.
 */
export function detectSingleSvgColor(svgText: string): string | null {
  const doc = parseSvgDocument(svgText)
  if (!doc) return null
  const hexes = new Set<string>()

  // Reject if gradients/images exist even inside <defs>.
  for (const el of Array.from(doc.getElementsByTagName('*'))) {
    if (MULTI_TAGS.has(el.localName.toLowerCase())) return null
  }

  // Inspect <style> blocks for paint declarations.
  let styleDefinesFill = false
  for (const styleEl of Array.from(doc.getElementsByTagName('style'))) {
    const css = (styleEl.textContent ?? '').replace(/\/\*[\s\S]*?\*\//g, '')
    for (const match of css.matchAll(/(?:^|[;{\s])(fill|stroke|color)\s*:\s*([^;{}!]+)/gi)) {
      if (match[1].toLowerCase() === 'fill') styleDefinesFill = true
      const parsed = parseCssColor(match[2])
      if (parsed.kind === 'unknown') return null
      if (parsed.kind === 'hex') hexes.add(parsed.hex)
    }
  }

  const ok = walkArtwork(doc.documentElement, styleDefinesFill, (el, hasFill) => {
    for (const attr of PAINT_ATTRS) {
      const raw = el.getAttribute(attr)
      if (raw === null) continue
      const parsed = parseCssColor(raw)
      if (parsed.kind === 'unknown') return false
      if (parsed.kind === 'hex') hexes.add(parsed.hex)
    }
    const style = el.getAttribute('style')
    if (style) {
      for (const [key, val] of parseStyleDeclarations(style)) {
        if (!PAINT_SET.has(key)) continue
        const parsed = parseCssColor(val)
        if (parsed.kind === 'unknown') return false
        if (parsed.kind === 'hex') hexes.add(parsed.hex)
      }
    }
    if (!hasFill && GRAPHIC_TAGS.has(el.localName.toLowerCase())) hexes.add('#000000')
    return true
  })
  if (!ok || hexes.size > 1) return null
  return hexes.size === 1 ? [...hexes][0] : '#000000'
}

/** Recolours a verified monochrome SVG to `nextHex`; returns null if the SVG is not single-colour. */
export function recolorSvgText(svgText: string, nextHex: string): string | null {
  const hex = normalizeHex(nextHex)
  if (!hex || !detectSingleSvgColor(svgText)) return null
  const doc = parseSvgDocument(svgText)
  if (!doc) return null
  let touched = false

  for (const styleEl of Array.from(doc.getElementsByTagName('style'))) {
    const css = styleEl.textContent ?? ''
    styleEl.textContent = css.replace(/((?:^|[;{\s])(?:fill|stroke|color)\s*:\s*)([^;{}!]+)/gi, (full, prefix: string, val: string) => {
      const parsed = parseCssColor(val)
      if (parsed.kind === 'hex' || parsed.kind === 'current') {
        touched = true
        return `${prefix}${hex}`
      }
      return full
    })
  }

  walkArtwork(doc.documentElement, false, (el) => {
    for (const attr of PAINT_ATTRS) {
      const raw = el.getAttribute(attr)
      if (raw === null) continue
      const parsed = parseCssColor(raw)
      if (parsed.kind === 'hex' || parsed.kind === 'current') {
        el.setAttribute(attr, hex)
        touched = true
      }
    }
    const style = el.getAttribute('style')
    if (style) {
      let changed = false
      const rebuilt = parseStyleDeclarations(style).map(([key, val]) => {
        if (PAINT_SET.has(key)) {
          const parsed = parseCssColor(val)
          if (parsed.kind === 'hex' || parsed.kind === 'current') {
            changed = true
            touched = true
            return `${key}: ${hex}`
          }
        }
        return `${key}: ${val}`
      }).join('; ')
      if (changed) el.setAttribute('style', rebuilt)
    }
    return true
  })

  // Implicit default black SVG (<svg><path d="…"/></svg> with no fill/stroke attributes).
  if (!touched) doc.documentElement.setAttribute('fill', hex)
  return new XMLSerializer().serializeToString(doc.documentElement)
}

const colorCache = new Map<string, string | null>()
const textCache = new Map<string, string>()

async function fetchSvgText(src: string): Promise<string | null> {
  const cached = textCache.get(src)
  if (cached !== undefined) return cached
  try {
    const response = await fetch(src)
    if (!response.ok) return null
    const text = await response.text()
    if (textCache.size > 120) textCache.clear()
    textCache.set(src, text)
    return text
  } catch {
    return null
  }
}

/** Reads and caches the single colour of an SVG asset URL (null if multi-colour or unreadable). */
export async function readSvgColor(src: string): Promise<string | null> {
  if (colorCache.has(src)) return colorCache.get(src) ?? null
  const text = await fetchSvgText(src)
  const color = text ? detectSingleSvgColor(text) : null
  if (colorCache.size > 200) colorCache.clear()
  colorCache.set(src, color)
  return color
}

function boardFromSrc(src: string, fallback?: string) {
  return ASSET_BOARD.exec(src)?.[1] ?? fallback
}

function recoloredFileName(name: string, hex: string) {
  const stem = (name || 'vektor')
    .replace(/\.svg$/i, '')
    .replace(/-[0-9A-F]{6}$/i, '')
    .slice(0, 60)
  return `${stem || 'vektor'}-${hex.slice(1)}.svg`
}

/**
 * Recolours monochrome SVG image shapes to `hex` by uploading a recoloured `.svg` asset
 * and swapping their `assetId` (one undo step; original files remain intact in `assets/`).
 */
export async function recolorSvgShapes(
  editor: Editor,
  hex: string,
  shapes: TLShape[] = editor.getSelectedShapes(),
  board?: string,
  markHistory = true,
): Promise<number> {
  const normalized = normalizeHex(hex)
  if (!normalized || editor.getIsReadonly()) return 0
  const targets = shapes.flatMap((shape) => {
    if (editor.isShapeOrAncestorLocked(shape)) return []
    const entry = svgImageAsset(editor, shape)
    return entry ? [entry] : []
  })
  if (!targets.length) return 0

  const uploaded = new Map<string, { src: string; name: string; size: number }>()
  for (const { asset, src } of targets) {
    if (uploaded.has(src)) continue
    const targetBoard = boardFromSrc(src, board)
    if (!targetBoard) continue
    const text = await fetchSvgText(src)
    if (!text) continue
    const nextSvg = recolorSvgText(text, normalized)
    if (!nextSvg) continue
    const name = recoloredFileName(asset.props.name, normalized)
    const file = new File([nextSvg], name, { type: 'image/svg+xml' })
    const { src: nextSrc } = await uploadBoardAsset(targetBoard, file)
    colorCache.set(nextSrc, normalized)
    textCache.set(nextSrc, nextSvg)
    uploaded.set(src, { src: nextSrc, name, size: file.size })
  }

  let changed = 0
  if (!uploaded.size) return 0
  if (markHistory) editor.markHistoryStoppingPoint('SVG-Farbe ändern')
  editor.run(() => {
    for (const { shape, asset, src } of targets) {
      const next = uploaded.get(src)
      const live = editor.getShape(shape.id)
      if (!next || live?.type !== 'image' || editor.isShapeOrAncestorLocked(live)) continue
      const assetId = AssetRecordType.createId()
      editor.createAssets([AssetRecordType.create({
        id: assetId,
        type: 'image',
        props: { ...asset.props, src: next.src, name: next.name, mimeType: 'image/svg+xml', fileSize: next.size },
      })])
      editor.updateShape({ id: live.id, type: 'image', props: { assetId } })
      changed++
    }
  })
  return changed
}
