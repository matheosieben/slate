import { lazy, Suspense, useEffect, useRef } from 'react'
import {
  defaultHandleExternalFileContent, useEditor, useToasts, useTranslation, useValue, Vec, type Editor, type TLShapeId, type VecLike,
} from 'tldraw'
import { Icon, type IconName } from '../ui/Icon'
import { connectNodes, wireCurve } from './connections'
import {
  createNode, getPort, isNode, MENU_KINDS, NODE_DEFS, PORT_COLORS, portPoint, SHAPE_PORT, sourceType,
  type Endpoint, type NodeKind, type PortRef,
} from './model'
import { lightbox } from './lightboxState'
import { connectGroup, pipelinePointer } from './PointingPort'
import { uploadReferences } from './results'
import { usePipelineBoard } from './boardContext'

const Lightbox = lazy(() => import('./Lightbox').then((module) => ({ default: module.Lightbox })))

type Choice = { label: string; icon: IconName; hint?: string; run: () => void | Promise<void> }

const KIND_ICON: Partial<Record<NodeKind, IconName>> = { generate: 'sparkles', effect: 'sliders', prompt: 'prompt', agent: 'chat', notes: 'notepad' }

/** Creates a card whose matching port sits at `point` and wires it to `origin`. */
function createConnected(editor: Editor, origin: Endpoint, from: PortRef, kind: NodeKind, point: VecLike, group?: TLShapeId[]) {
  const port = NODE_DEFS[kind].ports.find((p) => p.direction !== from.direction && p.type === origin.port.type)
  if (!port) return
  const x = point.x - (port.direction === 'out' ? NODE_DEFS[kind].w : 0)
  editor.markHistoryStoppingPoint('Karte verbinden')
  editor.run(() => {
    const id = createNode(editor, kind, { x, y: point.y - port.y })
    const node = editor.getShape(id)
    if (!isNode(node)) return
    try {
      if (from.direction === 'out' && group) connectGroup(editor, group, node, port.id)
      else if (from.direction === 'out') connectNodes(editor, origin.shape, node, origin.port.id, port.id)
      else if (origin.node) connectNodes(editor, node, origin.node, port.id, origin.port.id)
      editor.select(id)
    } catch (error) {
      editor.deleteShape(id)
      throw error
    }
  })
}

