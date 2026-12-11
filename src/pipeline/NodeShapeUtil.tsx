import { useEffect, useRef, useState, type CSSProperties, type DragEvent, type ReactNode } from 'react'
import { thumbSrc } from '../assets'
import {
  BaseBoxShapeUtil, createShapePropsMigrationIds, createShapePropsMigrationSequence, HTMLContainer, resizeBox, T, useEditor, useValue,
  type Editor, type RecordProps, type TLResizeInfo, type TLShapeId,
} from 'tldraw'
import { useStableValue } from '../ui/useStableValue'
import {
  ASPECTS, BRIEFING_MODES, generateAgent, imageGeneratorLabel, MAX_IMAGE_REFS, MAX_PROMPT_LENGTH, OUTPUT_MODES, REF_ROLE_LABELS, REF_ROLES,
  type Aspect, type GenerateJob, type ImageCount, type OutputMode, type PipelineImage, type RefRole,
} from '../../shared/pipeline'
import { uploadBoardAsset } from '../assets'
import { useBrandKit } from '../brand/store'
import { openBriefingThread, requestBriefing } from '../chat/briefing'
import { imageSize, placeImage } from '../images'
import { Icon, type IconName } from '../ui/Icon'
import { connectionEnds, connectNodes, followersBySource } from './connections'
import { cancelPipeline, describeInputs, hasStaleInputs, pipelineRuntime, startPipeline, upstreamGenerators } from './ExecutionGraph'
import {
  ASPECT_LABELS, generateBase, GENERATE_LAYOUT, NODE_DEFS, nodeLabel, NODE_KINDS, PORT_COLORS, refRolesOf, RESIZABLE_KINDS, imageValidator, isNode, minSize, nodeProps, nodeSize, resultGrid,
  shownRunIndex, sourceType, type NodeKind, type NodeProps, type PipelineNode, type Port,
} from './model'
import { lightbox } from './lightboxState'
import { pipelinePointer } from './PointingPort'
import { chainDepth, developResult, placeResults, uploadReferences, type ChainMode } from './results'
import { usePipelineBoard } from './boardContext'
import { bindScrollWheel, useStop } from './stop'
import { EngineRow } from './EngineRow'
import { AGENT_EFFORTS, agentModel } from '../../shared/agents'
import { AgentBody } from '../agent/AgentCard'
import { agentOf } from '../agent/open'
import { EffectBody } from '../effects/EffectCard'
import { NotesBody, NotesPadPicker } from '../notes/NotesCard'
import { getNotes, padName, padOfCard } from '../notes/model'

const modeValidator = T.literalEnum(...OUTPUT_MODES)
const briefingModeValidator = T.literalEnum(...BRIEFING_MODES)

const effortValidator = T.literalEnum(...AGENT_EFFORTS.map((effort) => effort.id))
const agentValidator = T.object({ model: T.string, effort: effortValidator })

const versions = createShapePropsMigrationIds('pipeline-node', { BrandAndRuns: 1, RefineBar: 2, TransparentAndBriefing: 3, AgentAndMemory: 4, ImageGeneratorRow: 5, BriefingModeAndCompactCard: 6, DivisionAndCompare: 7 })

/** v1: brand preset/palette, Bild/SVG mode and run history; cards take their new sizes. */
const migrations = createShapePropsMigrationSequence({
  sequence: [{
    id: versions.BrandAndRuns,
    up: (props: Omit<NodeProps, 'mode' | 'preset' | 'palette' | 'runs'>) => {
      const next: NodeProps = { mode: 'image', preset: '', palette: '', runs: [], ...props }
      if (next.kind === 'generate' && next.images.length) {
        next.runs = [{ id: 'legacy', prompt: next.prompt, images: next.images, mode: 'image', at: 0 }]
      }
      return { ...next, ...nodeSize(next) }
    },
    down: ({ mode: _mode, preset: _preset, palette: _palette, runs: _runs, ...props }: NodeProps) => props,
  }, {
    // v2: cards with results got the „Was soll sich ändern?“ row below the grid.
    id: versions.RefineBar,
    up: (props: NodeProps) => ({ ...props, ...nodeSize(props) }),
    down: (props: NodeProps) => props,
  }, {
    // v3: transparent background switch and „Erst besprechen“ briefings.
    id: versions.TransparentAndBriefing,
    up: (props: Omit<NodeProps, 'transparent' | 'briefing'>) => ({ ...props, transparent: false, briefing: null }),
    down: ({ transparent: _transparent, briefing: _briefing, ...props }: NodeProps) => props,
  }, {
    // v4: model/effort per card, memory (continued agent session) and self-check; the card grew a settings row.
    id: versions.AgentAndMemory,
    up: (props: Omit<NodeProps, 'agents' | 'memory' | 'selfCheck' | 'session'>) => {
      const next: NodeProps = { ...props, agents: {}, memory: true, selfCheck: false, session: null }
      return { ...next, ...nodeSize(next) }
    },
    down: ({ agents: _agents, memory: _memory, selfCheck: _selfCheck, session: _session, ...props }: NodeProps) => props,
  }, {
    // v5: image cards got the GPT Image / Nano Banana 3 switcher row.
    id: versions.ImageGeneratorRow,
    up: (props: NodeProps) => ({ ...props, ...nodeSize(props) }),
    down: (props: NodeProps) => props,
  }, {
    // v6: briefingMode (Art Director vs. Direct) and unified compact 3-row settings height.
    id: versions.BriefingModeAndCompactCard,
    up: (props: Omit<NodeProps, 'briefingMode'>) => {
      const next: NodeProps = { briefingMode: 'enhance', ...props }
      return { ...next, ...nodeSize(next) }
    },
    down: ({ briefingMode: _briefingMode, ...props }: NodeProps) => props,
  }, {
    // v7: Brand Brain division selector & dual-engine comparison mode (GPT Image + Nano Banana 3).
    id: versions.DivisionAndCompare,
    up: (props: Omit<NodeProps, 'division' | 'compare'>) => ({ division: '', compare: false, ...props }),
    down: ({ division: _division, compare: _compare, ...props }: NodeProps) => props,
  }],
})

