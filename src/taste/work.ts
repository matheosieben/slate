import { Box, type Editor, type TLShape, type TLShapeId } from 'tldraw'
import { isBrandKitName, type BrandAsset, type BrandPreset, type BrandTaste, type BrandTypeRole } from '../../shared/brand'
import { isAssetUrl } from '../../shared/pipeline'
import { isCompactTaste, TYPE_FAMILIES, type GuidePageDef, type TasteGuide } from '../../shared/tasteGuide'
import { createArea, getAreas, isArea } from '../areas/model'
import { boardKitName, updateBrandKit } from '../brand/store'
import { imageSize, placeImage } from '../images'
import { connectNodes } from '../pipeline/connections'
import { createNode, isNode, NODE_DEFS } from '../pipeline/model'
import { designRequest } from './read'
import { tasteFrame } from './place'

/**
 * Taste 2, step 3 and 7: the Werkstatt (an area with generate cards for the marks and the key
 * visuals, wired to the references) and `taste kit` (palette with roles, type roles, marks as logos,
 * the imagery as a generate preset).
 */

type Guide = { guide: TasteGuide; title: string; pages: Pick<GuidePageDef, 'id' | 'title'>[] }
type Role = 'wordmark' | 'monogram' | 'symbol' | `visual-${number}`
const workMeta = (shape: TLShape | undefined) => {
  const meta = shape?.meta.tasteWork
  return meta && typeof meta === 'object' && !Array.isArray(meta) ? meta as { slug?: string; role?: string; ref?: string } : undefined
}

const SVG_RULES = 'Einfarbig in currentColor (fill/stroke), kein Hintergrund, viewBox eng um die Zeichnung, Buchstaben als Pfade (kein <text>), keine eingebetteten Bilder. ' +
  'Von der Referenz nur die Bauweise übernehmen – nie ihre Namen, Buchstaben, Tiere oder Zeichen. Drei Varianten mit klar verschiedener Interpretation.'
const VISUAL_ANGLES = [
  'Nah und bewegt: das Motiv in Aktion, Kopf und Auge scharf, der Rest verwischt.',
  'Ruhig und weit: Silhouette vor Himmel oder Nebel, viel ruhige Fläche.',
  'Detail: Struktur und Material des Motivs (z. B. Gefieder), eng angeschnitten.',
  'Kontext: das Motiv klein in seiner Umgebung, Horizont tief.',
]

function markPrompt(role: 'wordmark' | 'monogram' | 'symbol', g: TasteGuide) {
  const name = g.content.name.replace(/\{\{|\}\}/g, '') || 'Markenname'
  const initials = g.content.initials.replace(/\{\{|\}\}/g, '') || name.split(/\s+/).map((word) => word[0]).join('')
  const display = g.dna.type.find((role) => role.role === 'display') ?? g.dna.type[0]
  const type = display ? `${TYPE_FAMILIES[display.family]} ${display.weight}${display.case === 'upper' ? ', Versalien' : ''}${display.tracking ? `, Laufweite ${Math.round(display.tracking * 100)} %` : ''}${display.from ? ` (statt ${display.from})` : ''}` : 'Geist Serif'
  const construction = g.dna.mark.construction ? `Bauweise der Referenz: ${g.dna.mark.construction}` : ''
  const rules = g.dna.mark.rules.length ? `Regeln: ${g.dna.mark.rules.join('; ')}.` : ''
  const what = {
    wordmark: `Wortmarke „${name}“ als SVG. Schrift als Vorbild: ${type} – Formen an Geist angelehnt, als Pfade gezeichnet.`,
    monogram: `Monogramm „${initials}“ als SVG, passend zur Wortmarke (${type}).`,
    symbol: `Bildzeichen als SVG. Motiv: ${g.motif || 'ein Wappentier, das zur Haltung passt'}. Erkennbar auch bei 24 px.`,
  }[role]
  const attitude = g.dna.attitude.traits.length ? `Haltung: ${g.dna.attitude.traits.join(', ')}.` : ''
  return [what, construction, rules, attitude, SVG_RULES].filter(Boolean).join('\n')
}

