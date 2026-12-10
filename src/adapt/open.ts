import type { Editor, TLShape, TLShapeId } from 'tldraw'
import { focusAgent } from '../agent/open'
import { connectNodes } from '../pipeline/connections'
import { createNode, isNode, NODE_DEFS, sourceType } from '../pipeline/model'
import { freeSlot } from '../pipeline/results'

/**
 * Creative-Director entry points on the canvas:
 * - „Adaptieren“ (`slate-adapt`): dissects reference image(s) + optional notes through the Brand Brain,
 *   maps division + 3 motif-family options, and proposes the cleanest production route (photo + Effect Studio,
 *   HTML section, or curated Brand Brain reference).
 * - „UI studieren“ (`extract-taste`): measures real website/UI screenshots into live HTML/CSS components.
 * - „Prüfen“ (`slate-review`): runs a strict agency-level visual critique on an HTML draft or frame.
 */

export const ADAPT_DRAFT = 'Adaptiere die verbundenen Referenzen für unsere Marke – Skill slate-adapt. '
  + 'Sieh dir die Bilder und das Brand Brain an und antworte kurz und konkret:\n'
  + '1. Was funktioniert hier handwerklich (Effekt, Licht, Komposition, Typo, Struktur)?\n'
  + '2. Welche Sparte & welcher Einsatzzweck passt – und welche 3 Motiv-Optionen aus unserer Motiv-Familie (statt bloßer Wiederholung)?\n'
  + '3. Welche Produktionsroute schlägst du vor (sauberes Basis-Foto + Effekt-Studio, echte HTML-Sektion oder Referenz-Baustein)?\n'
  + 'Generiere noch nichts – erst nach meinem OK.'

export const UI_STUDY_DRAFT = 'Studiere das UI-/Website-Design dieser Referenz – Skill extract-taste / slate-taste (Modus UI-Studie, format: "canvas"). '
  + 'Miss Typo-Skala, Abstände, Haarlinien, Radien, Komponenten-Zustände und Layout-Rhythmus und baue echte, klickbare HTML/CSS-Studien auf dem Canvas – optional direkt in unseren Markenfarben und Geist / Geist Serif / Geist Mono.'

export const REVIEW_DRAFT = 'Prüfe diesen Entwurf wie ein strenger Creative Director – Skill slate-review. '
  + 'Mach zuerst einen echten Screenshot (shot mit real: true) und bewerte gnadenlos nach Motto®-/PRODUX-/Uxerflow-Maßstab: '
  + '(1) 3-Sekunden-Eindruck, (2) Typo-Spannung & Weißraum, (3) Medien-Echtheit (keine Fake-SVGs!), (4) Sparten- & Brand-Brain-Treue, (5) Copy-Schärfe. '
  + 'Nenne maximal 5 konkrete, priorisierte Verbesserungen und frag, ob ich sie direkt umsetzen soll.'

export const BENCHMARK_REVIEW_DRAFT = 'Vergleiche unseren Entwurf hart Seite an Seite mit den verbundenen Benchmark-Referenzen – Skill slate-review. '
  + 'Mach zuerst einen echten Screenshot (shot mit real: true) unseres Entwurfs, sieh dir die Benchmark-Bilder genau an und nenne gnadenlos, wo unser Entwurf noch verliert: '
  + '(1) Weißraum-Großzügigkeit & Rhythmus, (2) Typo-Kontrast & Hierarchie, (3) Detaildichte & Finish, (4) Medien-Echtheit (keine Fake-SVGs!), (5) Eigenständigkeit für die eigene Marke statt bloßer Kopie. '
  + 'Nenne maximal 5 konkrete, priorisierte Fixes und frag, ob du sie direkt umsetzen sollst.'

