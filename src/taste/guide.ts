import { createShapeId, type Editor, type TLShape, type TLShapeId } from 'tldraw'
import { isAssetUrl } from '../../shared/pipeline'
import { tasteUrl } from '../../shared/taste'
import { CONTENT_PAD, CONTENT_TEMPLATE, GUIDE_FRAME_PREFIX, GUIDE_GRID, PAGE_H, PAGE_W, pageSlot } from '../../shared/tasteGuide'
import { addNote, createPad, getNotes, getPads, notesText, type Notepad } from '../notes/model'
import { reloadHtmlSource } from '../shapes/HtmlShapeUtil'
import { tasteMeta } from './place'

/**
 * Taste 2 on the canvas: the „Marke · Inhalt“ notepad, references for `taste new` and the fixed
 * Guidelines card (a frame with one HTML layer per page, 1600 × 900, 4 per row).
 */

/** The notepad with our brand's content; `create` adds it with the template lines (one note each). */
export function contentPad(editor: Editor, create = false): Notepad | undefined {
  const wanted = CONTENT_PAD.toLowerCase()
  const pad = getPads(editor).find((entry) => entry.name.trim().toLowerCase() === wanted)
  if (pad || !create) return pad
  const created = createPad(editor, CONTENT_PAD)
  for (const text of CONTENT_TEMPLATE) addNote(editor, { text, by: 'Slate', pad: created.id })
  return created
}

export const contentText = (editor: Editor, pad: Notepad | undefined) => pad ? notesText(getNotes(editor, pad.id)) : undefined

type Ref = { src?: string; url?: string; note?: string }

