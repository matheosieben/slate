import type { Editor, TLShapeId } from 'tldraw'
import { generateAgent, imageGeneratorLabel, REF_ROLE_LABELS } from '../../shared/pipeline'
import { agentModel, effortLabel } from '../../shared/agents'
import { brandBrainContextLines, brandPromptParts, type BrandKit } from '../../shared/brand'
import type { ChatMessage } from '../../shared/chat'
import { boardKitName } from '../brand/store'
import { AGENT_MARK, AGENT_UPDATE_MARK, BRIEFING_MARK, splitContext } from '../chat/thread'
import { incomingEdges } from '../pipeline/connections'
import { describeInputs } from '../pipeline/ExecutionGraph'
import { ASPECT_LABELS, isNode, nodeLabel, NODE_DEFS, refRolesOf, shapeText, shownRunIndex, sourceValue, type PipelineNode } from '../pipeline/model'
import { shapeName } from '../ui/shapeNames'
import { areaOf } from '../areas/model'
import { getNotes, notesImages, padName, padOfCard, type Note } from '../notes/model'

/**
 * Context sent by an agent card to its T3 thread:
 * - First Slate message in a thread sends the full role, board/area, wired sources and brand kit.
 * - Follow-up messages send nothing when nothing connected changed, or only a compact delta of what
 *   was added, removed or edited. Snapshots persist in localStorage so reloads/HMR don't reset them.
 */

const STORAGE_KEY = 'slate:agent-context-state:v1'
const MAX_STORED_THREADS = 120