function WireOverlay() {
  const editor = useEditor()
  const board = usePipelineBoard()
  const pointer = pipelinePointer(editor)
  const state = useValue('pipeline picker and drag', () => pointer.get(), [pointer])
  const menu = useRef<HTMLDivElement>(null)
  const file = useRef<HTMLInputElement>(null)
  // Follow the camera only while a wire or the picker is open – otherwise panning would re-render this.
  const active = !!(state.drag ?? state.picker)
  const camera = useValue('pipeline picker camera', () => active ? editor.getCamera() : undefined, [editor, active])
  const viewport = useValue('pipeline picker viewport', () => active ? editor.getViewportScreenBounds() : undefined, [editor, active])

  useEffect(() => {
    if (!state.picker && !state.error) return
    menu.current?.querySelector('button')?.focus()
    function outside(event: PointerEvent) {
      if (event.target instanceof Node && !menu.current?.contains(event.target)) pointer.set({})
    }
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') pointer.set({})
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    const timeout = state.error ? setTimeout(() => pointer.set({}), 4000) : undefined
    return () => {
      clearTimeout(timeout)
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [pointer, state.error, state.picker])

  const endpoint = state.drag ?? state.picker
  const origin = endpoint && getPort(editor, endpoint.from)
  if (state.error) return <div className="pipeline-toast" role="alert">{state.error}</div>
  if (!endpoint || !origin || !camera || !viewport) return null

  const target = state.drag?.target && getPort(editor, state.drag.target)
  const ownPage = portPoint(editor, origin, target ? editor.getShapePageBounds(target.shape)?.center : endpoint.point)
  const own = editor.pageToViewport(ownPage)
  const end = editor.pageToViewport(target ? portPoint(editor, target, ownPage) : endpoint.point)
  const [a, b] = endpoint.from.direction === 'out' ? [own, end] : [end, own]
  // A multi-selection pulls one thread from every source; the lead one is drawn below.
  const followers = (endpoint.group ?? []).flatMap((id) => {
    if (id === endpoint.from.nodeId) return []
    const source = getPort(editor, { nodeId: id, portId: SHAPE_PORT, direction: 'out' })
    if (!source) return []
    const start = editor.pageToViewport(portPoint(editor, source, target ? editor.getShapePageBounds(target.shape)?.center : endpoint.point))
    return [wireCurve(start, end).getSvgPathData()]
  })
  const point = editor.pageToViewport(endpoint.point)
  const picker = state.picker

  const choices: Choice[] = []
  if (picker) {
    for (const kind of MENU_KINDS) {
      const fits = NODE_DEFS[kind].ports.some((p) => p.direction !== picker.from.direction && p.type === origin.port.type)
      if (!fits) continue
      const label = kind === 'generate' && picker.from.direction === 'out'
        ? (origin.port.type === 'image' ? `Bild generieren – als ${picker.group ? 'Referenzen' : 'Referenz'}` : 'Bild generieren – als Prompt')
        : kind === 'agent' ? 'Besprechen' : NODE_DEFS[kind].label
      choices.push({ label, icon: KIND_ICON[kind] ?? 'plus', run: () => createConnected(editor, origin, picker.from, kind, picker.point, picker.group) })
    }
    if (picker.from.direction === 'in' && origin.port.type === 'image' && origin.node) {
      choices.unshift({ label: 'Bild hochladen …', icon: 'upload', run: () => file.current?.click() })
    }
  }

  return <>
    <svg className="pipeline-wire-drag" aria-hidden="true">
      {followers.map((d, i) => <path key={i} d={d} fill="none" stroke={PORT_COLORS[origin.port.type]} opacity={0.7}
        strokeWidth={Math.max(1.5, 2 * camera.z)} strokeDasharray={target ? undefined : '6 5'} strokeLinecap="round" />)}
      <path d={wireCurve(a, b).getSvgPathData()} fill="none" stroke={PORT_COLORS[origin.port.type]}
        strokeWidth={Math.max(1.5, 2 * camera.z)} strokeDasharray={target ? undefined : '6 5'} strokeLinecap="round" />
      {!target && <circle cx={end.x} cy={end.y} r={4} fill={PORT_COLORS[origin.port.type]} />}
    </svg>
    {picker && <div ref={menu} className="pipeline-picker" role="menu" aria-label="Verbinden mit"
      style={{ left: Math.max(8, Math.min(point.x, viewport.w - 236)), top: Math.max(8, Math.min(point.y, viewport.h - 140)) }}>
      <p className="pipeline-picker-title">{picker.group ? `${picker.group.length} ${origin.port.type === 'image' ? 'Bilder' : 'Texte'}` : origin.port.type === 'image' ? 'Bild' : 'Text'} verbinden mit</p>
      {choices.map((choice) => <button key={choice.label} type="button" role="menuitem" onClick={() => {
        void (async () => {
          try {
            await choice.run()
            if (choice.icon !== 'upload') pointer.set({})
          } catch (error) {
            pointer.set({ error: error instanceof Error ? error.message : String(error) })
          }
        })()
      }}><Icon name={choice.icon} size={14} /><span>{choice.label}</span></button>)}
      <input ref={file} type="file" accept="image/*" multiple hidden onChange={(event) => {
        const files = [...event.currentTarget.files ?? []]
        event.currentTarget.value = ''
        pointer.set({})
        if (origin.node) {
          uploadReferences(editor, board, origin.node.id, files).catch((error: unknown) =>
            pointer.set({ error: error instanceof Error ? error.message : String(error) }))
        }
      }} />
    </div>}
  </>
}

/**
 * Round handle on the right edge of the selected images or texts: drag it onto a card to wire them
 * in (references or prompt), or click it for a new card. A multi-selection of one kind shows its
 * count and pulls a thread from every shape.
 */
function SourceHandle() {
  const editor = useEditor()
  const handle = useValue('pipeline source handle', () => {
    if (editor.getIsReadonly() || !editor.isIn('select.idle')) return
    const shapes = editor.getSelectedShapes()
    if (!shapes.length || shapes.some((shape) => shape.isLocked)) return
    const types = new Set(shapes.map((shape) => sourceType(editor, shape)))
    const type = types.size === 1 ? [...types][0] : undefined
    if (!type) return
    const boxes = shapes.flatMap((shape) => {
      const box = editor.getShapePageBounds(shape)
      return box ? [{ id: shape.id, box }] : []
    })
    if (boxes.length !== shapes.length) return
    const right = Math.max(...boxes.map(({ box }) => box.maxX))
    const top = Math.min(...boxes.map(({ box }) => box.minY))
    const bottom = Math.max(...boxes.map(({ box }) => box.maxY))
    const point = editor.pageToViewport({ x: right, y: (top + bottom) / 2 })
    // The rightmost shape leads the wire; the others follow it.
    const lead = boxes.find(({ box }) => box.maxX === right)!.id
    return { id: lead, group: shapes.length > 1 ? boxes.map((entry) => entry.id) : undefined, type, x: point.x, y: point.y }
  }, [editor])
  if (!handle) return null
  const count = handle.group?.length
  const label = count
    ? `${count} ${handle.type === 'image' ? 'Bilder als Referenzen' : 'Texte als Prompt'} verbinden – auf eine Karte ziehen`
    : handle.type === 'image' ? 'Als Referenz verbinden – auf eine Karte ziehen' : 'Als Prompt verbinden – auf eine Karte ziehen'
  return <button type="button" className="pipeline-source-handle" aria-label={label} data-tooltip={label} data-count={count}
    style={{ left: handle.x, top: handle.y, color: PORT_COLORS[handle.type] }}
    onPointerDown={(event) => {
      if (event.button !== 0 || !event.isPrimary) return
      editor.markEventAsHandled(event)
      editor.setCurrentTool('select.pointing_port', { nodeId: handle.id, portId: SHAPE_PORT, direction: 'out', group: handle.group })
    }}
    onClick={(event) => {
      // Mouse clicks open the picker through the pointing state; this covers keyboard activation.
      if (event.detail !== 0) return
      const from: PortRef = { nodeId: handle.id, portId: SHAPE_PORT, direction: 'out' }
      const point = editor.screenToPage({ x: handle.x + editor.getViewportScreenBounds().x, y: handle.y + editor.getViewportScreenBounds().y })
      pipelinePointer(editor).set({ picker: { from, point: new Vec(point.x + 40, point.y), group: handle.group } })
    }}>{count ? <span className="pipeline-source-count">{count}</span> : <Icon name="plus" size={10} />}</button>
}

/** Pasting or dropping images while a generator is selected adds them as its references. */
function useReferencePaste() {
  const editor = useEditor()
  const board = usePipelineBoard()
  const toasts = useToasts()
  const msg = useTranslation()
  useEffect(() => {
    const fallback = (info: Parameters<typeof defaultHandleExternalFileContent>[1]) =>
      defaultHandleExternalFileContent(editor, info, { toasts, msg })
    editor.registerExternalContentHandler('files', async (info) => {
      const node = editor.getOnlySelectedShape() ?? undefined
      const images = info.files.filter((file) => file.type.startsWith('image/'))
      if (isNode(node) && node.props.kind === 'generate' && images.length === info.files.length && images.length) {
        try {
          await uploadReferences(editor, board, node.id, images)
          editor.select(node.id)
        } catch (error) {
          pipelinePointer(editor).set({ error: error instanceof Error ? error.message : String(error) })
        }
        return
      }
      await fallback(info)
    })
    return () => { editor.registerExternalContentHandler('files', fallback) }
  }, [board, editor, msg, toasts])
}

export function PipelineUi() {
  useReferencePaste()
  const editor = useEditor()
  const lightboxOpen = useValue('pipeline lightbox open', () => !!lightbox(editor).get(), [editor])
  return <>
    <SourceHandle />
    <WireOverlay />
    {lightboxOpen && <Suspense fallback={null}><Lightbox /></Suspense>}
  </>
}
