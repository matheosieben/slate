import {
  BindingUtil, computed, createShapeId, createShapePropsMigrationIds, createShapePropsMigrationSequence, CubicBezier2d, getIndicesBetween,
  ShapeUtil, SVGContainer, T, Vec, type BindingOnShapeDeleteOptions, type BindingOnShapeIsolateOptions, type BindingOnShapeChangeOptions, type Computed, type Editor,
  type TLBinding, type TLParentId, type TLShape, type TLShapeId, type VecLike,
} from 'tldraw'
import type { PipelineImage } from '../../shared/pipeline'
import { thumbSrc } from '../assets'
import {
  getPort, imageValidator, isNode, NODE_DEFS, normalizePortId, PORT_COLORS, portPoint, SHAPE_PORT, sourceType,
  type Endpoint, type PipelineConnection, type PipelineNode, type PortRef, type PortType,
} from './model'

const connectionType = 'pipeline-connection' as const
type ConnectionBinding = TLBinding<typeof connectionType>

function bindingRef(binding: ConnectionBinding): PortRef {
  return { nodeId: binding.toId, portId: binding.props.portId, direction: binding.props.direction }
}

export function connectionEnds(editor: Editor, id: TLShapeId) {
  const bindings = editor.getBindingsFromShape(id, connectionType)
  const from = bindings.find((binding) => binding.props.direction === 'out')
  const to = bindings.find((binding) => binding.props.direction === 'in')
  return { from, to }
}

export function wireCurve(start: Vec, end: Vec) {
  const distance = end.x - start.x
  const bend = Math.max(32, distance > 0 ? distance / 2.5 : Math.min(-distance + 32, 132))
  return new CubicBezier2d({ start, end, cp1: new Vec(start.x + bend, start.y), cp2: new Vec(end.x - bend, end.y) })
}

/** Page points of both ends; canvas-shape ends attach on the side facing the other end. */
export function connectionPoints(editor: Editor, from?: Endpoint, to?: Endpoint) {
  const rough = (endpoint: Endpoint | undefined) => endpoint && (endpoint.node
    ? portPoint(editor, endpoint) : editor.getShapePageBounds(endpoint.shape)?.center)
  const start = from && portPoint(editor, from, rough(to))
  const end = to && portPoint(editor, to, rough(from))
  return { start, end }
}

export class ConnectionBindingUtil extends BindingUtil<ConnectionBinding> {
  static override type = connectionType
  static override props = { portId: T.string, direction: T.literalEnum('in', 'out'), order: T.number }

  private changedParents = new Set<TLShapeId>()

  override onAfterChangeToShape({ binding, shapeBefore, shapeAfter, reason }: BindingOnShapeChangeOptions<ConnectionBinding>) {
    if (reason === 'ancestry' || shapeBefore.parentId !== shapeAfter.parentId) this.changedParents.add(binding.fromId)
  }

  override onOperationComplete() {
    const pending = this.changedParents
    this.changedParents = new Set()
    for (const id of pending) {
      const shape = this.editor.getShape(id)
      const { from, to } = connectionEnds(this.editor, id)
      if (!shape || !from || !to) continue
      const page = this.editor.getAncestorPageId(from.toId)
      if (!page || page !== this.editor.getAncestorPageId(to.toId)) continue
      const parent = this.editor.findCommonAncestor([from.toId, to.toId]) ?? page
      if (shape.parentId !== parent) this.editor.reparentShapes([id], parent)
    }
  }

  getDefaultProps(): Partial<ConnectionBinding['props']> { return {} }

  override onBeforeDeleteToShape({ binding }: BindingOnShapeDeleteOptions<ConnectionBinding>) {
    this.editor.deleteShape(binding.fromId)
  }

  override onBeforeIsolateToShape({ binding }: BindingOnShapeIsolateOptions<ConnectionBinding>) {
    this.editor.deleteShape(binding.fromId)
  }
}

const versions = createShapePropsMigrationIds(connectionType, { Pick: 1 })

/** v1: wires from a generate card may carry one picked result. */
const migrations = createShapePropsMigrationSequence({
  sequence: [{
    id: versions.Pick,
    up: (props: Omit<PipelineConnection['props'], 'pick'>) => ({ ...props, pick: null }),
    down: ({ pick: _pick, ...props }: PipelineConnection['props']) => props,
  }],
})

const PICK_SIZE = 30

/** Point halfway along the wire, where a picked result shows as a thumbnail. */
function midpoint(curve: CubicBezier2d) {
  return CubicBezier2d.GetAtT(curve, 0.5)
}

export class ConnectionShapeUtil extends ShapeUtil<PipelineConnection> {
  static override type = connectionType
  static override migrations = migrations
  static override props = { dataType: T.literalEnum('text', 'image'), pick: T.nullable(imageValidator) }

  getDefaultProps(): PipelineConnection['props'] { return { dataType: 'text', pick: null } }
  override canResize() { return false }
  override hideRotateHandle() { return true }
  override hideSelectionBoundsFg() { return true }
  override hideSelectionBoundsBg() { return true }

