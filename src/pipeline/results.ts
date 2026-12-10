import { Box, type Editor, type TLShapeId } from 'tldraw'
import type { PipelineImage } from '../../shared/pipeline'
import { uploadBoardAsset } from '../assets'
import { imageSize, placeImage } from '../images'
import { connectNodes, incomingEdges } from './connections'
import { startPipeline } from './ExecutionGraph'
import { createNode, GENERATE_LAYOUT, isNode, type PipelineNode } from './model'

const isSvg = (src: string) => /\.svg$/i.test(src)

const ROW_HEIGHT = 240
const GAP = 16

/** Places generated images on the canvas right of their node, each run in a new row. Returns the ids. */
export function placeResults(editor: Editor, node: PipelineNode, images: PipelineImage[], prompt = '') {
  const bounds = editor.getShapePageBounds(node)
  if (!bounds || !images.length) return []
  const previous = editor.getCurrentPageShapes().filter((shape) => shape.meta.generatedBy === node.id)
  const lowest = Math.max(bounds.minY - GAP, ...previous.map((shape) => editor.getShapePageBounds(shape)?.maxY ?? -Infinity))
  let x = bounds.maxX + 72
  const y = previous.length ? lowest + GAP : bounds.minY
  const ids: TLShapeId[] = []
  editor.run(() => {
    for (const image of images) {
      const w = Math.round(ROW_HEIGHT * image.w / image.h)
      const id = placeImage(editor, image, { x, y }, w, { mimeType: isSvg(image.src) ? 'image/svg+xml' : 'image/png' })
      editor.updateShape({ id, type: 'image', meta: { generatedBy: node.id, prompt: prompt.slice(0, 2000) } })
      ids.push(id)
      x += w + GAP
    }
  })
  return ids
}

/** Gap between a card and the next card of its chain. */
const CHAIN_GAP = 120
/** Height reserved for a chained card: base card plus one square result. */
const CHAIN_RESERVE = GENERATE_LAYOUT.base + GENERATE_LAYOUT.resultsHeader + GENERATE_LAYOUT.inner + GENERATE_LAYOUT.refine + GENERATE_LAYOUT.pad

/** How a chained card starts: develop further (own prompt), variants of the image, or a quick change. */
export type ChainMode = 'develop' | 'variants' | 'refine'

const REFINE_PREFIX = /^(?:(?:Überarbeite|Ausgehend von)\s+Referenzbild\s+1\s*:\s*)+/i
const VARIANTS_PREFIX = /^Neue Variationen von Referenzbild 1[^\n]*\n*/i

/** The prompt a chained card starts with. Reference 1 is always the picked result. */
export function chainPrompt(mode: ChainMode, source: PipelineNode, text = '') {
  const change = text.trim().replace(REFINE_PREFIX, '').trim()
  if (mode === 'refine') return `Ausgehend von Referenzbild 1: ${change}`
  if (mode === 'variants') {
    const raw = source.props.prompt.trim().replace(VARIANTS_PREFIX, '').trim()
    // Don't carry over an already-applied refine instruction into a variants run: Reference 1 IS the refined image.
    const carried = REFINE_PREFIX.test(raw) ? '' : raw
    return ['Neue, eigenständige Variationen von Referenzbild 1 – gleiche Grundidee und Welt, spürbar andere Ausführung (Ausschnitt, Licht oder Komposition).', carried, change]
      .filter(Boolean).join('\n\n')
  }
  return change
}

/**
 * Next step of a chain: a new generate card right of `node` (moved down past anything there),
 * fed with the one picked result and carrying the card's settings. Returns the new card id.
 */
