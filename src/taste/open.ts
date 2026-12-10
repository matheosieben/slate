import type { Editor, TLShapeId } from 'tldraw'
import { focusAgent } from '../agent/open'
import { connectNodes } from '../pipeline/connections'
import { createNode, isNode, NODE_DEFS, sourceType } from '../pipeline/model'
import { freeSlot } from '../pipeline/results'

/**
 * „Taste“ on selected images (selection bar, images panel, bridge `taste open`): an agent card right
 * of the images, wired to them, with the brief for the slate-taste skill in its composer. The user
 * picks the model and sends it – nothing runs before that.
 */

/** No count in the text: more images are often wired in before sending – the context lists them all. */
export const TASTE_DRAFT = 'Extrahiere die visuelle Stil-DNA der verbundenen Referenzen – Skill slate-taste. '
  + 'Sieh dir die Bilder an und erstelle direkt eine kompakte Taste-Karte auf dem Canvas (Haltung, Farben, Typo in Geist, Bildsprache, Regeln und ein fertiges Stil-Prompt-Rezept für die Bildgenerierung). '
  + 'Fass danach kurz zusammen, was du erkannt hast, und frag mich, ob wir Palette & Stil-Preset ins Marken-Kit übernehmen, Testbilder generieren oder daraus vollständige Brand Guidelines ausbauen sollen.'

export function openTasteAgent(editor: Editor, ids: TLShapeId[]) {
  const images = ids.flatMap((id) => {
    const shape = editor.getShape(id)
    return shape && sourceType(editor, shape) === 'image' ? [shape] : []
  })
  if (!images.length) throw new Error('Bilder auswählen, deren Stil extrahiert werden soll.')
  const boxes = images.flatMap((shape) => editor.getShapePageBounds(shape) ?? [])
  const right = Math.max(...boxes.map((box) => box.maxX))
  const top = Math.min(...boxes.map((box) => box.minY))
  const { w, h } = NODE_DEFS.agent
  const slot = freeSlot(editor, Math.round(right + 120), Math.round(top), w, h, images.map((shape) => shape.id))
  editor.markHistoryStoppingPoint('Taste extrahieren')
  let id: TLShapeId | undefined
  editor.run(() => {
    id = createNode(editor, 'agent', slot)
    const card = editor.getShape(id)
    if (isNode(card)) for (const shape of images) connectNodes(editor, shape, card)
  })
  if (!id) throw new Error('Die Agent-Karte konnte nicht angelegt werden.')
  focusAgent(editor, id, TASTE_DRAFT)
  return { id, images: images.map((shape) => shape.id), draft: TASTE_DRAFT }
}