  getGeometry(shape: PipelineConnection) {
    const { from, to } = connectionEnds(this.editor, shape.id)
    const { start, end } = connectionPoints(this.editor,
      from && getPort(this.editor, bindingRef(from)), to && getPort(this.editor, bindingRef(to)))
    const local = (point: Vec | undefined, fallback: VecLike) =>
      point ? this.editor.getPointInShapeSpace(shape, point) : Vec.From(fallback)
    return wireCurve(local(start, { x: 0, y: 0 }), local(end, { x: 1, y: 1 }))
  }

  component(shape: PipelineConnection) {
    const curve = this.getGeometry(shape)
    const color = PORT_COLORS[shape.props.dataType]
    return <SVGContainer>
      <path d={curve.getSvgPathData()} fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" />
      {shape.props.pick && <PickThumb image={shape.props.pick} at={midpoint(curve)} color={color} clip={`${shape.id}-pick`} />}
    </SVGContainer>
  }

  getIndicatorPath(shape: PipelineConnection) {
    return new Path2D(this.getGeometry(shape).getSvgPathData())
  }

  override toSvg(shape: PipelineConnection) {
    const curve = this.getGeometry(shape)
    const color = PORT_COLORS[shape.props.dataType]
    return <g>
      <path d={curve.getSvgPathData()} fill="none" stroke={color} strokeWidth={2} />
      {shape.props.pick && <PickThumb image={shape.props.pick} at={midpoint(curve)} color={color} clip={`${shape.id}-pick-svg`} />}
    </g>
  }
}

/** The one result a wire carries, drawn as a small rounded thumbnail on the wire. */
function PickThumb({ image, at, color, clip }: { image: PipelineImage; at: VecLike; color: string; clip: string }) {
  const x = at.x - PICK_SIZE / 2
  const y = at.y - PICK_SIZE / 2
  return <g>
    <clipPath id={clip}><rect x={x} y={y} width={PICK_SIZE} height={PICK_SIZE} rx={7} /></clipPath>
    <rect x={x - 2} y={y - 2} width={PICK_SIZE + 4} height={PICK_SIZE + 4} rx={9} fill={color} />
    <image href={thumbSrc(image.src, PICK_SIZE)} x={x} y={y} width={PICK_SIZE} height={PICK_SIZE} preserveAspectRatio="xMidYMid slice" clipPath={`url(#${clip})`} />
  </g>
}

export type Edge = { id: TLShapeId; from: PortRef; to: PortRef; type: PortType; order: number; pick: PipelineImage | null }

function computeEdges(editor: Editor, connections: { get(): TLShape[] }): Edge[] {
  const onPage = editor.getCurrentPageShapeIds()
  return connections.get().flatMap((shape) => {
    if (shape.type !== connectionType || !onPage.has(shape.id)) return []
    const { from, to } = connectionEnds(editor, shape.id)
    if (!from || !to) return []
    const target = editor.getShape(to.toId)
    const toRef = bindingRef(to)
    if (isNode(target)) toRef.portId = normalizePortId(target.props.kind, toRef.portId)
    return [{ id: shape.id, from: bindingRef(from), to: toRef, type: shape.props.dataType, order: to.props.order, pick: shape.props.pick }]
  }).sort((a, b) => a.id.localeCompare(b.id))
}

const samePort = (a: PortRef, b: PortRef) => a.nodeId === b.nodeId && a.portId === b.portId && a.direction === b.direction
function sameEdges(a: Edge[], b: Edge[]) {
  return a.length === b.length && a.every((edge, i) => {
    const other = b[i]
    return edge.id === other.id && edge.type === other.type && edge.order === other.order && edge.pick === other.pick &&
      samePort(edge.from, other.from) && samePort(edge.to, other.to)
  })
}

const edgeCache = new WeakMap<Editor, Computed<Edge[]>>()

/**
 * All wires of the current page. Cached per editor and only recomputed when connection shapes,
 * bindings or wired cards change – and it keeps its identity while the wiring is the same, so
 * the many card views that derive from it do not re-render while anything else on the board
 * moves. Treat the result as read-only.
 */
export function getEdges(editor: Editor): Edge[] {
  let edges = edgeCache.get(editor)
  if (!edges) {
    const connections = editor.store.query.records('shape', () => ({ type: { eq: connectionType } }))
    edges = computed('pipeline edges', () => computeEdges(editor, connections), { isEqual: sameEdges })
    edgeCache.set(editor, edges)
  }
  return edges.get()
}

/** Incoming edges of a node, in connection order. */
export function incomingEdges(editor: Editor, id: TLShapeId) {
  return getEdges(editor).filter((edge) => edge.to.nodeId === id).sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
}

/** Outgoing edges of a node. */
export function outgoingEdges(editor: Editor, id: TLShapeId) {
  return getEdges(editor).filter((edge) => edge.from.nodeId === id)
}

