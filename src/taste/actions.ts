import type { Editor, TLShapeId } from 'tldraw'
import { isBrandKitName, type BrandTaste } from '../../shared/brand'
import { isTasteSlug, tasteUrl } from '../../shared/taste'
import { boardKitName, updateBrandKit } from '../brand/store'
import { designRequest, readTaste } from './read'
import { placeTaste, tasteFrame } from './place'
import { openTasteAgent } from './open'
import { contentPad, contentText, guideRefs, placeGuide } from './guide'
import { guideKit, workshop } from './work'

type ListEntry = { slug: string; version: 1 | 2; title?: string; purpose?: string[]; pages?: number; invalid?: string; problems?: number }

function tasteColors(values: Record<string, string>) {
  const ctx = new OffscreenCanvas(1, 1).getContext('2d')!
  return Object.entries(values).flatMap(([name, value]) => {
    if (!CSS.supports('color', value) || /^(currentcolor|inherit|initial|unset|revert)|var\(/i.test(value)) return []
    ctx.clearRect(0, 0, 1, 1)
    ctx.fillStyle = value
    ctx.fillRect(0, 0, 1, 1)
    const rgba = ctx.getImageData(0, 0, 1, 1).data
    return rgba[3] ? [{ name: name.slice(8), hex: '#' + [...rgba.slice(0, 3)].map(n => n.toString(16).padStart(2, '0')).join('') }] : []
  })
}

export async function tasteCommand(editor: Editor, args: Record<string, unknown>, board: string) {
  const { action = 'list', slug } = args
  if (action === 'list') {
    const entries = await designRequest<ListEntry[]>(board, { action })
    return Promise.all(entries.map(async ({ slug, version, title, purpose, pages, invalid, problems }) => {
      const placed = Boolean(tasteFrame(editor, slug))
      if (version === 2) return { slug, version, title, purpose, pages, placed, ...(invalid ? { invalid } : {}), ...(problems ? { problems } : {}) }
      const t = await readTaste(board, slug)
      return { slug, version, title: t.title, feels: t.feels, pieces: t.pieces.length, placed }
    }))
  }
  if (action === 'open') {
    // The UI's „Taste“ button: an agent card wired to these images, brief in its composer (not sent).
    const ids = Array.isArray(args.ids) ? args.ids.map((id) => String(id)) : []
    const shapes = ids.map((id) => editor.getShape((id.startsWith('shape:') ? id : 'shape:' + id) as TLShapeId))
    if (!ids.length || shapes.some((shape) => !shape)) throw new Error('Bild-IDs angeben (siehe list).')
    return openTasteAgent(editor, shapes.map((shape) => shape!.id))
  }
  if (!isTasteSlug(slug)) throw new Error('Taste-Slug aus Kleinbuchstaben, Ziffern und Bindestrichen angeben.')
  if (action === 'new') {
    if (args.format === 'canvas' || (args.format === undefined && args.source !== undefined && args.refs === undefined)) {
      return designRequest(board, { ...args, format: 'canvas' })
    }
    // Only full Brand Guidelines (marke / website) need the „Marke · Inhalt“ notepad; compact `dna` cards skip it.
    const rawPurpose = Array.isArray(args.purpose) ? args.purpose.map(String) : typeof args.purpose === 'string' ? args.purpose.split(/[\s,]+/) : []
    const needsPad = rawPurpose.some((entry) => entry === 'marke' || entry === 'website')
    const had = Boolean(contentPad(editor))
    const pad = needsPad ? contentPad(editor, true) : contentPad(editor)
    const refs = guideRefs(editor, Array.isArray(args.refs) ? args.refs : [])
    const created = await designRequest<Record<string, unknown>>(board, { ...args, refs: undefined, references: refs, notes: contentText(editor, pad) })
    return { ...created, ...(needsPad && pad ? { contentPad: { id: pad.id, name: pad.name, created: !had } } : {}) }
  }
  const info = await designRequest<{ version: 1 | 2 }>(board, { action: 'info', slug })
  if (info.version === 2) {
    if (action === 'read') return designRequest(board, { action, slug })
    if (action === 'check') {
      const pad = contentPad(editor)
      return designRequest(board, { action, slug, notes: contentText(editor, pad), render: args.render !== false })
    }
    if (action === 'place') {
      const built = await designRequest<{ title: string; pages: { id: string; title: string }[]; problems: string[]; warnings: string[] }>(board, { action: 'build', slug })
      const placed = placeGuide(editor, board, slug, built.title, built.pages,
        Number.isFinite(Number(args.x)) && args.x !== undefined ? Number(args.x) : undefined,
        Number.isFinite(Number(args.y)) && args.y !== undefined ? Number(args.y) : undefined)
      return { ...placed, ...(built.problems.length ? { problems: built.problems } : {}), ...(built.warnings.length ? { warnings: built.warnings } : {}) }
    }
    if (action === 'work') return workshop(editor, board, slug, args)
    if (action === 'kit') return guideKit(editor, board, slug, args)
    throw new Error('Unbekannte Taste-Aktion.')
  }
  if (action === 'work') throw new Error('Die Werkstatt gibt es nur für Tastes der Version 2 (taste.json).')
  const t = await readTaste(board, slug)
  if (action === 'read') return t
  if (action === 'check') return designRequest(board, { action, slug })
  if (action === 'place') {
    const ids = t.pieces.map(p => p.id)
    if (ids.includes('') || ids.length !== new Set(ids).size) throw new Error('Jedes Piece braucht eine eindeutige ID.')
    const missing = t.pieces.filter(p => p.h === null).map(({ id, w }) => ({ id, w }))
    const heights = missing.length ? await designRequest<Record<string, number>>(board, { action: 'heights', slug, pieces: missing }) : {}
    return placeTaste(editor, board, t, heights, Number.isFinite(Number(args.x)) ? Number(args.x) : undefined,
      Number.isFinite(Number(args.y)) ? Number(args.y) : undefined)
  }
  if (action === 'kit') {
    const kit = typeof args.kit === 'string' ? args.kit : boardKitName(editor)
    if (!isBrandKitName(kit)) throw new Error('Ungültiger Marken-Kit-Name.')
    const colors = tasteColors(t.values)
    const updated = await updateBrandKit(kit, current => {
      const previous = current.tastes.find(entry => entry.board === board && entry.slug === slug)
      const id = previous?.id ?? 't-' + crypto.randomUUID().replaceAll('-', '')
      const entry: BrandTaste = { id, board, slug, name: t.title, source: t.source, feels: t.feels, rules: t.rules,
        swaps: t.swaps, avoid: t.avoid, values: t.values }
      const palette = { id: 'p-' + id, name: t.title, source: t.source || tasteUrl(board, slug), colors }
      const oldPalette = current.palettes.some(p => p.id === palette.id)
      if ((!previous && current.tastes.length >= 50) || (!oldPalette && colors.length && current.palettes.length >= 50)) {
        throw new Error('Das Marken-Kit ist voll.')
      }
      return { ...current, tastes: previous ? current.tastes.map(e => e.id === id ? entry : e) : [...current.tastes, entry],
        palettes: oldPalette ? current.palettes.map(p => p.id === palette.id ? palette : p)
          : colors.length ? [...current.palettes, palette] : current.palettes }
    })
    return { kit, taste: updated.tastes.find(entry => entry.board === board && entry.slug === slug), colors }
  }
  throw new Error('Unbekannte Taste-Aktion.')
}