/** References for taste.json: image layers (id), board asset URLs or web pages. */
export function guideRefs(editor: Editor, refs: unknown[]): Ref[] {
  return refs.map((ref): Ref => {
    if (ref && typeof ref === 'object') {
      const { src, url, note } = ref as Record<string, unknown>
      return { ...(isAssetUrl(src) ? { src } : {}), ...(typeof url === 'string' ? { url } : {}), ...(typeof note === 'string' ? { note } : {}) }
    }
    const value = String(ref).trim()
    if (/^https?:\/\//i.test(value)) return { url: value }
    const url: unknown = value
    if (isAssetUrl(url)) return { src: url }
    const shape = editor.getShape((value.startsWith('shape:') ? value : 'shape:' + value) as TLShapeId)
    const asset = shape?.type === 'image' && shape.props.assetId ? editor.getAsset(shape.props.assetId) : undefined
    if (asset?.type !== 'image' || !isAssetUrl(asset.props.src)) throw new Error(`Referenz „${value}“ ist kein Bild dieses Boards (Bild-ID, /assets-URL oder https-Link).`)
    const name = asset.props.name.replace(/\.[a-z0-9]+$/i, '').replace(/^[0-9a-f-]{36}-/i, '').slice(0, 80)
    return { src: asset.props.src, ...(name && !/^(pinterest|gen|zwischenablage)-/i.test(name) ? { note: name } : {}) }
  })
}

const isGuidePage = (shape: TLShape, slug: string) => shape.type === 'html' && tasteMeta(shape)?.slug === slug

/**
 * Places or updates a Taste on the canvas:
 * - Compact `dna` mode (single page `00`): one clean 1600 × 900 HTML layer „Taste · <title>“ (no giant frame).
 * - Full Guidelines (`marke` / `website`): frame „Guidelines · <title>“ with one 1600 × 900 HTML layer per page.
 * Pages the user moved keep their place.
 */
export function placeGuide(editor: Editor, board: string, slug: string, title: string, pages: { id: string; title: string }[], x?: number, y?: number) {
  const shapes = editor.getCurrentPageShapes().filter((shape) => tasteMeta(shape)?.slug === slug)
  const compact = pages.length === 1 && pages[0].id === '00'
  if (compact) {
    const existing = shapes.find((shape) => isGuidePage(shape, slug) && tasteMeta(shape)?.page === '00')
    const others = shapes.filter((shape) => shape.id !== existing?.id)
    const bounds = editor.getCurrentPageBounds()
    const cardTitle = `Taste · ${title}`
    const props = { src: reloadHtmlSource(`${tasteUrl(board, slug)}?page=00`), title: cardTitle, w: PAGE_W, h: PAGE_H }
    const id = existing?.id ?? createShapeId()
    editor.markHistoryStoppingPoint('Taste platzieren')
    editor.run(() => {
      if (others.length) editor.deleteShapes(others.map((shape) => shape.id))
      if (existing) editor.updateShape({ id, type: 'html', props, meta: { ...existing.meta, taste: { slug, page: '00', v: 2 } } })
      else editor.createShape({ id, type: 'html', x: x ?? (bounds ? bounds.maxX + 120 : 0), y: y ?? bounds?.minY ?? 0, props, meta: { taste: { slug, page: '00', v: 2 } } })
    })
    return { id, name: cardTitle, pages: ['00'], compact: true }
  }
  const frame = shapes.find((shape) => shape.type === 'frame')
  const frameId = frame?.id ?? createShapeId()
  const name = GUIDE_FRAME_PREFIX + title
  const ids = new Set(pages.map((page) => page.id))
  const rows = Math.ceil(pages.length / GUIDE_GRID.columns)
  const size = {
    w: GUIDE_GRID.pad * 2 + GUIDE_GRID.columns * PAGE_W + (GUIDE_GRID.columns - 1) * GUIDE_GRID.gap,
    h: GUIDE_GRID.pad * 2 + rows * PAGE_H + (rows - 1) * GUIDE_GRID.gap,
  }
  const bounds = editor.getCurrentPageBounds()
  editor.markHistoryStoppingPoint('Guidelines platzieren')
  editor.run(() => {
    if (!frame) {
      editor.createShape({ id: frameId, type: 'frame', x: x ?? (bounds ? bounds.maxX + 200 : 0), y: y ?? bounds?.minY ?? 0,
        props: { name, ...size }, meta: { taste: { slug, page: null, v: 2 } } })
    }
    editor.deleteShapes(shapes.filter((shape) => shape.id !== frameId && (shape.type !== 'html' || !ids.has(String(tasteMeta(shape)?.page ?? '')))).map((shape) => shape.id))
    const inFrame = (shape: TLShape) => shape.parentId === frameId
    const moved = (shape: TLShape) => shape.meta.tasteX !== shape.x || shape.meta.tasteY !== shape.y
    // Pages the user moved keep their place; a page placed on the grid skips slots they cover.
    const taken = shapes.filter((shape) => isGuidePage(shape, slug) && inFrame(shape) && moved(shape) && ids.has(String(tasteMeta(shape)?.page)))
      .map((shape) => ({ x: shape.x, y: shape.y }))
    const covered = (slot: { x: number; y: number }) => taken.some((box) => Math.abs(box.x - slot.x) < PAGE_W && Math.abs(box.y - slot.y) < PAGE_H)
    let next = 0
    pages.forEach((page) => {
      const current = shapes.find((shape) => isGuidePage(shape, slug) && tasteMeta(shape)?.page === page.id)
      const props = { src: reloadHtmlSource(`${tasteUrl(board, slug)}?page=${encodeURIComponent(page.id)}`), title: `${page.id} ${page.title} · ${title}`, w: PAGE_W, h: PAGE_H }
      while (covered(pageSlot(next))) next++
      const slot = pageSlot(next++)
      const meta = { taste: { slug, page: page.id, v: 2 }, tasteX: slot.x, tasteY: slot.y }
      if (current && (moved(current) || !inFrame(current))) editor.updateShape({ id: current.id, type: 'html', props })
      else if (current) editor.updateShape({ id: current.id, type: 'html', x: slot.x, y: slot.y, props, meta: { ...current.meta, ...meta } })
      else editor.createShape({ id: createShapeId(), type: 'html', parentId: frameId, x: slot.x, y: slot.y, props, meta })
    })
    // The frame keeps the grid size, and grows when the user moved pages outside of it.
    let { w, h } = size
    for (const id of editor.getSortedChildIdsForParent(frameId)) {
      const child = editor.getShape(id)!
      const box = editor.getShapeGeometry(id).bounds
      w = Math.max(w, child.x + box.w + GUIDE_GRID.pad)
      h = Math.max(h, child.y + box.h + GUIDE_GRID.pad)
    }
    editor.updateShape({ id: frameId, type: 'frame', props: { name, w, h }, meta: { taste: { slug, page: null, v: 2 } } })
  })
  return { id: frameId, name, pages: pages.map((page) => page.id) }
}