function withSize(shape: PipelineNode) {
  const { w, h } = nodeSize(shape.props)
  return w === shape.props.w && h === shape.props.h ? shape : { ...shape, props: { ...shape.props, w, h } }
}

const clip = (text: string, max: number) => text.length > max ? `${text.slice(0, max - 1).trimEnd()} …` : text

const KIND_ICONS: Record<NodeKind, IconName> = {
  generate: 'sparkles', prompt: 'prompt', combine: 'wire', 'load-image': 'image', preview: 'eye', agent: 'chat', notes: 'notepad', effect: 'sliders',
}

export class NodeShapeUtil extends BaseBoxShapeUtil<PipelineNode> {
  static override type = 'pipeline-node' as const
  static override migrations = migrations
  static override props: RecordProps<PipelineNode> = {
    w: T.positiveNumber, h: T.positiveNumber, kind: T.literalEnum(...NODE_KINDS), prompt: T.string,
    aspect: T.literalEnum(...ASPECTS), count: T.literalEnum(1, 2, 3, 4),
    images: T.arrayOf(imageValidator),
    mode: modeValidator, division: T.string, preset: T.string, palette: T.string,
    runs: T.arrayOf(T.object({
      id: T.string, prompt: T.string, images: T.arrayOf(imageValidator), mode: modeValidator, at: T.number, transparent: T.boolean.optional(),
      upstreamRuns: T.dict(T.string, T.object({ id: T.string, at: T.number })).optional(),
      agent: agentValidator.optional(), brief: T.arrayOf(T.string).optional(),
    })),
    compare: T.boolean,
    transparent: T.boolean,
    briefing: T.object({ thread: T.string, at: T.number }).nullable(),
    agents: T.object({ image: agentValidator.optional(), svg: agentValidator.optional() }),
    briefingMode: briefingModeValidator,
    memory: T.boolean,
    selfCheck: T.boolean,
    session: T.object({
      engine: T.literalEnum('codex', 'claude', 'antigravity'), id: T.string, workspace: T.string, mode: modeValidator, model: T.string, runs: T.number,
    }).nullable(),
  }

  getDefaultProps() { return nodeProps('prompt') }

  // The card size always follows its kind and shown results, whoever changes the props.
  override onBeforeCreate(shape: PipelineNode) { return withSize(shape) }
  override onBeforeUpdate(_prev: PipelineNode, next: PipelineNode) { return withSize(next) }
  // Only Claude and Notizblock cards can be resized; other cards follow their kind and results.
  override canResize(shape: PipelineNode) { return RESIZABLE_KINDS.includes(shape.props.kind) }
  override onResize(shape: PipelineNode, info: TLResizeInfo<PipelineNode>) {
    const min = minSize(shape.props.kind)
    return resizeBox(shape, info, { minWidth: min.w, minHeight: min.h })
  }
  override canEdit() { return false }
  override getText(shape: PipelineNode) { return shape.props.prompt || nodeLabel(shape) }
  component(shape: PipelineNode) { return <NodeCard shape={shape} /> }

  getIndicatorPath(shape: PipelineNode) {
    const path = new Path2D()
    path.roundRect(0, 0, shape.props.w, shape.props.h, 12)
    return path
  }

  override toSvg(shape: PipelineNode) {
    const { w, h, kind, prompt } = shape.props
    // A Notizblock exports its first lines; other cards their prompt.
    const lines = kind === 'notes'
      ? getNotes(this.editor, padOfCard(this.editor, shape)).flatMap((note) => note.text.split('\n')).filter((line) => line.trim()).slice(0, Math.max(1, Math.floor((h - 56) / 18)))
      : prompt ? [prompt.split('\n')[0]] : []
    return <g fontFamily="Geist, sans-serif">
      <rect width={w} height={h} rx={12} fill="#2c2c2c" stroke="#444" />
      <text x={16} y={25} fontSize={12} fontWeight={600} fill="#fff">{kind === 'notes' ? padName(this.editor, padOfCard(this.editor, shape)) : nodeLabel(shape)}</text>
      {lines.map((line, i) => <text key={i} x={16} y={66 + i * 18} fontSize={11} fill="#b3b3b3">{clip(line, Math.floor((w - 32) / 6.5))}</text>)}
    </g>
  }
}


function NodePort({ node, port, readOnly }: { node: PipelineNode; port: Port; readOnly: boolean }) {
  const editor = useEditor()
  const pointer = pipelinePointer(editor)
  const isTarget = useValue('pipeline port target', () => {
    const target = pointer.get().drag?.target
    return target?.nodeId === node.id && target.portId === port.id && target.direction === port.direction
  }, [node.id, port, pointer])
  const label = `${port.direction === 'in' ? 'Eingang' : 'Ausgang'}: ${port.label} – ziehen zum Verbinden`
  return <div className={`pipeline-port pipeline-port-${port.direction}`} style={{ top: port.y, color: PORT_COLORS[port.type] }}>
    <button type="button" data-target={isTarget || undefined} disabled={readOnly}
      aria-label={label} data-tooltip={label}
      onPointerDown={(event) => {
        if (event.button !== 0 || !event.isPrimary) return
        editor.setCurrentTool('select.pointing_port', { nodeId: node.id, portId: port.id, direction: port.direction })
      }}
      onClick={(event) => {
        if (event.detail !== 0) return
        const point = editor.getShapePageTransform(node).applyToPoint({
          x: port.direction === 'out' ? node.props.w + 28 : -28, y: port.y,
        })
        pointer.set({ picker: { from: { nodeId: node.id, portId: port.id, direction: port.direction }, point } })
      }}
    />
  </div>
}

