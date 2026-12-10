import { createShapeId, type Editor, type TLShapeId } from 'tldraw'
import { brandId } from '../../shared/brand'
import { DEFAULT_EFFECT_PARAMS, parseEffectParams, presetById, type EffectParams, type EffectPreset } from '../../shared/effects'
import type { PipelineImage } from '../../shared/pipeline'
import { uploadBoardAsset } from '../assets'
import { boardKitName, getCachedBrandKit, updateBrandKit } from '../brand/store'
import { connectNodes, incomingEdges } from '../pipeline/connections'
import { createNode, isNode, NODE_DEFS, sourceValue, type PipelineNode } from '../pipeline/model'
import { freeSlot, placeResults, reveal } from '../pipeline/results'
import { renderEffectPng } from './engine'
import { buildStandaloneEffectHtml } from './exportSnippet'

function brandPresets(editor: Editor): EffectPreset[] {
  return getCachedBrandKit(boardKitName(editor))?.effectPresets ?? []
}

/** Reads the normalized effect params stored in `node.meta.effect`. */
export function effectParamsOf(node: PipelineNode, extraPresets: EffectPreset[] = []): EffectParams {
  return parseEffectParams(node.meta?.effect, DEFAULT_EFFECT_PARAMS, extraPresets)
}

/** Updates `node.meta.effect` cleanly (merges a patch or loads a full built-in or brand preset). */
export function updateEffectParams(editor: Editor, id: TLShapeId, patch: Partial<EffectParams>) {
  const node = editor.getShape(id)
  if (!isNode(node) || node.props.kind !== 'effect') return
  const extra = brandPresets(editor)
  const current = effectParamsOf(node, extra)
  const matched = patch.preset && Object.keys(patch).length === 1 ? presetById(patch.preset, extra) : undefined
  const next = matched
    ? { ...matched.params }
    : parseEffectParams({ ...current, ...patch, ...(patch.preset === undefined ? { preset: 'custom' } : {}) }, current, extra)
  editor.updateShape({ id, type: 'pipeline-node', meta: { effect: next } })
  return next
}

/** Saves the Effect Studio card's current settings as a reusable preset in the active Brand Brain. */
export async function saveEffectPresetToBrand(editor: Editor, id: TLShapeId, name: string, subtitle = '') {
  const node = editor.getShape(id)
  if (!isNode(node) || node.props.kind !== 'effect') throw new Error('Eine Effekt-Studio-Karte angeben.')
  const cleanName = name.trim()
  if (!cleanName) throw new Error('Name für das Effekt-Preset angeben.')
  const params = effectParamsOf(node, brandPresets(editor))
  const kitName = boardKitName(editor)
  let savedId = ''
  await updateBrandKit(kitName, (current) => {
    const existing = current.effectPresets ?? []
    savedId = brandId(cleanName, existing.map((p) => p.id))
    const entry: EffectPreset = { id: savedId, name: cleanName, subtitle: subtitle.trim(), params: { ...params, preset: savedId } }
    return { ...current, effectPresets: [...existing, entry] }
  })
  editor.updateShape({ id, type: 'pipeline-node', meta: { effect: { ...params, preset: savedId } } })
  return { id: savedId, name: cleanName }
}

/** First incoming image URL feeding an `effect` card (from a plain image, generate card, or another effect card). */
export function effectInputImage(editor: Editor, id: TLShapeId): PipelineImage | undefined {
  for (const edge of incomingEdges(editor, id)) {
    if (edge.pick) return edge.pick
    const shape = editor.getShape(edge.from.nodeId)
    if (!shape) continue
    if (isNode(shape)) {
      if (shape.props.images.length) return shape.props.images[0]
      continue
    }
    const val = sourceValue(editor, shape)
    if (Array.isArray(val) && val.length) return val[0]
  }
  return undefined
}

/**
 * Renders the effect card at full resolution, uploads the PNG into `assets/<board>/`, stores it as
 * the card's output (`props.images`), and optionally places it right next to the card on the canvas.
 */
