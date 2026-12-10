import { AssetRecordType, type Editor, type TLShapeId } from 'tldraw'
import { removeFlatBackground, type CutoutOptions } from '../shared/cutout'
import type { Aspect } from '../shared/pipeline'
import { uploadBoardAsset } from './assets'
import { startPipeline } from './pipeline/ExecutionGraph'
import { isNode } from './pipeline/model'
import { generatorFor } from './pipeline/results'

function imageAsset(editor: Editor, id: TLShapeId) {
  const shape = editor.getShape(id)
  if (shape?.type !== 'image' || !shape.props.assetId) throw new Error('Ein Bild auswählen.')
  const asset = editor.getAsset(shape.props.assetId)
  if (asset?.type !== 'image' || !asset.props.src) throw new Error('Die Bildquelle fehlt.')
  return { shape, asset }
}

/**
 * „Hintergrund entfernen“ (local, free): cuts out a flat background and swaps the image's asset for
 * the cut-out PNG – one undo step; the original file stays in assets/.
 */
export async function cutoutImage(editor: Editor, board: string, id: TLShapeId, options: CutoutOptions = {}) {
  const { asset } = imageAsset(editor, id)
  if (asset.props.mimeType === 'image/svg+xml' || /\.svg$/i.test(asset.props.src!)) {
    throw new Error('SVGs sind schon transparent, solange sie keine Hintergrundfläche zeichnen.')
  }
  const image = new Image()
  image.src = asset.props.src!
  await image.decode().catch(() => { throw new Error('Das Bild konnte nicht geladen werden.') })
  const canvas = document.createElement('canvas')
  canvas.width = image.naturalWidth
  canvas.height = image.naturalHeight
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('Canvas nicht verfügbar.')
  context.drawImage(image, 0, 0)
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height)
  const result = removeFlatBackground(pixels.data, canvas.width, canvas.height, options)
  if (!result.ok) throw new Error(result.reason)
  context.putImageData(pixels, 0, 0)
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((value) => value ? resolve(value) : reject(new Error('PNG konnte nicht erzeugt werden.')), 'image/png'))
  const stem = (asset.props.name || 'bild').replace(/\.[a-z0-9]+$/i, '').slice(0, 60)
  const name = `${stem}-freigestellt.png`
  const { src } = await uploadBoardAsset(board, new File([blob], name, { type: 'image/png' }))
  const current = editor.getShape(id)
  if (current?.type !== 'image') throw new Error('Das Bild wurde inzwischen gelöscht.')
  const assetId = AssetRecordType.createId()
  editor.markHistoryStoppingPoint('Hintergrund entfernen')
  editor.run(() => {
    editor.createAssets([AssetRecordType.create({
      id: assetId, type: 'image', props: { ...asset.props, src, name, mimeType: 'image/png', fileSize: blob.size },
    })])
    editor.updateShape({ id, type: 'image', props: { assetId }, meta: { ...current.meta, cutoutOf: asset.props.src } })
  })
  return { id, src, background: result.background, removed: Math.round(result.removed * 1000) / 1000 }
}

const CUTOUT_PROMPT = 'Stelle das Hauptmotiv von Referenzbild 1 frei: Form, Farben, Details und Proportionen exakt beibehalten, '
  + 'nichts hinzufügen, weglassen oder neu zeichnen – nur der Hintergrund wird vollständig transparent.'

/**
 * „Mit KI freistellen“: a generate card next to the image with it as reference 1, transparent
 * background on, started right away (GPT Image via the user's ChatGPT subscription).
 */
export function cutoutWithAi(editor: Editor, board: string, id: TLShapeId) {
  const { shape, asset } = imageAsset(editor, id)
  const ratio = (asset.props.w || shape.props.w) / (asset.props.h || shape.props.h)
  const aspect: Aspect = ratio > 1.2 ? 'landscape' : ratio < 0.83 ? 'portrait' : 'square'
  const card = generatorFor(editor, [id])
  const node = card && editor.getShape(card)
  if (!card || !isNode(node)) throw new Error('Die Karte konnte nicht angelegt werden.')
  editor.updateShape({ id: card, type: 'pipeline-node', props: { prompt: CUTOUT_PROMPT, transparent: true, count: 1, mode: 'image', aspect } })
  return { card, runId: startPipeline(editor, board, card) }
}