function spawnAgentRightOf(editor: Editor, targets: TLShape[], draft: string, label: string, options: { division?: string; wire?: boolean } = {}) {
  const boxes = targets.flatMap((shape) => editor.getShapePageBounds(shape) ?? [])
  if (!boxes.length) throw new Error('Keine gültigen Ebenen ausgewählt.')
  const right = Math.max(...boxes.map((box) => box.maxX))
  const top = Math.min(...boxes.map((box) => box.minY))
  const { w, h } = NODE_DEFS.agent
  const slot = freeSlot(editor, Math.round(right + 120), Math.round(top), w, h, targets.map((shape) => shape.id))
  editor.markHistoryStoppingPoint(label)
  let id: TLShapeId | undefined
  editor.run(() => {
    id = createNode(editor, 'agent', slot, options.division ? { divisionMeta: options.division } : {})
    const card = editor.getShape(id)
    if (isNode(card) && options.wire !== false) {
      for (const shape of targets) {
        if (sourceType(editor, shape)) connectNodes(editor, shape, card)
      }
    }
  })
  if (!id) throw new Error('Die Agent-Karte konnte nicht angelegt werden.')
  focusAgent(editor, id, draft)
  return { id, targets: targets.map((shape) => shape.id), draft }
}

/** Opens an „Adaptieren“ agent card wired to selected images (and any selected text/note or image meta.note). */
export function openAdaptAgent(editor: Editor, ids: TLShapeId[], options: { note?: string; division?: string; mode?: 'adapt' | 'ui-study' } = {}) {
  const shapes = ids.flatMap((id) => {
    const shape = editor.getShape(id)
    const type = shape ? sourceType(editor, shape) : undefined
    return shape && type ? [shape] : []
  })
  if (!shapes.some((shape) => sourceType(editor, shape) === 'image')) {
    throw new Error('Mindestens ein Bild auswählen, das adaptiert werden soll.')
  }
  const imageNotes = shapes.flatMap((shape) => {
    const n = typeof shape.meta?.note === 'string' ? shape.meta.note.trim() : ''
    return n ? [n] : []
  })
  const inferredDivision = options.division
    || shapes.map((s) => typeof s.meta?.division === 'string' ? s.meta.division : '').find(Boolean)
    || undefined
  const base = options.mode === 'ui-study' ? UI_STUDY_DRAFT : ADAPT_DRAFT
  const combinedNote = [options.note?.trim(), ...imageNotes].filter(Boolean).join('\n')
  const draft = combinedNote ? `Notiz zur Referenz: ${combinedNote}\n\n${base}` : base
  const result = spawnAgentRightOf(editor, shapes, draft, options.mode === 'ui-study' ? 'UI studieren' : 'Referenz adaptieren', {
    division: inferredDivision,
    wire: true,
  })
  return { id: result.id, images: shapes.filter((s) => sourceType(editor, s) === 'image').map((s) => s.id), draft }
}

/**
 * Opens a Creative-Director „Prüfen“ agent card next to an HTML draft or frame.
 * When benchmark reference images are selected alongside the draft(s), wires the references
 * and switches into explicit side-by-side benchmark comparison mode.
 */
export function openReviewAgent(editor: Editor, ids: TLShapeId[], options: { note?: string; division?: string; references?: TLShapeId[] } = {}) {
  const allIds = [...new Set([...ids, ...(options.references ?? [])])]
  const shapes = allIds.flatMap((id) => {
    const shape = editor.getShape(id)
    return shape && (shape.type === 'html' || shape.type === 'frame' || shape.type === 'image') ? [shape] : []
  })
  if (!shapes.length) throw new Error('Einen HTML-Entwurf, Rahmen oder ein Bild zum Prüfen auswählen.')
  const explicitRefs = new Set(options.references ?? [])
  const drafts = shapes.filter((s) => (s.type === 'html' || s.type === 'frame') && !explicitRefs.has(s.id))
  const refs = shapes.filter((s) => s.type === 'image' && (explicitRefs.has(s.id) || drafts.length > 0))
  const targets = drafts.length ? drafts : shapes
  const list = targets.map((s) => {
    const title = s.type === 'html' ? s.props.title || s.props.src : s.type === 'frame' ? s.props.name : s.id
    return `${s.id} („${title}“)`
  }).join(', ')
  const refLine = refs.length ? `\nBenchmark-Referenz(en) zum direkten Vergleich: ${refs.map((r) => r.id).join(', ')}.` : ''
  const prompt = refs.length ? BENCHMARK_REVIEW_DRAFT : REVIEW_DRAFT
  const draft = `${options.note?.trim() ? `${options.note.trim()}\n\n` : ''}Zu prüfender Entwurf: ${list}.${refLine}\n${prompt}`
  return spawnAgentRightOf(editor, shapes, draft, refs.length ? 'Gegen Referenz prüfen' : 'Entwurf prüfen', {
    division: options.division,
    wire: true,
  })
}