export function chainFrom(editor: Editor, node: PipelineNode, image: PipelineImage, prompt = '') {
  const bounds = editor.getShapePageBounds(node)
  if (!bounds) return
  const { aspect, count, mode, division, preset, palette, compare, transparent, agents, briefingMode, memory, selfCheck } = node.props
  const slot = freeSlot(editor, bounds.maxX + CHAIN_GAP, bounds.minY, GENERATE_LAYOUT.w, Math.max(bounds.h, CHAIN_RESERVE), [node.id])
  let id: TLShapeId | undefined
  editor.run(() => {
    id = createNode(editor, 'generate', slot, { prompt, aspect, count, mode, division, preset, palette, compare, transparent, agents, briefingMode, memory, selfCheck })
    const created = editor.getShape(id)
    if (isNode(created)) connectNodes(editor, node, created, 'images', 'refs', image)
  })
  return id
}

/**
 * Re-runs a generation from an edited art-director brief: creates a sibling card in `direct` mode
 * wired to the original card's reference images and starts it immediately.
 */
export function rerunWithBrief(editor: Editor, board: string, node: PipelineNode, brief: string) {
  const bounds = editor.getShapePageBounds(node)
  if (!bounds || !brief.trim()) return
  const { aspect, count, mode, division, preset, palette, compare, transparent, agents, memory, selfCheck } = node.props
  const slot = freeSlot(editor, bounds.maxX + CHAIN_GAP, bounds.minY, GENERATE_LAYOUT.w, Math.max(bounds.h, CHAIN_RESERVE), [node.id])
  const refEdges = incomingEdges(editor, node.id).filter((edge) => edge.to.portId === 'refs')
  editor.markHistoryStoppingPoint('Mit bearbeitetem Briefing generieren')
  let id: TLShapeId | undefined
  editor.run(() => {
    id = createNode(editor, 'generate', slot, {
      prompt: brief.trim(), aspect, count, mode, division, preset, palette, compare, transparent, agents,
      briefingMode: 'direct', memory, selfCheck,
    })
    const created = editor.getShape(id)
    if (isNode(created)) {
      for (const edge of refEdges) {
        const source = editor.getShape(edge.from.nodeId)
        if (source) connectNodes(editor, source, created, edge.from.portId, 'refs', edge.pick ?? undefined)
      }
    }
  })
  if (!id) return
  editor.select(id)
  reveal(editor, [node.id, id])
  startPipeline(editor, board, id)
  return id
}

/**
 * The result actions of a card and its lightbox: a chained card with `image` as reference 1 –
 * „develop“ focuses its prompt, „variants“ and „refine“ start it right away. Throws on run errors.
 */
export function developResult(editor: Editor, board: string, node: PipelineNode, image: PipelineImage, mode: ChainMode, text = '') {
  editor.markHistoryStoppingPoint(mode === 'variants' ? 'Varianten' : 'Weiterentwickeln')
  const id = chainFrom(editor, node, image, chainPrompt(mode, node, text))
  if (!id) return
  editor.select(id)
  reveal(editor, [node.id, id])
  if (mode === 'develop') focusPrompt(editor, id)
  else startPipeline(editor, board, id)
  return id
}

/** Pans – and zooms out only if needed – so that all `ids` are on screen. */
export function reveal(editor: Editor, ids: TLShapeId[]) {
  const boxes = ids.flatMap((id) => editor.getShapePageBounds(id) ?? [])
  if (!boxes.length) return
  const union = Box.Common(boxes)
  if (editor.getViewportPageBounds().contains(union)) return
  editor.zoomToBounds(union, { inset: 96, targetZoom: editor.getZoomLevel(), animation: { duration: 320 } })
}

/** Focuses the prompt of a card once it is rendered. */
export function focusPrompt(editor: Editor, id: TLShapeId) {
  let tries = 0
  const attempt = () => {
    const field = editor.getContainer().querySelector<HTMLTextAreaElement>(`[id="${id}"] textarea`)
    if (field) return field.focus({ preventScroll: true })
    if (++tries < 20) requestAnimationFrame(attempt)
  }
  requestAnimationFrame(attempt)
}

/** Chain step `depth` of a generate card: 1 + the deepest generate card feeding it. */
export function chainDepth(editor: Editor, id: TLShapeId, seen = new Set<TLShapeId>()): number {
  if (seen.has(id) || seen.size > 32) return 1
  seen.add(id)
  const upstream = incomingEdges(editor, id).flatMap((edge) => {
    const source = editor.getShape(edge.from.nodeId)
    return isNode(source) && source.props.kind === 'generate' ? [edge.from.nodeId] : []
  })
  return 1 + Math.max(0, ...upstream.map((source) => chainDepth(editor, source, new Set(seen))))
}

