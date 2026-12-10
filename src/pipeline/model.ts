// Architecture adapted from the tldraw image-pipeline starter kit. See LICENSE.md.
import { agentChoice, agentModel, type AgentChoice } from '../../shared/agents'
import { preferredAgent } from '../agent/preference'
import {
  createShapeId, renderPlaintextFromRichText, T, Vec,
  type Editor, type TLParentId, type TLRichText, type TLShape, type TLShapeId, type VecLike,
} from 'tldraw'
import { isAssetUrl, isRefRole, type Aspect, type BriefingMode, type GenerateSession, type ImageCount, type OutputMode, type PipelineImage, type RefRole } from '../../shared/pipeline'

/**
 * `combine`, `load-image` and `preview` are legacy kinds: still rendered and run, no longer offered.
 * `agent` is the Claude card: a T3 chat next to the cards wired into it (nothing to run).
 * `notes` is the Notizblock card: the board's notepad (src/notes) – its texts and images feed wires.
 */
export const NODE_KINDS = ['prompt', 'combine', 'load-image', 'generate', 'preview', 'agent', 'notes', 'effect'] as const
export const MENU_KINDS = ['generate', 'effect', 'prompt', 'agent', 'notes'] as const satisfies readonly NodeKind[]
export type NodeKind = typeof NODE_KINDS[number]
export type PortType = 'text' | 'image'
export type Port = { id: string; label: string; type: PortType; direction: 'in' | 'out'; y: number; multiple?: boolean }

/** Port id of a plain canvas shape (image, text, note) used as a pipeline source. */
export const SHAPE_PORT = 'shape'

const port = (id: string, label: string, type: PortType, direction: Port['direction'], y: number, multiple = false): Port =>
  ({ id, label, type, direction, y, multiple })

export const ASPECT_LABELS: Record<Aspect, string> = { square: 'Quadrat 1:1', landscape: 'Quer 3:2', portrait: 'Hoch 2:3' }

/**
 * Generate-node layout in page units; `pipeline.css` positions the card's parts with the same
 * numbers. Results add a grid below the base height.
 */
export const GENERATE_LAYOUT = {
  w: 320, base: 384, baseSvg: 384, inner: 288, promptY: 58, refsY: 166, cell: 140, gap: 8, resultsHeader: 32, refine: 40, pad: 16,
}

export const generateBase = (mode: OutputMode) => mode === 'svg' ? GENERATE_LAYOUT.baseSvg : GENERATE_LAYOUT.base

const assetUrl = T.string.refine((value) => {
  if (!isAssetUrl(value)) throw new Error('Expected a local asset URL')
  return value
})
export const imageValidator = T.object({ src: assetUrl, w: T.positiveNumber, h: T.positiveNumber, label: T.string.optional() })

export const NODE_DEFS = {
  generate: { label: 'Bild generieren', w: GENERATE_LAYOUT.w, h: GENERATE_LAYOUT.base, ports: [
    port('prompt', 'Prompt', 'text', 'in', GENERATE_LAYOUT.promptY, true),
    port('refs', 'Referenzen', 'image', 'in', GENERATE_LAYOUT.refsY, true),
    port('images', 'Ergebnisse', 'image', 'out', 20),
  ] },
  prompt: { label: 'Prompt', w: 280, h: 164, ports: [port('text', 'Text', 'text', 'out', 20)] },
  combine: { label: 'Prompts kombinieren', w: 260, h: 96, ports: [
    port('text', 'Texte', 'text', 'in', 58, true), port('text', 'Text', 'text', 'out', 20),
  ] },
  'load-image': { label: 'Bild laden', w: 260, h: 236, ports: [port('image', 'Bild', 'image', 'out', 20)] },
  preview: { label: 'Vorschau', w: 340, h: 340, ports: [port('images', 'Bilder', 'image', 'in', 20, true)] },
  agent: { label: 'Agent-Karte', w: 360, h: 480, ports: [
    port('context', 'Karten & Bilder', 'image', 'in', 20, true),
    port('notes', 'Texte', 'text', 'in', 52, true),
  ] },
  notes: { label: 'Notizblock', w: 320, h: 420, ports: [
    port('text', 'Notizen', 'text', 'out', 20), port('images', 'Bilder', 'image', 'out', 52),
  ] },
  effect: { label: 'Effekt-Studio', w: 340, h: 520, ports: [
    port('image', 'Bild', 'image', 'in', 20),
    port('images', 'Ergebnis', 'image', 'out', 20),
  ] },
} satisfies Record<NodeKind, { label: string; w: number; h: number; ports: Port[] }>

/** One finished generation, newest first in `runs`. */
export type NodeRun = {
  id: string; prompt: string; images: PipelineImage[]; mode: OutputMode; at: number; transparent?: boolean
  upstreamRuns?: Record<string, { id: string; at: number }>
  /** Model and effort of the run, and what the agent sent to the image tool (PNG) or noted (SVG). */
  agent?: AgentChoice; brief?: string[]
}
export const MAX_RUNS = 12

/**
 * Generate cards: „Erst besprechen“ sent the card's idea, references and settings to this T3 thread.
 * Claude cards: the T3 thread the card shows.
 */