function elapsedLabel(job: GenerateJob, seconds: number) {
  const s = job.status === 'running' ? seconds : Math.floor(job.elapsedMs / 1000)
  return s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} min` : `${s} s`
}

function JobNote({ job }: { job: GenerateJob }) {
  const [seconds, setSeconds] = useState(Math.floor(job.elapsedMs / 1000))
  useEffect(() => {
    const since = Date.now() - job.elapsedMs
    const tick = () => setSeconds(Math.floor((Date.now() - since) / 1000))
    if (job.status !== 'running') return
    tick()
    const interval = setInterval(tick, 500)
    return () => clearInterval(interval)
  }, [job.elapsedMs, job.status])
  if (job.status === 'error') return <p className="pipeline-status pipeline-error" data-tooltip={job.error} role="alert">{job.error}</p>
  if (job.status === 'queued') return <p className="pipeline-status" role="status"><Icon name="loader" size={12} className="pipeline-spin" />In Warteschlange …</p>
  if (job.status === 'cancelled') return <p className="pipeline-status" role="status">Abgebrochen</p>
  if (job.status === 'done' && job.warning) {
    return <p className="pipeline-status pipeline-warning" role="status" data-tooltip={job.warning}>
      <Icon name="transparent" size={12} />{job.warning.split(' – ')[0]}
    </p>
  }
  if (job.status === 'done') {
    return <p className="pipeline-status" role="status">{job.images.length} {job.images.length === 1 ? 'Ergebnis' : 'Ergebnisse'} · {elapsedLabel(job, seconds)}</p>
  }
  return <p className="pipeline-status" role="status" data-tooltip={job.progress}>
    <Icon name="loader" size={12} className="pipeline-spin" />{job.progress || 'Generiert …'} · {elapsedLabel(job, seconds)}
  </p>
}

function Segmented<V extends string | number>({ value, options, onChange, disabled, label }: {
  value: V; options: { value: V; content: ReactNode; tooltip: string }[]; onChange: (value: V) => void; disabled?: boolean; label: string
}) {
  return <div className="pipeline-segmented" role="radiogroup" aria-label={label}>
    {options.map((option) => <button key={option.value} type="button" role="radio" aria-checked={option.value === value}
      aria-label={option.tooltip} data-tooltip={option.tooltip} disabled={disabled} onClick={() => onChange(option.value)}>
      {option.content}
    </button>)}
  </div>
}

const ASPECT_ICONS: Record<Aspect, IconName> = { square: 'square', landscape: 'landscape', portrait: 'portrait' }
const COUNTS: ImageCount[] = [1, 2, 3, 4]

type RefEntry = ReturnType<typeof describeInputs>['refs'][number]

function References({ editor, node, refs, readOnly }: { editor: Editor; node: PipelineNode; refs: RefEntry[]; readOnly: boolean }) {
  const board = usePipelineBoard()
  const stop = useStop(editor)
  const input = useRef<HTMLInputElement>(null)
  const [menu, setMenu] = useState(false)
  const [busy, setBusy] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [error, setError] = useState('')
  const total = refs.reduce((sum, ref) => sum + ref.images.length, 0)
  const canAdd = !readOnly && total < MAX_IMAGE_REFS
  const tiles = refs.length + (canAdd ? 1 : 0)
  const size = Math.max(28, Math.min(48, Math.floor((GENERATE_LAYOUT.inner - (tiles - 1) * 6) / Math.max(tiles, 1))))
  // Ids only (stable while the selected shapes move); resolved when connecting.
  const selectedIds = useStableValue('pipeline selected references', () => editor.getSelectedShapes()
    .filter((shape) => shape.id !== node.id && sourceType(editor, shape) === 'image').map((shape) => shape.id), [editor, node.id])

  async function upload(files: Iterable<File>) {
    setBusy(true)
    setError('')
    try {
      await uploadReferences(editor, board, node.id, files)
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(false)
    }
  }

  function connectSelected() {
    setMenu(false)
    setError('')
    editor.markHistoryStoppingPoint('Referenzen verbinden')
    try {
      for (const id of selectedIds) {
        const shape = editor.getShape(id)
        if (shape) connectNodes(editor, shape, node, undefined, 'refs')
      }
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error))
    }
  }

  const dropProps = readOnly ? {} : {
    onDragOver: (event: DragEvent) => {
      if (!event.dataTransfer.types.includes('Files')) return
      event.preventDefault()
      event.stopPropagation()
      setDragging(true)
    },
    onDragLeave: () => setDragging(false),
    onDrop: (event: DragEvent) => {
      if (!event.dataTransfer.files.length) return
      event.preventDefault()
      event.stopPropagation()
      setDragging(false)
      void upload([...event.dataTransfer.files])
    },
  }

  return <section className="pipeline-section pipeline-refs" style={{ top: GENERATE_LAYOUT.refsY - 8 }}
    data-dragging={dragging || undefined} {...dropProps}>
    <div className="pipeline-label">
      <span>Referenzen</span>
      <span className="pipeline-count" data-full={total >= MAX_IMAGE_REFS || undefined}>{busy ? 'Lädt …' : `${total}/${MAX_IMAGE_REFS}`}</span>
    </div>
    <div className="pipeline-ref-strip" style={{ '--ref-size': `${size}px` } as CSSProperties}>
      {refs.map((ref, i) => {
        const image = ref.images[0]
        const source = editor.getShape(ref.edge.from.nodeId)
        const origin = isNode(source) ? nodeLabel(source) : undefined
        const roles = refRolesOf(node)
        const role: RefRole = roles[ref.edge.id] ?? roles[ref.edge.from.nodeId] ?? 'auto'
        const shortRole: Record<RefRole, string> = { auto: 'Auto', subject: 'Motiv', style: 'Stil', composition: 'Komp.', edit: 'Edit', texture: 'Textur' }
        const cycleRole = () => {
          const next = REF_ROLES[(REF_ROLES.indexOf(role) + 1) % REF_ROLES.length]
          const nextMap: Record<string, RefRole> = { ...roles }
          if (next === 'auto') { delete nextMap[ref.edge.id]; delete nextMap[ref.edge.from.nodeId] }
          else nextMap[ref.edge.id] = next
          editor.updateShape({ id: node.id, type: 'pipeline-node', meta: { refRoles: nextMap } })
        }
        const tooltip = !origin ? `Referenz ${i + 1} (${REF_ROLE_LABELS[role]}) · auf dem Canvas zeigen`
          : ref.edge.pick ? `Referenz ${i + 1} (${REF_ROLE_LABELS[role]}) · gewähltes Ergebnis der vorigen Karte`
          : `Referenz ${i + 1} (${REF_ROLE_LABELS[role]}) · Ergebnisse von „${origin}“`
        return <div key={ref.edge.id} className="pipeline-ref" data-chain={origin ? true : undefined}>
          <button {...stop} type="button" className="pipeline-ref-image" aria-label={`Referenz ${i + 1} auswählen`}
            data-tooltip={tooltip}
            onClick={() => {
              editor.select(ref.edge.from.nodeId)
              const bounds = editor.getShapePageBounds(ref.edge.from.nodeId)
              if (bounds && !editor.getViewportPageBounds().includes(bounds)) editor.centerOnPoint(bounds.center, { animation: { duration: 200 } })
            }}>
            {image ? <img src={thumbSrc(image.src, 48)} alt="" draggable={false} /> : <Icon name={origin ? 'sparkles' : 'image'} size={14} />}
            <span className="pipeline-ref-index">{origin ? <Icon name="sparkles" size={8} /> : null}{i + 1}</span>
            {ref.images.length > 1 && <span className="pipeline-ref-more">+{ref.images.length - 1}</span>}
          </button>
          {!readOnly && <button {...stop} type="button" className="pipeline-ref-role" data-active={role !== 'auto' || undefined}
            aria-label={`Rolle für Referenz ${i + 1}: ${REF_ROLE_LABELS[role]}`}
            data-tooltip={`Rolle: ${REF_ROLE_LABELS[role]} – klicken zum Wechseln (Motiv · Stil & Licht · Komposition · Bearbeiten · Textur)`}
            onClick={cycleRole}>{shortRole[role]}</button>}
          {!readOnly && <button {...stop} type="button" className="pipeline-ref-remove" aria-label={`Referenz ${i + 1} entfernen`}
            data-tooltip="Verbindung lösen" onClick={() => {
              editor.markHistoryStoppingPoint('Referenz entfernen')
              editor.deleteShape(ref.edge.id)
            }}><Icon name="close" size={10} /></button>}
        </div>
      })}
      {canAdd && <div className="pipeline-ref pipeline-ref-add-wrap">
        <button {...stop} type="button" className="pipeline-ref-add" aria-label="Referenz hinzufügen" aria-expanded={menu}
          data-tooltip="Referenz hinzufügen – oder Bild hierher ziehen"
          disabled={busy} onClick={() => setMenu(!menu)}><Icon name="plus" size={14} /></button>
        {menu && <div {...stop} className="pipeline-menu" role="menu" onPointerLeave={() => setMenu(false)}>
          <button type="button" role="menuitem" onClick={() => { setMenu(false); input.current?.click() }}>
            <Icon name="upload" size={14} /><span>Bild hochladen …</span>
          </button>
          <button type="button" role="menuitem" disabled={!selectedIds.length} onClick={connectSelected}>
            <Icon name="link" size={14} /><span>Ausgewählte Bilder verbinden</span>{selectedIds.length > 0 && <kbd>{selectedIds.length}</kbd>}
          </button>
        </div>}
      </div>}
      {!refs.length && !canAdd && <span className="pipeline-hint">Keine Referenzen</span>}
      {!refs.length && canAdd && <span className="pipeline-hint">Bild ablegen, einfügen oder per Linie verbinden</span>}
    </div>
    <input type="file" accept="image/*" multiple ref={input} hidden onChange={(event) => {
      void upload([...event.currentTarget.files ?? []])
      event.currentTarget.value = ''
    }} />
    {error && <p className="pipeline-inline-error" role="alert">{error}</p>}
  </section>
}

function BrandControls({ editor, node, disabled }: { editor: Editor; node: PipelineNode; disabled: boolean }) {
  const { kit } = useBrandKit(editor)
  const stop = useStop(editor)
  const { division, preset, palette } = node.props
  const update = (props: Partial<NodeProps>) => editor.updateShape({ id: node.id, type: 'pipeline-node', props })
  const divisions = kit?.divisions ?? []
  const presets = kit?.presets ?? []
  const palettes = kit?.palettes ?? []
  const chosenDivision = divisions.find((entry) => entry.id === division)
  const chosenPreset = presets.find((entry) => entry.id === (preset || chosenDivision?.preset))
  // Without an own palette the preset's or division's palette is used (see brandPromptParts).
  const inherited = palettes.find((entry) => entry.id === (chosenPreset?.palette || chosenDivision?.palette))
  const colors = (palettes.find((entry) => entry.id === palette) ?? inherited)?.colors ?? []
  const presetName = chosenPreset?.name
  return <div className="pipeline-row">
    {divisions.length > 0 && <label {...stop} className="pipeline-select pipeline-division"
      data-tooltip={chosenDivision ? `Sparte: ${chosenDivision.name} (${chosenDivision.accent})` : 'Sparte aus dem Brand Brain'}>
      <i className="pipeline-division-dot" style={{ background: chosenDivision?.accent ?? 'var(--slate-muted)' }} />
      <select value={chosenDivision ? division : ''} disabled={disabled} aria-label="Sparte"
        onChange={(event) => {
          const chosen = divisions.find((entry) => entry.id === event.currentTarget.value)
          update(chosen ? {
            division: chosen.id,
            ...(chosen.palette ? { palette: chosen.palette } : {}),
            ...(chosen.preset && !preset ? { preset: chosen.preset } : {}),
          } : { division: '' })
        }}>
        <option value="">Sparte</option>
        {divisions.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
      </select>
      <Icon name="chevron" size={12} className="pipeline-select-chevron" />
    </label>}
    <label {...stop} className="pipeline-select" data-tooltip={presetName ? `Preset: ${presetName}` : 'Stil-Preset aus dem Marken-Kit'}>
      <Icon name="style" size={14} />
      <select value={presets.some((entry) => entry.id === preset) ? preset : ''} disabled={disabled} aria-label="Preset"
        onChange={(event) => {
          const chosen = presets.find((entry) => entry.id === event.currentTarget.value)
          update(chosen ? {
            preset: chosen.id, ...(chosen.palette ? { palette: chosen.palette } : {}),
            ...(chosen.aspect ? { aspect: chosen.aspect } : {}), ...(chosen.mode ? { mode: chosen.mode } : {}),
            ...(chosen.transparent ? { transparent: true } : {}),
          } : { preset: '' })
        }}>
        <option value="">Preset</option>
        {presets.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
        {!presets.length && <option disabled>Presets im Marken-Kit anlegen</option>}
      </select>
      <Icon name="chevron" size={12} className="pipeline-select-chevron" />
    </label>
    <label {...stop} className="pipeline-select" data-tooltip="Farbpalette aus dem Marken-Kit">
      {colors.length ? <span className="pipeline-swatches">{colors.slice(0, 4).map((color) =>
        <i key={color.hex} style={{ background: color.hex }} />)}</span> : <Icon name="palette" size={14} />}
      <select value={palettes.some((entry) => entry.id === palette) ? palette : ''} disabled={disabled} aria-label="Farbpalette"
        onChange={(event) => update({ palette: event.currentTarget.value })}>
        <option value="">{inherited ? `${inherited.name}` : 'Farben'}</option>
        {palettes.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
      </select>
      <Icon name="chevron" size={12} className="pipeline-select-chevron" />
    </label>
  </div>
}

function Results({ editor, node, readOnly }: { editor: Editor; node: PipelineNode; readOnly: boolean }) {
  const board = usePipelineBoard()
  const stop = useStop(editor)
  const [selected, setSelected] = useState(0)
  const [text, setText] = useState('')
  const followers = useStableValue('pipeline result followers', () => followersBySource(editor, node.id), [editor, node.id])
  const { runs } = node.props
  const index = shownRunIndex(node.props)
  const run = runs[index]
  if (!run?.images.length) return null
  const grid = resultGrid(run.images)
  const many = run.images.length > 1
  const active = Math.min(selected, run.images.length - 1)
  const show = (next: number) => {
    const entry = runs[next]
    if (entry) editor.updateShape({ id: node.id, type: 'pipeline-node', props: { images: entry.images, h: nodeSize(node.props, next).h } })
  }
  const select = (ids: TLShapeId[]) => { if (ids.length) editor.select(...ids) }
  const date = run.at ? new Date(run.at).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }) : 'Früherer Lauf'

  function act(image: PipelineImage, mode: ChainMode, change = '') {
    try {
      developResult(editor, board, node, image, mode, change)
      return true
    } catch (error) {
      pipelinePointer(editor).set({ error: error instanceof Error ? error.message : String(error) })
      return false
    }
  }

  return <section className="pipeline-results" style={{ top: generateBase(node.props.mode) }}>
    <div className="pipeline-results-header">
      <span className="pipeline-label-text" data-tooltip={`${date} · ${run.prompt.slice(0, 280)}`}>Ergebnisse</span>
      {runs.length > 1 && <span {...stop} className="pipeline-history">
        <button type="button" aria-label="Älterer Lauf" data-tooltip="Älterer Lauf" disabled={index >= runs.length - 1}
          onClick={() => show(index + 1)}><Icon name="chevronRight" size={12} className="pipeline-flip" /></button>
        <span>{runs.length - index}/{runs.length}</span>
        <button type="button" aria-label="Neuerer Lauf" data-tooltip="Neuerer Lauf" disabled={index === 0}
          onClick={() => show(index - 1)}><Icon name="chevronRight" size={12} /></button>
      </span>}
      {!readOnly && <button {...stop} type="button" className="pipeline-text-button"
        data-tooltip="Alle Ergebnisse rechts neben die Karte legen"
        onClick={() => {
          editor.markHistoryStoppingPoint('Ergebnisse platzieren')
          select(placeResults(editor, node, run.images, run.prompt))
        }}>Alle platzieren</button>}
    </div>
    <div className="pipeline-result-grid" style={{ gridTemplateColumns: many ? `repeat(2, ${grid.cellW}px)` : `${grid.cellW}px` }}>
      {run.images.map((image, i) => {
        const chained = followers.get(image.src)?.length ?? 0
        return <div key={`${i}:${image.src}`} className="pipeline-result" style={{ height: grid.cellH }}
          data-compact={many || undefined} data-selected={(many && i === active) || undefined} data-transparent={run.transparent || undefined}>
          <button {...stop} type="button" className="pipeline-result-image" aria-pressed={many ? i === active : undefined}
            aria-label={`Ergebnis ${i + 1}${many ? ' auswählen' : ''} – Doppelklick vergrößert`}
            onClick={() => setSelected(i)} onDoubleClick={() => lightbox(editor).set({ nodeId: node.id, index: i })}>
            <img src={thumbSrc(image.src, many ? 256 : 512)} alt="" draggable={false} />
          </button>
          {many && <span className="pipeline-result-index">{i + 1}</span>}
          {image.label && <span className="pipeline-result-engine" data-tooltip={`Generiert mit ${image.label}`}>{image.label}</span>}
          {chained > 0 && <span className="pipeline-result-chained"
            data-tooltip={`Wird in ${chained} ${chained === 1 ? 'Karte' : 'Karten'} weiterentwickelt`}>
            <Icon name="branch" size={11} />{chained > 1 ? chained : null}
          </span>}
          <div {...stop} className="pipeline-result-actions">
            {!readOnly && <>
              <button type="button" aria-label="Weiterentwickeln" data-tooltip="Weiterentwickeln – neue Karte mit diesem Bild als Referenz"
                onClick={() => act(image, 'develop')}><Icon name="forward" size={14} />{!many && <span>Weiter</span>}</button>
              <button type="button" aria-label="Varianten" data-tooltip="Varianten – neue Karte generiert sofort Variationen"
                onClick={() => act(image, 'variants')}><Icon name="refresh" size={14} />{!many && <span>Varianten</span>}</button>
              <button type="button" aria-label="Platzieren" data-tooltip="Auf den Canvas legen" onClick={() => {
                editor.markHistoryStoppingPoint('Ergebnis platzieren')
                select(placeResults(editor, node, [image], run.prompt))
              }}><Icon name="imagePlus" size={14} /></button>
            </>}
            <button type="button" aria-label="Vergrößern" data-tooltip="Vergrößern"
              onClick={() => lightbox(editor).set({ nodeId: node.id, index: i })}><Icon name="expand" size={14} /></button>
          </div>
        </div>
      })}
    </div>
    {!readOnly && <form {...stop} className="pipeline-refine" onSubmit={(event) => {
      event.preventDefault()
      const image = run.images[active]
      if (text.trim() && image && act(image, 'refine', text)) setText('')
    }}>
      {many && <span className="pipeline-refine-pick" data-tooltip={`Ändert Ergebnis ${active + 1} – anderes Bild anklicken zum Wechseln`}>
        <img src={thumbSrc(run.images[active]?.src, 32)} alt="" draggable={false} /><b>{active + 1}</b>
      </span>}
      <input value={text} onChange={(event) => setText(event.currentTarget.value)} maxLength={2000}
        aria-label={many ? `Ergebnis ${active + 1} ändern` : 'Ergebnis ändern'} placeholder="Was soll sich ändern?"
        onKeyDown={(event) => { if (event.key === 'Escape') event.currentTarget.blur() }} />
      <button type="submit" disabled={!text.trim()} aria-label="Geänderte Fassung generieren"
        data-tooltip="Neue Karte mit der Änderung – startet sofort"><Icon name="send" size={13} /></button>
    </form>}
  </section>
}

function GenerateBody({ editor, node, readOnly }: { editor: Editor; node: PipelineNode; readOnly: boolean }) {
  const board = usePipelineBoard()
  const stop = useStop(editor)
  const runtime = pipelineRuntime(editor)
  const job = useValue('pipeline node job', () => runtime.jobs.get()[node.id], [runtime, node.id])
  const run = useValue('pipeline node run', () => runtime.active.get().find(({ nodes }) => nodes.has(node.id)), [runtime, node.id])
  const inputs = useStableValue('pipeline generate inputs', () => {
    const shape = editor.getShape(node.id)
    return isNode(shape) ? describeInputs(editor, shape) : { texts: [], refs: [] }
  }, [editor, node.id])
  const [error, setError] = useState('')
  const { prompt, aspect, count, mode, transparent, briefing } = node.props
  const busy = !!run
  const update = (props: Partial<NodeProps>) => editor.updateShape({ id: node.id, type: 'pipeline-node', props })
  const hasPrompt = !!prompt.trim() || inputs.texts.length > 0

  const stale = useValue('pipeline stale inputs', () => hasStaleInputs(editor, node), [editor, node])
  const hasUpstream = useValue('pipeline has upstream', () => upstreamGenerators(editor, node.id).length > 0, [editor, node.id])
  const hasAgent = useValue('pipeline has claude card', () => !!agentOf(editor, node.id), [editor, node.id])

  function toggle(chain = false) {
    setError('')
    if (run) return cancelPipeline(editor, run)
    try {
      startPipeline(editor, board, node.id, chain)
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error))
    }
  }

  const status = error ? <p className="pipeline-status pipeline-error" role="alert" data-tooltip={error}>{error}</p>
    : job && (busy || job.status === 'error' || (job.status === 'done' && job.warning)) ? <JobNote job={job} />
    : stale ? <p className="pipeline-status pipeline-warning" role="status"
      data-tooltip="Ein Vorgänger hat seit dem letzten Lauf dieser Karte neue Ergebnisse erzeugt – neu generieren, um sie zu nutzen.">
      <Icon name="refresh" size={12} />Vorgänger neu generiert
    </p>
    : briefing ? <span {...stop} className="pipeline-status pipeline-briefing" role="status">
      <button type="button" onClick={() => openBriefingThread(editor, briefing.thread)}
        data-tooltip="Briefing läuft – klicken zum Öffnen. Nach deinem OK setzt der Agent den Prompt und startet.">
        <Icon name="chat" size={12} />Briefing läuft
      </button>
      {!readOnly && <button type="button" className="pipeline-briefing-end" aria-label="Briefing beenden" data-tooltip="Briefing beenden"
        onClick={() => update({ briefing: null })}><Icon name="close" size={10} /></button>}
    </span>
    : <p className="pipeline-status">{hasPrompt
      ? mode === 'svg'
        ? `${count} × ${ASPECT_LABELS[aspect].split(' ')[0]} · SVG${transparent ? ' · frei' : ''} · ${agentModel(generateAgent(mode, node.props.agents[mode]).model)?.name ?? ''}`
        : `${node.props.compare ? 'Beide' : `${count} ×`} ${ASPECT_LABELS[aspect].split(' ')[0]} · ${node.props.compare ? 'GPT + Nano 3' : imageGeneratorLabel(generateAgent(mode, node.props.agents[mode]).model)}${node.props.briefingMode === 'direct' ? ' · Direkt' : ''}${transparent ? ' · frei' : ''}`
      : 'Prompt fehlt'}</p>

  return <>
    <section className="pipeline-section" style={{ top: GENERATE_LAYOUT.promptY - 8 }}>
      <div className="pipeline-label">
        <span>Prompt</span>
        {inputs.texts.length > 0 && <span className="pipeline-linked" data-tooltip={inputs.texts.join(' · ').slice(0, 400)}>
          + {inputs.texts.length} {inputs.texts.length === 1 ? 'Text' : 'Texte'} verbunden
        </span>}
      </div>
      <textarea {...stop} ref={bindScrollWheel} value={prompt} maxLength={MAX_PROMPT_LENGTH} readOnly={readOnly} aria-label="Prompt"
        placeholder={inputs.texts.length ? 'Ergänzende Anweisungen …' : 'Was soll entstehen? z. B. „Heraldischer Adler, flach, monochrom“'}
        onFocus={() => editor.markHistoryStoppingPoint('Prompt bearbeiten')}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
            event.preventDefault()
            if (!busy) toggle()
          }
        }}
        onChange={(event) => update({ prompt: event.currentTarget.value })} />
    </section>
    <References editor={editor} node={node} refs={inputs.refs} readOnly={readOnly} />
    <section className="pipeline-settings">
      <BrandControls editor={editor} node={node} disabled={readOnly || busy} />
      <div {...stop} className="pipeline-row">
        <Segmented label="Format" value={aspect} disabled={readOnly || busy} onChange={(value) => update({ aspect: value })}
          options={ASPECTS.map((value) => ({ value, tooltip: ASPECT_LABELS[value], content: <Icon name={ASPECT_ICONS[value]} size={14} /> }))} />
        <button type="button" className="pipeline-toggle" aria-pressed={transparent} disabled={readOnly || busy}
          aria-label="Transparenter Hintergrund"
          data-tooltip={transparent ? 'Transparenter Hintergrund: an – nur das Motiv (PNG mit Alpha, SVG ohne Fläche)' : 'Transparenter Hintergrund: aus – klicken für „nur das Logo, ohne Hintergrund“'}
          onClick={() => update({ transparent: !transparent })}><Icon name="transparent" size={14} /></button>
        <Segmented label="Anzahl" value={count} disabled={readOnly || busy} onChange={(value) => update({ count: value })}
          options={COUNTS.map((value) => ({ value, tooltip: `${value} ${value === 1 ? 'Variante' : 'Varianten'}`, content: value }))} />
      </div>
      <EngineRow editor={editor} node={node} disabled={readOnly || busy} />
    </section>
    <footer className="pipeline-footer" style={{ top: generateBase(mode) - 50 }}>
      {status}
      {!readOnly && !busy && hasUpstream && <button {...stop} type="button" className="pipeline-discuss"
        aria-label="Ganze Kette ausführen" data-tooltip="Ganze Kette ausführen" onClick={() => toggle(true)}>
        <Icon name="wire" size={14} />
      </button>}
      {!readOnly && !busy && <button {...stop} type="button" className="pipeline-discuss" aria-label={hasAgent ? 'Agent-Karte zeigen' : 'Erst besprechen'}
        aria-pressed={hasAgent || !!briefing} onClick={() => { setError(''); requestBriefing(editor, node.id) }}
        data-tooltip={hasAgent ? 'Agent-Karte dieser Generierung zeigen' : 'Erst besprechen – öffnet eine Agent-Karte daneben: Referenzen, Prompt und Einstellungen gehen mit, generiert wird erst nach deinem OK'}>
        <Icon name="chat" size={14} />
      </button>}
      {!readOnly && <button {...stop} type="button" className="pipeline-run" data-running={busy || undefined} onClick={() => toggle()}
        data-tooltip={busy ? 'Generierung abbrechen' : 'Generieren  ⌘↩'}>
        <Icon name={busy ? 'stop' : 'playFilled'} size={12} />{busy ? 'Stopp' : 'Generieren'}
      </button>}
    </footer>
    <Results editor={editor} node={node} readOnly={readOnly} />
  </>
}

function ModeSwitch({ editor, node, disabled }: { editor: Editor; node: PipelineNode; disabled: boolean }) {
  const stop = useStop(editor)
  const options: { value: OutputMode; content: string; tooltip: string }[] = [
    { value: 'image', content: 'Bild', tooltip: 'Bild generieren (GPT Image oder Nano Banana 3)' },
    { value: 'svg', content: 'SVG', tooltip: 'Vektorgrafik (SVG) von einem Agenten zeichnen lassen – Icons, Logos, Farbtests' },
  ]
  return <div {...stop} className="pipeline-mode">
    <Segmented label="Ausgabe" value={node.props.mode} disabled={disabled} options={options}
      onChange={(mode) => editor.updateShape({
        id: node.id, type: 'pipeline-node',
        props: { mode, ...(mode === 'svg' && node.props.mode !== 'svg' ? { transparent: true } : {}) },
      })} />
  </div>
}

function previewImages(editor: Editor, id: TLShapeId) {
  return editor.getBindingsToShape(id, 'pipeline-connection').flatMap((binding) => {
    if (binding.props.direction !== 'in') return []
    const { from } = connectionEnds(editor, binding.fromId)
    const node = from && editor.getShape(from.toId)
    return isNode(node) ? node.props.images : []
  })
}

function Preview({ editor, shape, readOnly }: { editor: Editor; shape: PipelineNode; readOnly: boolean }) {
  const images = useStableValue('preview incoming images', () => previewImages(editor, shape.id), [editor, shape.id])
  const stop = useStop(editor)
  const [selected, setSelected] = useState(0)
  const active = images[selected] ?? images[0]

  function placeImages() {
    const bounds = editor.getShapePageBounds(shape.id)
    if (!bounds) return
    const ids: TLShapeId[] = []
    let x = bounds.maxX + 48
    editor.markHistoryStoppingPoint('Bilder auf Canvas legen')
    editor.run(() => {
      for (const image of images) {
        const w = Math.min(image.w, 420)
        ids.push(placeImage(editor, image, { x, y: bounds.minY }, w, { mimeType: /\.png$/i.test(image.src) ? 'image/png' : null }))
        x += w + 24
      }
      editor.setSelectedShapes(ids)
    })
  }

  return <div className="pipeline-body pipeline-preview">
    <div className="pipeline-preview-image">
      {active ? <img src={thumbSrc(active.src, 512)} alt={`Vorschaubild ${images.indexOf(active) + 1}`} draggable={false} /> : <span>Bildquelle anschließen</span>}
    </div>
    {images.length > 1 && <div {...stop} className="pipeline-thumbs" aria-label="Vorschaubilder">
      {images.map((image, i) => <button key={`${i}:${image.src}`} type="button" aria-label={`Bild ${i + 1}`} aria-pressed={image === active}
        disabled={readOnly} onClick={() => setSelected(i)}><img src={thumbSrc(image.src, 64)} alt="" draggable={false} /></button>)}
    </div>}
    <button {...stop} type="button" className="pipeline-run" disabled={readOnly || !images.length} onClick={placeImages}>Auf Canvas legen</button>
  </div>
}

function ImageLoader({ editor, shape, readOnly }: { editor: Editor; shape: PipelineNode; readOnly: boolean }) {
  const board = usePipelineBoard()
  const stop = useStop(editor)
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const image = shape.props.images[0]

  async function load(file?: File) {
    if (!file || busy) return
    if (!file.type.startsWith('image/')) return setError('Bitte eine Bilddatei auswählen.')
    setBusy(true)
    setError('')
    try {
      const { src } = await uploadBoardAsset(board, file)
      const size = await imageSize(src)
      editor.updateShape({ id: shape.id, type: 'pipeline-node', props: { images: [{ src, ...size } satisfies PipelineImage] } })
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(false)
    }
  }

  return <div className="pipeline-body pipeline-loader">
    <button {...stop} type="button" className="pipeline-upload" disabled={readOnly || busy} onClick={() => input.current?.click()}>
      {image ? <img src={thumbSrc(image.src, 512)} alt="Geladenes Bild" draggable={false} /> : <span>{busy ? 'Lädt …' : 'Bild wählen'}</span>}
    </button>
    <input type="file" accept="image/*" ref={input} hidden onChange={(event) => {
      void load(event.currentTarget.files?.[0])
      event.currentTarget.value = ''
    }} />
    {error && <p className="pipeline-status pipeline-error" role="alert">{error}</p>}
  </div>
}

function NodeCard({ shape }: { shape: PipelineNode }) {
  const editor = useEditor()
  const stop = useStop(editor)
  const { kind, w, h, prompt } = shape.props
  const def = NODE_DEFS[kind]
  const runtime = pipelineRuntime(editor)
  const running = useValue('pipeline node running', () => runtime.active.get().some(({ nodes }) => nodes.has(shape.id)), [runtime, shape.id])
  const readOnly = useValue('pipeline readonly', () => editor.getIsReadonly(), [editor]) || shape.isLocked
  const pointer = pipelinePointer(editor)
  const isDropTarget = useValue('pipeline card drop target', () => pointer.get().drag?.target?.nodeId === shape.id, [pointer, shape.id])
  const step = useValue('pipeline chain step', () => kind === 'generate' ? chainDepth(editor, shape.id) : 1, [editor, shape.id, kind])

  return <HTMLContainer id={shape.id} className={`pipeline-card pipeline-card-${kind}`} data-running={running || undefined}
    data-drop={isDropTarget || undefined} style={{ width: w, height: h }}>
    {kind !== 'agent' && kind !== 'effect' && <header className="pipeline-card-header">
      <Icon name={KIND_ICONS[kind]} size={14} />
      {kind === 'notes' ? <NotesPadPicker editor={editor} node={shape} readOnly={readOnly} /> : <span className="pipeline-card-title">{def.label}</span>}
      {step > 1 && <span className="pipeline-card-step" data-tooltip={`Schritt ${step} einer Kette`}>Schritt {step}</span>}
      {kind === 'generate' && <ModeSwitch editor={editor} node={shape} disabled={readOnly || running} />}
    </header>}
    {def.ports.map((port) => <NodePort key={`${port.direction}:${port.id}`} node={shape} port={port} readOnly={readOnly} />)}
    <div className="pipeline-card-controls">
      {kind === 'generate' && <GenerateBody editor={editor} node={shape} readOnly={readOnly} />}
      {kind === 'prompt' && <div className="pipeline-body">
        <textarea {...stop} ref={bindScrollWheel} value={prompt} maxLength={MAX_PROMPT_LENGTH} readOnly={readOnly} placeholder="Bildidee beschreiben …"
          aria-label="Prompt" onFocus={() => editor.markHistoryStoppingPoint('Prompt bearbeiten')}
          onChange={(event) => editor.updateShape({ id: shape.id, type: 'pipeline-node', props: { prompt: event.currentTarget.value } })} />
      </div>}
      {kind === 'combine' && <div className="pipeline-body"><p className="pipeline-hint">Verbundene Texte werden in Anschlussreihenfolge kombiniert.</p></div>}
      {kind === 'load-image' && <ImageLoader editor={editor} shape={shape} readOnly={readOnly} />}
      {kind === 'preview' && <Preview editor={editor} shape={shape} readOnly={readOnly} />}
      {kind === 'agent' && <AgentBody editor={editor} node={shape} readOnly={readOnly} />}
      {kind === 'notes' && <NotesBody editor={editor} node={shape} readOnly={readOnly} />}
      {kind === 'effect' && <EffectBody editor={editor} node={shape} readOnly={readOnly} />}
    </div>
  </HTMLContainer>
}