/** Picked results of a node that feed other cards: image src → ids of the cards. */
export function followersBySource(editor: Editor, id: TLShapeId) {
  const followers = new Map<string, TLShapeId[]>()
  for (const edge of getEdges(editor)) {
    if (edge.from.nodeId !== id || !edge.pick) continue
    followers.set(edge.pick.src, [...followers.get(edge.pick.src) ?? [], edge.to.nodeId])
  }
  return followers
}

function wouldCycle(edges: Edge[], from: TLShapeId, to: TLShapeId) {
  const visited = new Set<TLShapeId>()
  const pending = [to]
  while (pending.length) {
    const id = pending.pop()!
    if (id === from) return true
    if (visited.has(id)) continue
    visited.add(id)
    for (const edge of edges) if (edge.from.nodeId === id) pending.push(edge.to.nodeId)
  }
  return false
}

/** Output ports of a node, or the implicit output of a canvas source shape. */
function outputsOf(editor: Editor, from: TLShape, fromPort?: string) {
  if (isNode(from)) return NODE_DEFS[from.props.kind].ports.filter((p) => p.direction === 'out' && (!fromPort || p.id === fromPort))
  const type = sourceType(editor, from)
  return type ? [{ id: SHAPE_PORT, type }] : []
}

/**
 * Connects a node or canvas source (image, text, note) to a node input. Returns the connection id.
 * `pick` makes a wire from a generate card carry only that one result.
 */
export function connectNodes(
  editor: Editor, from: TLShape, to: PipelineNode, fromPort?: string, toPort?: string, pick: PipelineImage | null = null,
) {
  if (from.id === to.id) throw new Error('Ein Knoten kann nicht mit sich selbst verbunden werden.')
  const outputs = outputsOf(editor, from, fromPort)
  if (!outputs.length) throw new Error('Nur Bilder, Texte, Notizen und Knoten lassen sich verbinden.')
  const wanted = toPort && normalizePortId(to.props.kind, toPort)
  const inputs = NODE_DEFS[to.props.kind].ports.filter((p) => p.direction === 'in' && (!wanted || p.id === wanted))
  const edges = getEdges(editor)
  const incoming = edges.filter((edge) => edge.to.nodeId === to.id)
  const existing = incoming.find((edge) => edge.from.nodeId === from.id &&
    outputs.some((port) => port.id === edge.from.portId) && inputs.some((port) => port.id === edge.to.portId))
  if (existing && existing.pick?.src === pick?.src) return existing.id
  for (const output of outputs) {
    for (const input of inputs) {
      if (output.type !== input.type) continue
      const atPort = incoming.filter((edge) => edge.to.portId === input.id)
      if (!input.multiple && atPort.length) continue
      if (wouldCycle(edges, from.id, to.id)) throw new Error('Diese Verbindung würde einen Kreis erzeugen.')
      const id = createShapeId()
      const parentId = editor.findCommonAncestor([from, to]) ?? editor.getCurrentPageId()
      const order = Math.max(0, ...atPort.map((edge) => edge.order + 1))
      editor.run(() => {
        editor.createShape({ id, parentId, type: connectionType, props: { dataType: output.type, pick: isNode(from) ? pick : null } })
        editor.createBindings([
          { fromId: id, toId: from.id, type: connectionType, props: { direction: 'out', portId: output.id, order: 0 } },
          { fromId: id, toId: to.id, type: connectionType, props: { direction: 'in', portId: input.id, order } },
        ])
      })
      return id
    }
  }
  const kind = outputs[0].type === 'image' ? 'Bilder' : 'Texte'
  throw new Error(`${NODE_DEFS[to.props.kind].label} hat keinen freien Eingang für ${kind}.`)
}

export function keepConnectionsAtBottom(editor: Editor) {
  const changedParents = new Set<TLParentId>()
  const stopCreate = editor.sideEffects.registerAfterCreateHandler('shape', (shape, source) => {
    if (source === 'user') changedParents.add(shape.parentId)
  })
  const stopChange = editor.sideEffects.registerAfterChangeHandler('shape', (old, shape, source) => {
    if (source === 'user' && (old.parentId !== shape.parentId || old.index !== shape.index)) changedParents.add(shape.parentId)
  })
  const stopComplete = editor.sideEffects.registerOperationCompleteHandler(() => {
    const parents = [...changedParents]
    changedParents.clear()
    for (const parent of parents) {
      const children = editor.getSortedChildIdsForParent(parent).map((id) => editor.getShape(id))
      const firstShape = children.find((shape) => shape && shape.type !== connectionType)
      if (!firstShape) continue
      const misplaced = children.filter((shape) => shape?.type === connectionType && shape.index > firstShape.index)
      if (!misplaced.length) continue
      const prior = children[children.indexOf(firstShape) - 1]
      const indexes = getIndicesBetween(prior?.index, firstShape.index, misplaced.length)
      editor.updateShapes(misplaced.map((shape, i) => ({ id: shape!.id, type: connectionType, index: indexes[i] })))
    }
  })
  return () => { stopCreate(); stopChange(); stopComplete() }
}