/** Top-left of a free w×h spot in the column at `x`, starting at `y` and moving down past other shapes. */
export function freeSlot(editor: Editor, x: number, y: number, w: number, h: number, ignore: TLShapeId[] = []) {
  const obstacles = editor.getCurrentPageShapes().flatMap((shape) => {
    if (ignore.includes(shape.id) || shape.type === 'pipeline-connection' || shape.type === 'arrow') return []
    if (editor.getShapeParent(shape)?.typeName === 'shape') return [] // children: their frame counts
    const b = editor.getShapePageBounds(shape)
    return b && b.maxX > x - 24 && b.minX < x + w + 24 ? [b] : []
  })
  for (let i = 0; i < 100; i++) {
    const hit = obstacles.find((b) => b.maxY > y - 24 && b.minY < y + h + 24)
    if (!hit) break
    y = hit.maxY + 24
  }
  return { x, y }
}

/**
 * Free spot left of a node for a new reference image: the column left of the card, moved down
 * past anything already there (earlier references, texts, notes …).
 */
export function referenceSlot(editor: Editor, node: PipelineNode, w: number, h: number) {
  const bounds = editor.getShapePageBounds(node)
  return freeSlot(editor, (bounds?.minX ?? node.x) - 96 - w, bounds?.minY ?? node.y, w, h, [node.id])
}

/** Puts an image left of a card and wires it in: last reference of a generate card, context of an agent card. */
export function addReferenceImage(editor: Editor, node: PipelineNode, image: PipelineImage, options: { name?: string; mimeType?: string | null } = {}) {
  const scale = Math.min(1, 220 / Math.max(image.w, image.h))
  const w = Math.max(40, Math.round(image.w * scale))
  const slot = referenceSlot(editor, node, w, Math.round(image.h * w / image.w))
  let id: TLShapeId | undefined
  editor.run(() => {
    id = placeImage(editor, image, slot, w, { mimeType: isSvg(image.src) ? 'image/svg+xml' : null, ...options })
    const shape = editor.getShape(id)
    if (shape) connectNodes(editor, shape, node, undefined, node.props.kind === 'generate' ? 'refs' : undefined)
  })
  return id
}

/** Uploads image files to the board and adds each as a reference of the node. */
export async function uploadReferences(editor: Editor, board: string, nodeId: TLShapeId, files: Iterable<File>, signal?: AbortSignal) {
  const added: TLShapeId[] = []
  for (const file of files) {
    if (!file.type.startsWith('image/')) continue
    const { src } = await uploadBoardAsset(board, file, signal)
    const size = await imageSize(src)
    const node = editor.getShape(nodeId)
    if (!isNode(node)) break
    editor.markHistoryStoppingPoint('Referenz hinzufügen')
    const id = addReferenceImage(editor, node, { src, ...size }, { name: file.name, mimeType: file.type || null })
    if (id) added.push(id)
  }
  return added
}

/** New generate card right of `sources`, with images wired in as references and texts as prompt. */
export function generatorFor(editor: Editor, sources: TLShapeId[]) {
  const boxes = sources.flatMap((id) => editor.getShapePageBounds(id) ?? [])
  if (!boxes.length) return
  const right = Math.max(...boxes.map((box) => box.maxX))
  const top = Math.min(...boxes.map((box) => box.minY))
  editor.markHistoryStoppingPoint('Generator anlegen')
  let id: TLShapeId | undefined
  editor.run(() => {
    id = createNode(editor, 'generate', { x: right + 120, y: top })
    const node = editor.getShape(id)
    if (!isNode(node)) return
    for (const source of sources) {
      const shape = editor.getShape(source)
      if (shape) connectNodes(editor, shape, node)
    }
  })
  if (id) editor.select(id)
  return id
}