function visualPrompt(index: number, g: TasteGuide) {
  const im = g.dna.imagery
  const details = [im.light && `Licht: ${im.light}`, im.grade && `Farbe: ${im.grade}`, im.motion && `Bewegung: ${im.motion}`,
    im.crop && `Ausschnitt: ${im.crop}`, im.grain && `Korn: ${im.grain}`].filter(Boolean).join('. ')
  const space = g.mood.layout === 'corner' ? 'unten links' : 'in der Bildmitte'
  return [
    `Key Visual ${index + 1} für ${g.content.name.replace(/\{\{|\}\}/g, '') || 'die Marke'} (${g.content.offer.replace(/\{\{|\}\}/g, '') || 'Beratung'}). Motiv: ${g.motif || 'Wappentier der Marke'}.`,
    VISUAL_ANGLES[index % VISUAL_ANGLES.length],
    im.rules.length ? `Bildsprache: ${im.rules.join(' ')}` : '',
    details ? details + '.' : '',
    g.dna.composition[0] ? `Komposition: ${g.dna.composition[0]} – lass ${space} eine ruhige Fläche für das Lockup.` : `Lass ${space} eine ruhige Fläche für das Lockup.`,
    'Kein Text, keine Buchstaben, keine Logos, keine Wasserzeichen im Bild.',
    'Die Referenzbilder geben nur Stil, Licht und Bildaufbau vor – nicht ihre Motive, Namen oder Zeichen.',
  ].filter(Boolean).join('\n')
}

const PAD = 80
const CARD = NODE_DEFS.generate
const COLUMN = CARD.w + 120

/** `taste work <slug> [--visuals 2-4]`: the Werkstatt area next to the guidelines; existing cards stay. */
export async function workshop(editor: Editor, board: string, slug: string, args: Record<string, unknown>) {
  const { guide: g, title } = await designRequest<Guide>(board, { action: 'read', slug })
  const count = Math.min(4, Math.max(1, Math.round(Number(args.visuals ?? 2)) || 2))
  const roles: Role[] = ['wordmark', 'monogram', 'symbol', ...Array.from({ length: count }, (_, i) => `visual-${i + 1}` as const)]
  const name = `Werkstatt · ${title}`
  let area = editor.getCurrentPageShapes().find((shape) => isArea(shape) && workMeta(shape)?.slug === slug)
  const sources = [
    ...g.references.filter((ref) => isAssetUrl(ref.src)).slice(0, 3).map((ref) => ({ src: ref.src, key: 'ref:' + ref.src })),
    ...g.imagery.pins.filter((pin) => isAssetUrl(pin.src)).slice(0, 2).map((pin) => ({ src: pin.src, key: 'pin:' + pin.src })),
  ]
  const sizes = await Promise.all(sources.map((source) => imageSize(source.src).catch(() => ({ w: 512, h: 512 }))))
  const refW = 260
  const refH = sizes.reduce((sum, size) => sum + Math.round(size.h * refW / size.w) + 40, 0)
  const cardsX = PAD + refW + 160
  const rowY = [PAD + 80, PAD + 80 + 960]
  const w = cardsX + Math.max(3, count) * COLUMN + PAD
  const h = Math.max(rowY[1] + 900, PAD + 80 + refH + PAD)
  editor.markHistoryStoppingPoint('Werkstatt anlegen')
  if (!area) {
    const guides = tasteFrame(editor, slug)
    const box = guides ? editor.getShapePageBounds(guides) : undefined
    const right = getAreas(editor).reduce((max, entry) => Math.max(max, entry.bounds.maxX), -Infinity)
    const bounds = box ? new Box(box.maxX + 320, box.minY, w, h) : new Box(Number.isFinite(right) ? right + 320 : 0, 0, w, h)
    const id = createArea(editor, { name, bounds })
    editor.updateShape({ id, type: 'frame', meta: { ...editor.getShape(id)!.meta, tasteWork: { slug } } })
    area = editor.getShape(id)
  }
  const areaId = area!.id
  const current = area!.props as { w: number; h: number }
  if (current.w < w || current.h < h) editor.updateShape({ id: areaId, type: 'frame', props: { w: Math.max(current.w, w), h: Math.max(current.h, h) } })
  const children = editor.getSortedChildIdsForParent(areaId).map((id) => editor.getShape(id)!).filter(Boolean)
  const cards: { role: Role; id: TLShapeId; mode: string; created: boolean; prompt: string }[] = []
  editor.run(() => {
    // References: once, in a column on the left; every card gets a wire from each.
    let y = rowY[0]
    const refs = sources.map((source, i) => {
      const found = children.find((shape) => workMeta(shape)?.ref === source.key)
      const height = Math.round(sizes[i].h * refW / sizes[i].w)
      const id = found?.id ?? placeImage(editor, { src: source.src, ...sizes[i] }, { x: PAD, y, parentId: areaId }, refW)
      if (!found) editor.updateShape({ id, type: 'image', meta: { tasteWork: { slug, ref: source.key } } })
      y += height + 40
      return id
    })
    roles.forEach((role, i) => {
      const found = children.find((shape) => isNode(shape) && workMeta(shape)?.role === role)
      const visual = role.startsWith('visual-')
      const column = visual ? i - 3 : i
      const prompt = visual ? visualPrompt(Number(role.split('-')[1]) - 1, g) : markPrompt(role as 'wordmark', g)
      const id = found?.id ?? createNode(editor, 'generate', { x: cardsX + column * COLUMN, y: rowY[visual ? 1 : 0], parentId: areaId }, visual
        ? { prompt, mode: 'image', aspect: 'landscape', count: 1, memory: true }
        : { prompt, mode: 'svg', count: 3, transparent: true, memory: true })
      if (!found) {
        editor.updateShape({ id, type: 'pipeline-node', meta: { tasteWork: { slug, role } } })
        const card = editor.getShape(id)
        if (isNode(card)) for (const ref of refs) connectNodes(editor, editor.getShape(ref)!, card)
      }
      const card = editor.getShape(id)
      cards.push({ role, id, mode: isNode(card) ? card.props.mode : visual ? 'image' : 'svg', created: !found, prompt: isNode(card) ? card.props.prompt : prompt })
    })
  })
  return { area: areaId, name: (editor.getShape(areaId)!.props as { name: string }).name, cards,
    next: 'Prompts mit node_set anpassen, erst nach OK des Nutzers run. Ergebnisse (node → images[].src) in taste.json eintragen: marks.* und imagery.generated[] {src, card, prompt}.' }
}