export async function renderEffectCard(editor: Editor, board: string, id: TLShapeId, { place = false, maxSide = 2200 } = {}) {
  const node = editor.getShape(id)
  if (!isNode(node) || node.props.kind !== 'effect') throw new Error('Eine Effekt-Studio-Karte angeben.')
  const input = effectInputImage(editor, id)
  if (!input) throw new Error('Zuerst ein Bild oder eine Generator-Karte links an das Effekt-Studio verbinden.')
  const params = effectParamsOf(node, brandPresets(editor))
  const { blob, w, h } = await renderEffectPng(input.src, params, maxSide)
  const fileName = `fx-${params.preset || params.mode}-${Date.now()}.png`
  const file = new File([blob], fileName, { type: 'image/png' })
  const uploaded = await uploadBoardAsset(board, file)
  const result: PipelineImage = { src: uploaded.src, w, h }
  const latest = editor.getShape(id)
  if (isNode(latest) && latest.props.kind === 'effect') {
    editor.markHistoryStoppingPoint('Effekt rendern')
    editor.updateShape({ id, type: 'pipeline-node', props: { images: [result] } })
    const placed = place ? placeResults(editor, latest, [result], `Effekt: ${params.mode}`) : undefined
    if (placed?.length) editor.select(...placed)
    return { image: result, ...(placed ? { placed } : {}) }
  }
  return { image: result }
}

/**
 * Uploads the configured Effect Studio treatment as a standalone zero-dependency live HTML/Canvas
 * component and places it as an interactive `html` card directly next to the Effect Studio card.
 */
export async function embedEffectAsHtml(editor: Editor, board: string, id: TLShapeId) {
  const node = editor.getShape(id)
  if (!isNode(node) || node.props.kind !== 'effect') throw new Error('Eine Effekt-Studio-Karte angeben.')
  const input = effectInputImage(editor, id)
  if (!input) throw new Error('Zuerst ein Bild oder eine Generator-Karte links an das Effekt-Studio verbinden.')
  const params = effectParamsOf(node, brandPresets(editor))
  const title = `Effekt Live · ${params.preset && params.preset !== 'custom' ? params.preset : params.mode}`
  const html = buildStandaloneEffectHtml(params, input.src, title)
  const file = new File([html], `fx-live-${params.preset || params.mode}-${Date.now()}.html`, { type: 'text/html' })
  const uploaded = await uploadBoardAsset(board, file)
  const bounds = editor.getShapePageBounds(node)
  const w = Math.min(960, Math.max(480, Math.round(input.w || 720)))
  const h = Math.max(320, Math.round(w * ((input.h || 540) / Math.max(1, input.w || 720))))
  const slot = bounds
    ? freeSlot(editor, Math.round(bounds.maxX + 90), Math.round(bounds.minY), w, h, [id])
    : { x: 200, y: 200 }
  const htmlId = createShapeId()
  editor.markHistoryStoppingPoint('Effekt als HTML einbetten')
  editor.createShape({
    id: htmlId,
    type: 'html',
    x: slot.x,
    y: slot.y,
    props: { w, h, src: uploaded.src, title },
  })
  editor.select(htmlId)
  reveal(editor, [id, htmlId])
  return { id: htmlId, src: uploaded.src, w, h, title }
}

/** Creates a new `effect` card right of `sourceId` and wires the image into it. */
export function openEffectStudio(editor: Editor, sourceId: TLShapeId, preset?: string) {
  const shape = editor.getShape(sourceId)
  if (!shape) throw new Error('Bild zum Bearbeiten auswählen.')
  const bounds = editor.getShapePageBounds(shape)
  if (!bounds) throw new Error('Bild-Position nicht gefunden.')
  const { w, h } = NODE_DEFS.effect
  const slot = freeSlot(editor, Math.round(bounds.maxX + 100), Math.round(bounds.minY), w, h, [sourceId])
  const matched = preset ? presetById(preset, brandPresets(editor)) : undefined
  editor.markHistoryStoppingPoint('Effekt-Studio anlegen')
  let id: TLShapeId | undefined
  editor.run(() => {
    id = createNode(editor, 'effect', slot)
    const card = editor.getShape(id)
    if (isNode(card)) {
      if (matched) {
        editor.updateShape({ id: card.id, type: 'pipeline-node', meta: { effect: { ...matched.params } } })
      }
      connectNodes(editor, shape, card, isNode(shape) ? 'images' : undefined, 'image')
    }
  })
  if (!id) throw new Error('Effekt-Studio konnte nicht angelegt werden.')
  editor.select(id)
  reveal(editor, [sourceId, id])
  return id
}