export type NodeBriefing = { thread: string; at: number }

/** Smallest size of a Claude card (it can be resized). */
export const AGENT_MIN = { w: 280, h: 300 }
/** Smallest size of a Notizblock card (it can be resized). */
export const NOTES_MIN = { w: 240, h: 200 }
/** Cards the user sizes freely (the others follow their kind and results). */
export const RESIZABLE_KINDS: readonly NodeKind[] = ['agent', 'notes']
export const minSize = (kind: NodeKind) => kind === 'notes' ? NOTES_MIN : AGENT_MIN

export type NodeProps = {
  w: number; h: number; kind: NodeKind; prompt: string; aspect: Aspect; count: ImageCount; images: PipelineImage[]
  /** Generate only: output type, brand division id, preset id and palette id ('' = none), run history. */
  mode: OutputMode; division: string; preset: string; palette: string; runs: NodeRun[]
  /** Generate only (PNG): run both GPT Image and Nano Banana 3 in parallel on the same brief. */
  compare: boolean
  /** Generate only: cut-out result (PNG with alpha / SVG without background). */
  transparent: boolean
  /** Generate: an open briefing in a T3 thread, cleared when the card runs. Claude card: its thread. */
  briefing: NodeBriefing | null
  /** Generate only: the card's own model + effort per output (else DEFAULT_GENERATE_AGENTS). */
  agents: Partial<Record<OutputMode, AgentChoice>>
  /** Generate only (PNG): art-director prompt enrichment (`enhance`) or direct faithful handoff (`direct`). */
  briefingMode: BriefingMode
  /** Generate only: continue the agent session of the last run (follow-ups like „Adler schlanker“). */
  memory: boolean
  /** Generate only (PNG & SVG): inspect rendered results and refine once if they miss the craft bar. */
  selfCheck: boolean
  /** Generate only: the session the next run continues while `memory` is on. */
  session: GenerateSession | null
}

declare module '@tldraw/tlschema' {
  interface TLGlobalShapePropsMap {
    'pipeline-node': NodeProps
    /** `pick`: a wire from a generate card carries only this one result instead of all shown ones. */
    'pipeline-connection': { dataType: PortType; pick: PipelineImage | null }
  }
  interface TLGlobalBindingPropsMap {
    'pipeline-connection': { direction: Port['direction']; portId: string; order: number }
  }
}

export type PipelineNode = TLShape<'pipeline-node'>
export type PipelineConnection = TLShape<'pipeline-connection'>
export type PortRef = { nodeId: TLShapeId; portId: string; direction: Port['direction'] }
export const PORT_COLORS: Record<PortType, string> = { text: '#14AE5C', image: '#9747FF' }

export function nodeProps(kind: NodeKind): NodeProps {
  const { w, h } = NODE_DEFS[kind]
  return {
    w, h, kind, prompt: '', aspect: 'square', count: 1, images: [], mode: 'image', division: '', preset: '', palette: '', runs: [],
    compare: false, transparent: false, briefing: null, agents: {}, briefingMode: 'enhance', memory: true, selfCheck: true, session: null,
  }
}

/** Explicit reference roles stored in `node.meta.refRoles` (keyed by edge id or source node id). */
export function refRolesOf(node: PipelineNode): Record<string, RefRole> {
  const raw = node.meta?.refRoles
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out: Record<string, RefRole> = {}
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (isRefRole(val) && val !== 'auto') out[key] = val
  }
  return out
}

/** Size of the result grid for a run: one large image, or two columns. */
export function resultGrid(images: PipelineImage[]) {
  const { inner, cell, gap } = GENERATE_LAYOUT
  if (!images.length) return { w: 0, h: 0, cellW: 0, cellH: 0 }
  const ratio = Math.min(1.5, Math.max(0.5, images[0].h / images[0].w))
  if (images.length === 1) return { w: inner, h: Math.round(inner * Math.min(ratio, 1.25)), cellW: inner, cellH: Math.round(inner * Math.min(ratio, 1.25)) }
  const cellH = Math.round(cell * ratio)
  const rows = Math.ceil(images.length / 2)
  return { w: inner, h: rows * cellH + (rows - 1) * gap, cellW: cell, cellH }
}

/** Index of the run whose images the node currently outputs (the one the card shows). */
export function shownRunIndex(props: Pick<NodeProps, 'runs' | 'images'>) {
  const src = props.images[0]?.src
  return Math.max(0, props.runs.findIndex((run) => run.images[0]?.src === src))
}

/** Current card size; generate nodes grow when they show results, Claude and Notizblock cards keep their own size. */
export function nodeSize(props: Pick<NodeProps, 'kind' | 'runs' | 'images'> & Partial<Pick<NodeProps, 'w' | 'h' | 'mode'>>, runIndex = shownRunIndex(props)) {
  const def = NODE_DEFS[props.kind]
  if (RESIZABLE_KINDS.includes(props.kind)) {
    const min = minSize(props.kind)
    return { w: Math.max(min.w, Math.round(props.w ?? def.w)), h: Math.max(min.h, Math.round(props.h ?? def.h)) }
  }
  if (props.kind !== 'generate') return { w: def.w, h: def.h }
  const base = generateBase(props.mode ?? 'image')
  const run = props.runs[runIndex] ?? props.runs[0]
  const { resultsHeader, refine, pad } = GENERATE_LAYOUT
  return { w: def.w, h: base + (run?.images.length ? resultsHeader + resultGrid(run.images).h + refine + pad : 0) }
}