const oneLine = (text: string, max: number) => {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max)} …` : flat
}

const list = (srcs: string[], max = 12) =>
  `${srcs.slice(0, max).map((src, i) => `${i + 1}) ${src}`).join('  ')}${srcs.length > max ? `  (+${srcs.length - max} weitere)` : ''}`

/** One connected source as shown on the card (chip) and described to the agent. */
export type AgentSource = { id: TLShapeId; kind: 'generate' | 'prompt' | 'image' | 'text' | 'notes' | 'card'; label: string; images: string[] }

export type AgentNoteEntry = { id: string; line: string }

export type AgentSourceSnapshot = {
  id: string
  kind: AgentSource['kind']
  label: string
  lines: string[]
  pad?: { id: string; name: string }
  notes?: AgentNoteEntry[]
}

export type AgentContextSnapshot = {
  board: string
  cardId: string
  area: string
  sources: Record<string, AgentSourceSnapshot>
}

const SOURCE_KIND_LABELS: Record<AgentSource['kind'], string> = {
  generate: 'Generator-Karte',
  prompt: 'Prompt-Karte',
  image: 'Bild',
  text: 'Text',
  notes: 'Notizblock',
  card: 'Karte',
}

type StoredSnapshots = Record<string, { at: number; snapshot: AgentContextSnapshot }>

function readAllSnapshots(): StoredSnapshots {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as StoredSnapshots : {}
  } catch {
    return {}
  }
}

export function readAgentSnapshot(threadId: string): AgentContextSnapshot | undefined {
  return readAllSnapshots()[threadId]?.snapshot
}

export function writeAgentSnapshot(threadId: string, snapshot: AgentContextSnapshot) {
  try {
    const store = readAllSnapshots()
    store[threadId] = { at: Date.now(), snapshot }
    const entries = Object.entries(store)
    if (entries.length > MAX_STORED_THREADS) {
      entries.sort((a, b) => b[1].at - a[1].at)
      const trimmed = Object.fromEntries(entries.slice(0, MAX_STORED_THREADS))
      localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed))
    } else {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(store))
    }
  } catch {
    /* Storage may be disabled or full. */
  }
}

export function agentSources(editor: Editor, id: TLShapeId): AgentSource[] {
  const seen = new Set<TLShapeId>()
  return incomingEdges(editor, id).flatMap((edge): AgentSource[] => {
    const shape = editor.getShape(edge.from.nodeId)
    if (!shape || seen.has(shape.id)) return []
    seen.add(shape.id)
    if (isNode(shape)) {
      const { kind, prompt, images } = shape.props
      const picked = edge.pick ? [edge.pick.src] : images.map((image) => image.src)
      if (kind === 'generate') return [{ id: shape.id, kind, label: oneLine(prompt, 40) || NODE_DEFS.generate.label, images: picked }]
      if (kind === 'prompt') return [{ id: shape.id, kind, label: oneLine(prompt, 40) || 'Prompt', images: [] }]
      if (kind === 'notes') {
        const pad = padOfCard(editor, shape)
        return [{ id: shape.id, kind, label: padName(editor, pad), images: notesImages(getNotes(editor, pad)).map((image) => image.src) }]
      }
      return [{ id: shape.id, kind: 'card', label: nodeLabel(shape), images: picked }]
    }
    const value = sourceValue(editor, shape)
    if (Array.isArray(value)) return [{ id: shape.id, kind: 'image', label: shapeName(shape, ''), images: value.map((image) => image.src) }]
    const text = shapeText(editor, shape)
    return text ? [{ id: shape.id, kind: 'text', label: oneLine(text, 40), images: [] }] : []
  })
}

/** Lines about one generate card: prompt, wired texts, references, settings, brand choice and results. */
export function generatorLines(editor: Editor, card: PipelineNode, kit: BrandKit | undefined) {
  const { prompt, mode, aspect, count, transparent, division: divisionId, preset: presetId, palette: paletteId, compare, runs, agents, briefingMode, memory, selfCheck } = card.props
  const inputs = describeInputs(editor, card)
  const roles = refRolesOf(card)
  const refs = inputs.refs.flatMap((ref) => {
    const role = roles[ref.edge.id] ?? roles[ref.edge.from.nodeId]
    const tag = role && role !== 'auto' ? ` [${REF_ROLE_LABELS[role]}]` : ''
    return ref.images.map((image) => `${image.src}${tag}`)
  })
  const brand = brandPromptParts(kit, presetId, paletteId, divisionId)
  const genAgent = generateAgent(mode, agents[mode])
  const modelLabel = agentModel(genAgent.model)?.label ?? genAgent.model
  const engineDesc = mode === 'svg'
    ? `SVG (${modelLabel} · ${effortLabel(genAgent.effort)})`
    : compare
      ? `Bild (Vergleich: GPT Image + Nano Banana 3 parallel${briefingMode === 'direct' ? ' · Direkt-Prompt' : ''})`
      : `Bild (${imageGeneratorLabel(genAgent.model)} via ${modelLabel} · ${effortLabel(genAgent.effort)}${briefingMode === 'direct' ? ' · Direkt-Prompt' : ''})`
  const extras = [
    transparent ? 'transparenter Hintergrund' : '',
    !memory ? 'Gedächtnis aus' : '',
    selfCheck ? (mode === 'svg' ? 'visuelle SVG-Prüfung an' : 'Qualitätskontrolle an') : 'Selbstkontrolle aus',
  ].filter(Boolean)
  const lines = [`Generator-Karte ${card.id}: Prompt ${prompt.trim() ? `„${oneLine(prompt, 2000)}“` : '(leer)'}`]
  // Capped so the whole context stays below the chat's 12 000-character limit.
  if (inputs.texts.length) {
    lines.push(`  Verbundene Texte (kommen zum Prompt dazu): ${inputs.texts.slice(0, 6).map((text) => `„${oneLine(text, 400)}“`).join(' | ')}${inputs.texts.length > 6 ? ' | …' : ''}`)
  }
  lines.push(refs.length ? `  Referenzbilder (bitte ansehen, z. B. mit Read): ${list(refs, 16)}` : '  Referenzbilder: keine')
  lines.push(`  Einstellungen: ${engineDesc} · ${ASPECT_LABELS[aspect]} · ${count} ${count === 1 ? 'Variante' : 'Varianten'}${extras.length ? ` · ${extras.join(' · ')}` : ''}`)
  if (brand.division) lines.push(`  Sparte: „${brand.division.name}“ (${brand.division.id}, Akzent ${brand.division.accent})`)
  if (brand.preset) lines.push(`  Preset: „${brand.preset.name}“ (${brand.preset.id}) – ${oneLine(brand.preset.prompt, 500) || 'ohne Stilbeschreibung'}`)
  if (brand.palette) lines.push(`  Palette: „${brand.palette.name}“ (${brand.palette.id}) – ${brand.palette.colors.map((color) => `${color.hex}${color.name ? ` ${color.name}` : ''}`).join(', ')}`)
  if (runs.length) {
    const index = shownRunIndex(card.props)
    const run = runs[index]
    lines.push(`  Ergebnisse (angezeigt: Lauf ${runs.length - index} von ${runs.length}${run?.prompt ? `, Prompt „${oneLine(run.prompt, 300)}“` : ''}): ${list(card.props.images.map((image) => image.src), 8)}`)
  } else lines.push('  Ergebnisse: noch keine')
  return lines
}

/** Budget for the notepad in the context (the chat takes 12 000 characters per message). */
const NOTES_BUDGET = 5000

function formatNoteEntry(note: Note): AgentNoteEntry {
  const text = oneLine(note.text, 900)
  const line = `  Notiz ${note.id}${note.by ? ` (${note.by})` : ''}: ${text ? `„${text}“` : '(nur Bilder)'}${note.images.length ? ` · Bilder: ${list(note.images.map((image) => image.src), 6)}` : ''}`
  return { id: note.id, line }
}

function capNoteLines(entries: AgentNoteEntry[], budget = NOTES_BUDGET) {
  const lines: string[] = []
  let used = 0
  let shown = 0
  for (const entry of [...entries].reverse()) {
    if (used + entry.line.length > budget && shown) break
    lines.unshift(entry.line)
    used += entry.line.length
    shown++
  }
  return { lines, shown }
}

/** The notepad, newest notes first until the budget is used up, then shown in order. */
export function notesLines(card: TLShapeId, notes: Note[], pad = { id: 'main', name: 'Notizblock' }) {
  const entries = notes.map(formatNoteEntry)
  const { lines, shown } = capNoteLines(entries)
  const name = `Notizblock „${pad.name}“ (Karte ${card}, pad: "${pad.id}")`
  const head = `${name} (${notes.length} ${notes.length === 1 ? 'Notiz' : 'Notizen'}, älteste zuerst${shown < notes.length ? `; ${notes.length - shown} ältere nicht gezeigt – mit notes lesen` : ''}):`
  return notes.length ? [head, ...lines] : [`${name}: noch leer.`]
}

function brandLines(kit: BrandKit | undefined, divisionId?: string) {
  return brandBrainContextLines(kit, divisionId)
}

/** Structured snapshot of the card's location and everything currently wired into it. */
export function agentSnapshot(editor: Editor, board: string, id: TLShapeId, kit: BrandKit | undefined): AgentContextSnapshot {
  const area = areaOf(editor, id)
  const areaShape = area && editor.getShape(area)
  const where = areaShape?.type === 'frame' ? `im Bereich „${areaShape.props.name}“ (${area})` : ''
  const sources: Record<string, AgentSourceSnapshot> = {}
  for (const source of agentSources(editor, id)) {
    const shape = editor.getShape(source.id)
    if (source.kind === 'generate' && isNode(shape)) {
      sources[source.id] = { id: source.id, kind: source.kind, label: source.label, lines: generatorLines(editor, shape, kit) }
    } else if (source.kind === 'prompt' && isNode(shape)) {
      sources[source.id] = { id: source.id, kind: source.kind, label: source.label, lines: [`Prompt-Karte ${source.id}: „${oneLine(shape.props.prompt, 1500)}“`] }
    } else if (source.kind === 'notes') {
      const padId = padOfCard(editor, shape)
      const pad = { id: padId, name: padName(editor, padId) }
      const allNotes = getNotes(editor, padId)
      sources[source.id] = {
        id: source.id,
        kind: source.kind,
        label: source.label,
        lines: notesLines(source.id, allNotes, pad),
        pad,
        notes: allNotes.map(formatNoteEntry),
      }
    } else if (source.kind === 'image') {
      const note = typeof shape?.meta?.note === 'string' ? shape.meta.note.trim() : ''
      const div = typeof shape?.meta?.division === 'string' ? shape.meta.division.trim() : ''
      const meta = [div ? `Sparte: ${div}` : '', note ? `Notiz: „${oneLine(note, 300)}“` : ''].filter(Boolean).join(' · ')
      sources[source.id] = { id: source.id, kind: source.kind, label: source.label, lines: [`Bild ${source.id}${meta ? ` [${meta}]` : ''}: ${source.images.join(' ')}`] }
    } else if (source.kind === 'text' && shape) {
      sources[source.id] = { id: source.id, kind: source.kind, label: source.label, lines: [`Text ${source.id}: „${oneLine(shapeText(editor, shape), 1500)}“`] }
    } else if (source.images.length) {
      sources[source.id] = { id: source.id, kind: source.kind, label: source.label, lines: [`${source.label} ${source.id}: ${list(source.images)}`] }
    }
  }
  return { board, cardId: id, area: where, sources }
}

/** The current state of everything wired into the card (for initial context). */
export function agentState(editor: Editor, id: TLShapeId, kit: BrandKit | undefined, board = '') {
  const snapshot = agentSnapshot(editor, board, id, kit)
  const card = editor.getShape(id)
  const divisionId = typeof card?.meta?.division === 'string' ? card.meta.division : undefined
  const lines = Object.values(snapshot.sources).flatMap((source) => source.lines)
  if (!lines.length) lines.push('Verbunden: nichts – frag mich, worum es geht, oder sieh dir das Board an.')
  else lines.unshift('Verbunden mit dieser Karte:')
  return [...lines, ...brandLines(kit, divisionId)]
}

/** Role and tools, sent once when the card starts (or first joins) its thread. */
function roleLines(board: string, kit: string, label: string, notes: boolean) {
  return [
    'Du bist die Agent-Karte auf dem Slate-Canvas. Antworte kurz, konkret und auf Agentur-Niveau auf Deutsch; stelle bei Bedarf scharfe Rückfragen.',
    `Nutze das Slate-MCP mit board "${board}". Gesamtbild auf einen Blick mit overview. Lies Karten mit node, setze Prompt/Einstellungen/Sparte/Referenz-Rollen mit node_set. Baue komplette Studio-Ketten (Referenz → Generieren → Effekt-Studio) in einem Schritt mit production_chain.`,
    'Nutze das Brand Brain unten (Positionierung, Sparten, Motiv-Familie, Signature-Techniken, Anti-Liste) als verbindliche Grundlage. Aktualisiere Entscheidungen darin über brand_brain / brand_division / brand_asset.',
    'Generiere Bilder mit run erst auf ausdrücklichen Wunsch oder nach meinem OK. Prüfe Ergebnisse visuell und entwickle sie mit chain oder dem Effekt-Studio (add_node type "effect" für echtes Dither/ASCII/Offset/Motion-Blur/Korn) weiter.',
    `Für Logos, Icons, Monogramme, Zeichen und reine Vektorgrafiken (SVGs): schreibe eine eigenständige .svg-Datei unter ${__SLATE_ROOT__}/assets/${board}/ und platziere sie als Bild mit add_image (nicht add_html) – NUR das reine Motiv auf transparentem Grund in einer sauberen Farbe (sofern nicht mehrere Farben gewünscht), ohne Karten-Hintergrund, Balken, Titel, Bildunterschriften oder Mini-Vorschauen. Buchstaben/Formen als saubere <path>-Vektoren.`,
    `Für HTML-Layouts, Website-Konzepte und Editorial-Seiten: schreibe eine .html-Datei unter ${__SLATE_ROOT__}/assets/${board}/ mit <link rel="stylesheet" href="/fonts/geist.css"> und <link rel="stylesheet" href="/api/brands/${kit}/tokens.css"> und platziere sie mit add_html. NIEMALS fotorealistische Motive (Steinsäulen, Dither-Bilder, Schatten-Objekte) von Hand als SVG-Clipart nachzeichnen – binde immer echte generierte/geditherte Assets (<img src="/assets/…">) ein! Prüfe jeden Entwurf visuell mit shot (real: true) nach Agentur-Maßstab, aktualisiere nach Änderungen mit reload.`,
    'Wenn ich Referenzen hochlade und adaptieren will: nutze Skill slate-adapt (Sezieren → Sparte + 3 Motiv-Optionen aus der Motiv-Familie → saubere Produktionsroute vorschlagen). Für echte Website-/UI-Komponenten-Studien nutze extract-taste / taste.',
    `Halte spontane Ideen als Notizen (notes, by: "${label}") und feste strategische Entscheidungen im Brand Brain fest. Größere Umsetzungen oder Vier-Augen-Reviews (Skill slate-review) kannst du über T3 an ein zweites Modell delegieren.`,
    'Das Board ist in Bereiche gegliedert (Rahmen, MCP area / list). Lege Neues im Bereich dieser Karte ab (frame: Name des Bereichs), außer ich will es woanders.',
    ...(notes ? [`Ergänze vereinbarte Ideen einzeln mit notes (action: "add", pad: der Notizblock aus dem Kontext, by: "${label}"). Bilder per images anhängen, mit action "generate" eine Notiz als Bildidee übernehmen. Bestehende Notizen nur auf meinen Wunsch ändern oder löschen.`] : []),
  ]
}

function diffNotes(prev: AgentSourceSnapshot, curr: AgentSourceSnapshot): string[] {
  const prevNotes = prev.notes ?? []
  const currNotes = curr.notes ?? []
  const prevById = new Map(prevNotes.map((entry) => [entry.id, entry.line]))
  const currById = new Map(currNotes.map((entry) => [entry.id, entry.line]))
  const added = currNotes.filter((entry) => !prevById.has(entry.id))
  const edited = currNotes.filter((entry) => {
    const before = prevById.get(entry.id)
    return before !== undefined && before !== entry.line
  })
  const removed = prevNotes.filter((entry) => !currById.has(entry.id))
  const pad = curr.pad ?? { id: 'main', name: curr.label }
  const head = `Notizblock „${pad.name}“ (Karte ${curr.id}, pad: "${pad.id}")`
  const lines: string[] = []
  if (prev.pad && curr.pad && prev.pad.name !== curr.pad.name && !added.length && !edited.length && !removed.length) {
    lines.push(`${head} – umbenannt.`)
    return lines
  }
  if (added.length) {
    const capped = capNoteLines(added)
    lines.push(`${head} – neu${capped.shown < added.length ? ` (${capped.shown} von ${added.length} gezeigt)` : ''}:`, ...capped.lines)
  }
  if (edited.length) {
    const capped = capNoteLines(edited)
    lines.push(`${head} – geändert${capped.shown < edited.length ? ` (${capped.shown} von ${edited.length} gezeigt)` : ''}:`, ...capped.lines)
  }
  if (removed.length) {
    lines.push(`${head} – entfernt: ${removed.map((entry) => `Notiz ${entry.id}`).join(', ')}`)
  }
  return lines
}

/** Compact delta between two snapshots; returns empty string when nothing relevant changed. */
export function diffAgentSnapshots(previous: AgentContextSnapshot, current: AgentContextSnapshot): string {
  const changes: string[] = []
  if (previous.board !== current.board) {
    changes.push(`Board gewechselt: „${current.board}“ · ${location.origin}/?board=${encodeURIComponent(current.board)}`)
  }
  if (previous.cardId !== current.cardId) {
    changes.push(`Jetzt über Agent-Karte ${current.cardId}${current.area ? ` ${current.area}` : ''}.`)
  } else if (previous.area !== current.area) {
    changes.push(current.area ? `Jetzt ${current.area}.` : 'Nicht mehr in einem Bereich.')
  }

  const added: AgentSourceSnapshot[] = []
  const updated: string[] = []
  const removed: AgentSourceSnapshot[] = []

  for (const [id, curr] of Object.entries(current.sources)) {
    const prev = previous.sources[id]
    if (!prev) {
      added.push(curr)
      continue
    }
    if (curr.kind === 'notes' && prev.kind === 'notes') {
      updated.push(...diffNotes(prev, curr))
    } else if (prev.lines.join('\n') !== curr.lines.join('\n')) {
      updated.push(...curr.lines)
    }
  }
  for (const [id, prev] of Object.entries(previous.sources)) {
    if (!current.sources[id]) removed.push(prev)
  }

  if (added.length) {
    changes.push('Neu verbunden:', ...added.flatMap((source) => source.lines))
  }
  if (updated.length) {
    changes.push('Aktualisiert:', ...updated)
  }
  for (const source of removed) {
    changes.push(`Getrennt: ${SOURCE_KIND_LABELS[source.kind]} ${source.id}${source.label ? ` („${source.label}“)` : ''}`)
  }

  if (!changes.length) return ''
  return [`${AGENT_MARK} ${current.cardId} · ${AGENT_UPDATE_MARK}`, ...changes].join('\n')
}

/** Normalize local asset paths back to `/assets/<board>/<file>` so existing threads can be matched. */
const normalizeAssetPaths = (text: string) =>
  text.replace(/[^\s(„"']+\/assets\/([a-z0-9][a-z0-9_-]{0,63})\/([A-Za-z0-9_-]+(?:\.[A-Za-z0-9]+)?)/g, '/assets/$1/$2')

function hasSlateAgentHistory(messages: ChatMessage[]) {
  return messages.some((entry) => {
    if (entry.role !== 'user') return false
    const { context } = splitContext(entry.text)
    return context.startsWith(AGENT_MARK) || context.startsWith('Claude-Karte') || context.includes(BRIEFING_MARK)
  })
}

/**
 * Reconstructs a baseline snapshot from previous Slate context messages in an already-running thread
 * (e.g. threads created before persistent snapshots existed, or after clearing browser storage),
 * so unchanged sources aren't re-sent.
 */
function baselineFromHistory(messages: ChatMessage[], current: AgentContextSnapshot): AgentContextSnapshot | undefined {
  const blocks: string[] = []
  for (const entry of messages) {
    if (entry.role !== 'user') continue
    const { context } = splitContext(entry.text)
    if (!context || (!context.startsWith(AGENT_MARK) && !context.startsWith('Claude-Karte'))) continue
    blocks.push(normalizeAssetPaths(context))
  }
  if (!blocks.length) return undefined
  const combined = blocks.join('\n')
  const sources: Record<string, AgentSourceSnapshot> = {}
  for (const [id, source] of Object.entries(current.sources)) {
    if (source.kind === 'notes' && source.notes) {
      const seenNotes = source.notes.filter((note) => combined.includes(note.line.trim()))
      if (seenNotes.length || combined.includes(`Karte ${source.id}`)) {
        sources[id] = { ...source, notes: seenNotes }
      }
    } else if (source.lines.every((line) => combined.includes(line.trim()))) {
      sources[id] = source
    }
  }
  const sameBoard = combined.includes(`Board „${current.board}“`) || combined.includes(`${AGENT_MARK} ${current.cardId}`)
  const sameArea = !current.area || combined.includes(current.area)
  return {
    board: sameBoard ? current.board : '',
    cardId: combined.includes(current.cardId) ? current.cardId : '',
    area: sameArea ? current.area : '',
    sources,
  }
}

/**
 * Builds the context for the next message of an agent card.
 * - `initial: true` means the server should append the `Werkzeuge:` footer (first Slate message).
 * - `context: ''` means nothing changed – send the user's plain text without any `[Slate]` lines.
 */
export function agentContext(editor: Editor, board: string, id: TLShapeId, kit: BrandKit | undefined, { thread, messages }: {
  thread?: string; messages?: ChatMessage[]
}) {
  const snapshot = agentSnapshot(editor, board, id, kit)
  const stored = thread ? readAgentSnapshot(thread) : undefined
  const first = !thread || (!stored && messages !== undefined && !hasSlateAgentHistory(messages))

  if (first) {
    const card = editor.getShape(id)
    const label = isNode(card) ? nodeLabel(card) : 'Agent'
    const divisionId = typeof card?.meta?.division === 'string' ? card.meta.division : undefined
    const hasNotes = Object.values(snapshot.sources).some((source) => source.kind === 'notes')
    const where = snapshot.area ? ` ${snapshot.area}` : ''
    const head = `${AGENT_MARK} ${id} auf Board „${board}“${where} · ${location.origin}/?board=${encodeURIComponent(board)}`
    const sourceLines = Object.values(snapshot.sources).flatMap((source) => source.lines)
    const body = sourceLines.length
      ? ['Verbunden mit dieser Karte:', ...sourceLines]
      : ['Verbunden: nichts – frag mich, worum es geht, oder sieh dir das Board an.']
    const lines = [head, ...roleLines(board, boardKitName(editor), label, hasNotes), ...body, ...brandLines(kit, divisionId)]
    return { context: lines.join('\n'), initial: true, snapshot }
  }

  const previous = stored ?? (messages ? baselineFromHistory(messages, snapshot) : undefined)
  if (previous) {
    return { context: diffAgentSnapshots(previous, snapshot), initial: false, snapshot }
  }

  // Thread exists, no cached snapshot and messages haven't loaded yet: send connected sources once without roleLines.
  const sourceLines = Object.values(snapshot.sources).flatMap((source) => source.lines)
  if (!sourceLines.length) return { context: '', initial: false, snapshot }
  return {
    context: [`${AGENT_MARK} ${id} · ${AGENT_UPDATE_MARK}`, 'Verbunden mit dieser Karte:', ...sourceLines].join('\n'),
    initial: false,
    snapshot,
  }
}

/**
 * Title of the T3 thread a card starts (the server puts „[Slate]“ in front): the Bereich, then what
 * the thread is about – a taste extraction, the wired notepad or card, else the first line of the message.
 */
export function agentTitle(editor: Editor, id: TLShapeId, board: string, message = '') {
  const sources = agentSources(editor, id)
  const area = areaOf(editor, id)
  const areaShape = area && editor.getShape(area)
  const source = sources.find((entry) => entry.kind === 'notes') ?? sources.find((entry) => (entry.kind === 'generate' || entry.kind === 'prompt') && entry.label !== NODE_DEFS.generate.label)
  const images = sources.reduce((sum, entry) => sum + (entry.kind === 'image' ? entry.images.length : 0), 0)
  const firstLine = message.split('\n').map((line) => line.trim()).find(Boolean) ?? ''
  const topic = /slate-adapt/i.test(message) ? `Adaptieren${images ? ` · ${images} ${images === 1 ? 'Referenz' : 'Referenzen'}` : ''}`
    : /slate-review/i.test(message) ? 'Agency-Review'
    : /slate-taste|extract-taste/i.test(message) ? `UI-Studie${images ? ` · ${images} ${images === 1 ? 'Referenz' : 'Referenzen'}` : ''}`
    : source?.kind === 'notes' ? `Notizblock „${source.label}“`
    : source ? source.label
    : oneLine(firstLine, 60)
  return [areaShape?.type === 'frame' ? areaShape.props.name : '', topic || `Board „${board}“`].filter(Boolean).join(' · ')
}