/** FNV-1a, base 36 (same as the server's shortHash). */
function hash(text: string) {
  let value = 0x811c9dc5
  for (const char of text) value = Math.imul(value ^ char.codePointAt(0)!, 0x01000193) >>> 0
  return value.toString(36)
}

const ROLE_NAMES: Record<string, string> = { display: 'Display', h1: 'Überschrift 1', h2: 'Überschrift 2', h3: 'Überschrift 3', body: 'Fließtext', caption: 'Bildunterschrift', label: 'Label' }

/** `taste kit`: palette with roles, type roles, marks as logos, imagery as preset and the taste entry. */
export async function guideKit(editor: Editor, board: string, slug: string, args: Record<string, unknown>) {
  const kit = typeof args.kit === 'string' ? args.kit : boardKitName(editor)
  if (!isBrandKitName(kit)) throw new Error('Ungültiger Marken-Kit-Name.')
  const { guide: g, title } = await designRequest<Guide>(board, { action: 'read', slug })
  const { marks } = await designRequest<{ marks: { kind: string; name: string; src: string; w: number; h: number }[] }>(board, { action: 'marks', slug })
  // Ids owned by this guide: board + slug, so the same slug on another board gets its own entries.
  const short = hash(`${board}/${slug}`)
  const plain = (text: string) => text.replace(/\{\{|\}\}/g, '')
  const colors = g.dna.colors.map((color) => ({ hex: color.hex, name: color.name, role: color.role }))
  const type: BrandTypeRole[] = g.dna.type.map((role) => ({
    id: role.role.toLowerCase().replace(/[^a-z0-9-]+/g, '-').slice(0, 40) || 'rolle', name: role.name || ROLE_NAMES[role.role] || role.role,
    family: role.family, weight: role.weight, size: role.size, lineHeight: role.line, tracking: role.tracking,
  }))
  const logos: BrandAsset[] = marks.map((mark) => ({ id: `lg-${mark.kind}-${short}`, name: mark.name, src: mark.src, w: mark.w, h: mark.h, role: 'logo' }))
  const im = g.dna.imagery
  const compact = isCompactTaste(g.purpose)
  const ownImages = [...g.imagery.generated, ...g.imagery.pins].map((image) => image.src).filter(isAssetUrl)
  const refs = (ownImages.length ? ownImages : g.references.map((ref) => ref.src).filter(isAssetUrl)).slice(0, 6)
  const presetName = `${compact ? 'Stil' : 'Bildwelt'} · ${title}`
  const presetPrompt = (g.dna.prompt?.trim() || [im.rules.join(' '), im.light && `Licht: ${im.light}.`, im.grade && `Farbe: ${im.grade}.`, im.motion && `Bewegung: ${im.motion}.`,
    im.crop && `Ausschnitt: ${im.crop}.`, im.grain && `Korn: ${im.grain}.`, 'Kein Text, keine Logos im Bild.'].filter(Boolean).join(' ')).slice(0, 4000)
  let replaced: string[] = []
  const updated = await updateBrandKit(kit, (current) => {
    replaced = current.type.filter((role) => type.some((own) => own.id === role.id)).map((role) => role.name)
    const previous = current.tastes.find((entry) => entry.board === board && entry.slug === slug)
    const id = previous?.id ?? 't-' + crypto.randomUUID().replaceAll('-', '').slice(0, 20)
    const paletteId = 'p-' + id
    const palette = { id: paletteId, name: title, colors, source: refs[0] ?? `/assets/${board}/taste/${slug}/index.html` }
    const preset: BrandPreset = {
      id: `bw-${short}`, name: presetName, palette: colors.length ? paletteId : '', refs, aspect: 'landscape', mode: 'image',
      prompt: presetPrompt,
    }
    const entry: BrandTaste = {
      id, board, slug, name: title, source: g.references.map((ref) => ref.note || ref.url || ref.src).filter(Boolean).join(' · ').slice(0, 2000),
      feels: [g.dna.attitude.traits.join(', '), plain(g.dna.attitude.text)].filter(Boolean).join(' – ').slice(0, 2000),
      rules: [...g.dna.rules, ...g.dna.composition].slice(0, 32),
      swaps: g.dna.type.filter((role) => role.from).map((role) => `${role.from} → ${TYPE_FAMILIES[role.family]}`).join(', '),
      avoid: g.dna.avoid, values: Object.fromEntries(g.dna.colors.map((color) => [`--taste-${color.role}${g.dna.colors.filter((c) => c.role === color.role).length > 1 ? '-' + color.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') : ''}`, color.hex])),
    }
    const replace = <T extends { id: string }>(list: T[], items: T[], max: number, what: string) => {
      const ids = new Set(items.map((item) => item.id))
      const next = [...list.map((item) => items.find((other) => other.id === item.id) ?? item), ...items.filter((item) => !list.some((old) => old.id === item.id))]
      if (next.length > max) throw new Error(`Das Marken-Kit ist voll (${what}, höchstens ${max}).`)
      return ids.size ? next : list
    }
    return {
      ...current,
      tastes: replace(current.tastes, [entry], 50, 'Tastes'),
      palettes: colors.length ? replace(current.palettes, [palette], 50, 'Paletten') : current.palettes,
      presets: replace(current.presets, [preset], 50, 'Presets'),
      type: replace(current.type, type, 24, 'Typo-Rollen'),
      assets: replace(current.assets, logos, 100, 'Logos und Referenzen'),
    }
  })
  return {
    kit, taste: updated.tastes.find((entry) => entry.board === board && entry.slug === slug),
    palette: colors, type: type.map((role) => role.id), ...(replaced.length ? { typeReplaced: replaced } : {}),
    logos: logos.map((logo) => logo.name), preset: presetName,
  }
}