export function createNode(
  editor: Editor,
  kind: NodeKind,
  position: { x: number; y: number; parentId?: TLParentId },
  { agent, project, divisionMeta, ...options }: { agent?: AgentChoice; project?: string; divisionMeta?: string } & Partial<Pick<NodeProps, 'prompt' | 'aspect' | 'count' | 'mode' | 'division' | 'preset' | 'palette' | 'compare' | 'transparent' | 'agents' | 'briefingMode' | 'memory' | 'selfCheck' | 'briefing'>> = {},
) {
  const id = createShapeId()
  const meta = kind === 'agent'
    ? { agent: agent ?? preferredAgent(), ...(project ? { project } : {}), ...(divisionMeta ? { division: divisionMeta } : {}) }
    : undefined
  editor.createShape({ id, type: 'pipeline-node', ...position, meta, props: { ...nodeProps(kind), ...options } })
  return id
}

export function nodeLabel(node: PipelineNode) {
  return node.props.kind === 'agent' ? agentModel(agentChoice(node.meta.agent).model)?.name ?? 'Agent' : NODE_DEFS[node.props.kind].label
}

export const isNode = (shape: TLShape | undefined): shape is PipelineNode => shape?.type === 'pipeline-node'
export const isAgent = (shape: TLShape | undefined): shape is PipelineNode => isNode(shape) && shape.props.kind === 'agent'

/** Older boards used five numbered reference ports. */
export function normalizePortId(kind: NodeKind, portId: string) {
  return kind === 'generate' && /^ref-\d+$/.test(portId) ? 'refs' : portId
}

/** What a plain canvas shape can feed into a pipeline: images as references, texts as prompts. */
export function sourceType(editor: Editor, shape: TLShape | undefined): PortType | undefined {
  if (!shape || shape.type === 'pipeline-node' || shape.type === 'pipeline-connection') return
  if (shape.type === 'image') {
    const asset = shape.props.assetId ? editor.getAsset(shape.props.assetId) : undefined
    return asset?.type === 'image' && isAssetUrl(asset.props.src) ? 'image' : undefined
  }
  if (shape.type === 'text' || shape.type === 'note') return 'text'
  if (shape.type === 'geo' && shapeText(editor, shape)) return 'text'
}

export function shapeText(editor: Editor, shape: TLShape) {
  const richText = (shape.props as { richText?: TLRichText }).richText
  return richText ? renderPlaintextFromRichText(editor, richText).trim() : ''
}

/** The value a canvas source shape contributes right now. */
export function sourceValue(editor: Editor, shape: TLShape): string | PipelineImage[] | undefined {
  const type = sourceType(editor, shape)
  if (type === 'text') return shapeText(editor, shape)
  if (type === 'image' && shape.type === 'image' && shape.props.assetId) {
    const asset = editor.getAsset(shape.props.assetId)
    if (asset?.type === 'image' && asset.props.src) return [{ src: asset.props.src, w: asset.props.w, h: asset.props.h }]
  }
}

export type Endpoint = { shape: TLShape; port: Port; node?: PipelineNode }

/** Resolves a port reference on a node, or the single output of a canvas source shape. */
export function getPort(editor: Editor, ref: PortRef): Endpoint | undefined {
  const shape = editor.getShape(ref.nodeId)
  if (!shape) return
  if (isNode(shape)) {
    const id = normalizePortId(shape.props.kind, ref.portId)
    const found = NODE_DEFS[shape.props.kind].ports.find((p) => p.direction === ref.direction && p.id === id)
    return found && { shape, node: shape, port: found }
  }
  const type = ref.portId === SHAPE_PORT && ref.direction === 'out' ? sourceType(editor, shape) : undefined
  return type && { shape, port: { id: SHAPE_PORT, label: type === 'image' ? 'Bild' : 'Text', type, direction: 'out', y: 0 } }
}

/** Page point of a port; canvas shapes attach on the side facing `toward`. */
export function portPoint(editor: Editor, endpoint: Endpoint, toward?: VecLike) {
  const { shape, port, node } = endpoint
  if (node) {
    // Resizable cards (Notizblock) keep their outputs on their right edge.
    const w = RESIZABLE_KINDS.includes(node.props.kind) ? node.props.w : NODE_DEFS[node.props.kind].w
    return editor.getShapePageTransform(node).applyToPoint({ x: port.direction === 'out' ? w : 0, y: port.y })
  }
  const bounds = editor.getShapePageBounds(shape)
  if (!bounds) return new Vec(shape.x, shape.y)
  return new Vec(toward && toward.x < bounds.midX ? bounds.minX : bounds.maxX, bounds.midY)
}
