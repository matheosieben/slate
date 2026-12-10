import { atom, Box, StateNode, Vec, type Editor, type TLPointerEventInfo, type TLShape, type TLShapeId } from 'tldraw'
import { connectNodes } from './connections'
import { getPort, isNode, NODE_DEFS, portPoint, SHAPE_PORT, sourceType, type PipelineNode, type PortRef, type PortType } from './model'

/** `group`: several selected canvas sources wired at once (the handle under a multi-selection); `from` is one of them. */
type PointerState = {
  drag?: { from: PortRef; point: Vec; target?: PortRef; group?: TLShapeId[] }
  picker?: { from: PortRef; point: Vec; group?: TLShapeId[] }
  error?: string
}

/** Wires every source of `group` into `node` (same input as the lead wire); reports what failed. */
export function connectGroup(editor: Editor, group: TLShapeId[], node: PipelineNode, toPort?: string) {
  const errors: string[] = []
  let connected = 0
  editor.run(() => {
    for (const id of group) {
      const shape = editor.getShape(id)
      if (!shape) continue
      try {
        connectNodes(editor, shape, node, SHAPE_PORT, toPort)
        connected++
      } catch (error) {
        errors.push(error instanceof Error ? error.message : String(error))
      }
    }
  })
  if (errors.length) throw new Error(`${connected} von ${group.length} verbunden – ${errors[0]}`)
}

/** Page bounds around the shapes of a group. */
export function groupBounds(editor: Editor, group: TLShapeId[]) {
  const boxes = group.flatMap((id) => editor.getShapePageBounds(id) ?? [])
  return boxes.length ? Box.Common(boxes) : undefined
}

const pointers = new WeakMap<Editor, ReturnType<typeof newPointer>>()
const newPointer = () => atom<PointerState>('slate pipeline pointer', {})

export function pipelinePointer(editor: Editor) {
  let state = pointers.get(editor)
  if (!state) {
    state = newPointer()
    pointers.set(editor, state)
  }
  return state
}

/** The first port of `shape` that can take the other end of a wire of `type` starting at `from`. */
function portOn(editor: Editor, shape: TLShape, from: PortRef, type: PortType): PortRef | undefined {
  if (shape.id === from.nodeId || shape.isLocked) return
  const direction = from.direction === 'out' ? 'in' : 'out'
  if (isNode(shape)) {
    const port = NODE_DEFS[shape.props.kind].ports.find((p) => p.direction === direction && p.type === type)
    return port && { nodeId: shape.id, portId: port.id, direction }
  }
  // Plain canvas images and texts are sources only: they can be dragged onto from an input.
  if (direction === 'out' && sourceType(editor, shape) === type) return { nodeId: shape.id, portId: SHAPE_PORT, direction }
}

function shapeAt(editor: Editor, point: Vec, from: PortRef) {
  return editor.getShapeAtPoint(point, {
    hitInside: true,
    filter: (shape) => shape.type !== 'frame' && shape.type !== 'pipeline-connection' && shape.id !== from.nodeId,
  })
}

/**
 * Where a wire dragged from `from` would connect at `point`: a nearby port, else any compatible
 * slot of the card or canvas shape under the pointer.
 */
export function wireTarget(editor: Editor, from: PortRef, point: Vec): PortRef | undefined {
  const origin = getPort(editor, from)
  if (!origin) return
  const type = origin.port.type
  let closest: PortRef | undefined
  let radius = 16 / editor.getZoomLevel()
  for (const shape of editor.getCurrentPageShapes()) {
    if (!isNode(shape) || shape.id === from.nodeId || shape.isLocked) continue
    for (const port of NODE_DEFS[shape.props.kind].ports) {
      if (port.direction === from.direction || port.type !== type) continue
      const distance = Vec.Dist(point, portPoint(editor, { shape, node: shape, port }))
      if (distance >= radius) continue
      radius = distance
      closest = { nodeId: shape.id, direction: port.direction, portId: port.id }
    }
  }
  if (closest) return closest
  const hit = shapeAt(editor, point, from)
  return hit && portOn(editor, hit, from, type)
}

export class PointingPort extends StateNode {
  static override id = 'pointing_port'
  private from?: PortRef
  private group?: TLShapeId[]
  private start?: Vec

  override onEnter(info: PortRef & { group?: TLShapeId[] }) {
    this.from = { nodeId: info.nodeId, portId: info.portId, direction: info.direction }
    this.group = info.direction === 'out' && info.group && info.group.length > 1 ? info.group : undefined
    this.start = this.editor.inputs.getCurrentPagePoint().clone()
    pipelinePointer(this.editor).set({})
  }

  override onPointerMove() {
    if (!this.from || !this.start) return
    const point = this.editor.inputs.getCurrentPagePoint().clone()
    if (Vec.Dist(point, this.start) * this.editor.getZoomLevel() < 5) return
    const target = wireTarget(this.editor, this.from, point)
    const hinted = target && !isNode(this.editor.getShape(target.nodeId)) ? [target.nodeId] : []
    this.editor.setHintingShapes(hinted)
    pipelinePointer(this.editor).set({ drag: { from: this.from, point, target, group: this.group } })
  }

  override onPointerUp(info: TLPointerEventInfo) {
    const from = this.from
    const group = this.group
    const state = pipelinePointer(this.editor)
    const hadDrag = state.get().drag
    this.parent.transition('idle', info)
    if (!from) return
    const origin = getPort(this.editor, from)
    if (!origin) return
    const point = this.editor.inputs.getCurrentPagePoint().clone()
    if (!hadDrag) {
      const bounds = origin.node ? undefined : group ? groupBounds(this.editor, group) : this.editor.getShapePageBounds(origin.shape)
      const at = bounds ? new Vec(bounds.maxX + 40, bounds.midY) : point.add({ x: from.direction === 'out' ? 28 : -28, y: 0 })
      state.set({ picker: { from, point: at, group } })
      return
    }
    const target = wireTarget(this.editor, from, point)
    const other = target && getPort(this.editor, target)
    if (other) {
      const [output, input] = from.direction === 'out' ? [origin, other] : [other, origin]
      try {
        if (!input.node) throw new Error('Verbindungen enden immer an einer Karte.')
        this.editor.markHistoryStoppingPoint('Verbinden')
        if (group) connectGroup(this.editor, group, input.node, input.port.id)
        else connectNodes(this.editor, output.shape, input.node, output.port.id, input.port.id)
      } catch (error) {
        state.set({ error: error instanceof Error ? error.message : String(error) })
      }
      return
    }
    const hit = shapeAt(this.editor, point, from)
    if (!hit) return state.set({ picker: { from, point } })
    const kind = origin.port.type === 'image' ? 'Bilder' : 'Texte'
    state.set({ error: isNode(hit)
      ? `„${NODE_DEFS[hit.props.kind].label}“ hat keinen passenden Anschluss für ${kind}.`
      : `Hier lassen sich nur ${kind} verbinden.` })
  }

  override onExit() {
    this.editor.setHintingShapes([])
    const state = pipelinePointer(this.editor)
    if (state.get().drag) state.set({ ...state.get(), drag: undefined })
  }

  override onCancel() { this.parent.transition('idle') }
  override onInterrupt() { this.parent.transition('idle') }
}
