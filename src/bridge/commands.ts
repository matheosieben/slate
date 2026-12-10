import {
  Box,
  createShapeId,
  DefaultColorStyle,
  renderPlaintextFromRichText,
  toRichText,
  type Editor,
  type TLAssetId,
  type TLDefaultColorStyle,
  type TLDefaultFontStyle,
  type TLDefaultSizeStyle,
  type TLParentId,
  type TLShape,
  type TLShapeId,
} from 'tldraw'
import { htmlSizes } from '../../shared/taste'
import { tasteCommand } from '../taste/actions'
import { openAdaptAgent, openReviewAgent } from '../adapt/open'
import { buildProductionChain } from '../adapt/chain'
import { buildBoardOverview } from './overview'
import { effectInputImage, effectParamsOf, embedEffectAsHtml, openEffectStudio, renderEffectCard, saveEffectPresetToBrand, updateEffectParams } from '../effects/actions'
import { buildEffectWebSnippet } from '../effects/exportSnippet'
import { EFFECT_PRESETS } from '../../shared/effects'
import { designRequest } from '../taste/read'
import { generateAgent, generateEngine, imageGeneratorFor, isAspect, isBriefingMode, isImageCount, isOutputMode, isRefRole, type OutputMode, type RefRole } from '../../shared/pipeline'
import { exportDesign, exportFormats, exportScales, renderDesignImage } from '../export'
import { frameDesign } from '../shapes/DesignFrame'
import { normalizeHex } from '../shapes/designStyle'
import { reloadHtmlSource } from '../shapes/HtmlShapeUtil'
import { imageSize, placeImage } from '../images'
import { connectNodes, getEdges, incomingEdges } from '../pipeline/connections'
import { describeInputs, hasStaleInputs, pipelineRuntime, startPipeline } from '../pipeline/ExecutionGraph'
import { agentSources } from '../agent/context'
import { AGENT_EFFORTS, AGENT_MODELS, DEFAULT_AGENT, agentEfforts, clampAgentEffort, isAgentEffort, isEffortFor, resolveAgentModel } from '../../shared/agents'
import { preferredAgent } from '../agent/preference'
import { boardProjectMeta, setBoardProject } from '../chat/projects'
import { createNode, isNode, MENU_KINDS, NODE_DEFS, NODE_KINDS, refRolesOf, shownRunIndex, type NodeProps } from '../pipeline/model'
import { addReferenceImage, chainDepth, chainFrom, chainPrompt, placeResults, type ChainMode } from '../pipeline/results'
import { extractImagePalette } from '../brand/extract'
import { applyColor, placePalette } from '../brand/actions'
import { recolorSvgShapes } from '../svgColor'
import { boardKitName, loadBrandKit } from '../brand/store'
import { ensureHexColors } from '../colors'
import { placeInspiration, type InspirationPlacement } from '../inspiration/place'
import { isBrandKitName } from '../../shared/brand'
import { cutoutImage, cutoutWithAi } from '../cutout'
import {
  addNote, attachToNote, createPad, findPad, getNotes, getPads, MAX_NOTE_IMAGES, notesCards, padOfCard, padOfNote, removeNote, removePad,
  renamePad, setCardPad, updateNote, type Note, type NoteImage,
} from '../notes/model'
import { AREA_SIZE, areaContentCount, areaOf, createArea, findArea, focusArea, getAreas, isArea, removeArea, renameArea, setArea } from '../areas/model'
import { tidyArea, tidyBoard } from '../areas/tidy'
import { noteToGenerator, selectionImages, showNotesCard } from '../notes/actions'

/**
 * Agent commands, executed inside the open browser tab with the live editor.
 * Changes go through the normal editor API, so they are saved like user edits.
 */

type Args = Record<string, unknown>
const GAP = 64
const FRAME_PAD = 48

const str = (v: unknown) => (typeof v === 'string' && v.length ? v : undefined)
const num = (v: unknown) => {
  const n = typeof v === 'string' ? Number(v) : v
  return typeof n === 'number' && Number.isFinite(n) ? n : undefined
}

function optionNumber(value: unknown, name: string, min: number, max = Infinity) {
  if (value === undefined) return undefined
  const result = num(value)
  if (result === undefined || result < min || result > max) throw new Error(`Ungültiger Wert für --${name}.`)
  return result
}

function optionPaint(value: unknown, name: string) {
  if (value === undefined) return undefined
  if (value === 'none' || value === null) return null
  const hex = typeof value === 'string' && normalizeHex(value)
  if (!hex) throw new Error(`Für --${name} einen Hexwert oder „none“ angeben.`)
  return hex
}

/** A tldraw colour from `--color`: a named colour (black, blue …) or any hex, registered on demand. */
function optionColor(editor: Editor, value: unknown): TLDefaultColorStyle | undefined {
  const color = str(value)
  if (!color) return undefined
  if (color.startsWith('#')) {
    if (!normalizeHex(color)) throw new Error(`--color: ungültiger Hexwert „${color}“.`)
    return ensureHexColors(editor, [color])[0]
  }
  if (!DefaultColorStyle.values.includes(color as TLDefaultColorStyle)) {
    throw new Error(`--color: #hex oder einer von ${DefaultColorStyle.values.filter((name) => !name.startsWith('c')).join(', ')}.`)
  }
  return color as TLDefaultColorStyle
}

function designProps(args: Args, type: 'frame' | 'design-rect' | 'design-ellipse') {
  const fill = optionPaint(args.fill, 'fill')
  const stroke = type === 'frame' ? undefined : optionPaint(args.stroke, 'stroke')
  const strokeWidth = type === 'frame' ? undefined : optionNumber(args.strokeWidth, 'stroke-width', 0)
  const radius = type === 'design-ellipse' ? undefined : optionNumber(args.radius, 'radius', 0)
  return {
    ...(fill !== undefined ? { fill } : {}),
    ...(stroke !== undefined ? { stroke } : {}),
    ...(strokeWidth !== undefined ? { strokeWidth } : {}),
    ...(radius !== undefined ? { radius } : {}),
  }
}

/** A yes/no flag from the CLI or MCP: true/false, on/off, yes/no, 1/0. */
function optionSwitch(value: unknown, name: string) {
  if (value === undefined) return undefined
  if (value === true || value === 'true' || value === 'on' || value === 'yes' || value === '1' || value === 1) return true
  if (value === false || value === 'false' || value === 'off' || value === 'no' || value === '0' || value === 0) return false
  throw new Error(`--${name}: on oder off.`)
}

/** Generate-card settings from CLI flags: --aspect, --n, --mode, --preset, --palette, --transparent. */
function nodeSettings(args: Args): Partial<NodeProps> {
  const settings: Partial<NodeProps> = {}
  if (args.aspect !== undefined) {
    if (!isAspect(args.aspect)) throw new Error('--aspect: square, landscape oder portrait.')
    settings.aspect = args.aspect
  }
  if (args.n !== undefined) {
    const n = num(args.n)
    if (!isImageCount(n)) throw new Error('--n: 1 bis 4.')
    settings.count = n
  }
  if (args.mode !== undefined) {
    if (!isOutputMode(args.mode)) throw new Error('--mode: image oder svg.')
    settings.mode = args.mode
  }
  if (typeof args.division === 'string') settings.division = args.division === 'none' ? '' : args.division
  if (typeof args.preset === 'string') settings.preset = args.preset === 'none' ? '' : args.preset
  if (typeof args.palette === 'string') settings.palette = args.palette === 'none' ? '' : args.palette
  const compare = optionSwitch(args.compare, 'compare')
  if (compare !== undefined) settings.compare = compare
  const transparent = optionSwitch(args.transparent, 'transparent')
  if (transparent !== undefined) settings.transparent = transparent
  // „Briefing läuft“ ends with a run, or explicitly with `briefing off`; it only starts from the chat.
  const briefing = optionSwitch(args.briefing, 'briefing')
  if (briefing) throw new Error('--briefing: nur off (Briefing beenden) – ein Briefing startet über „Besprechen“ an der Karte.')
  if (briefing === false) settings.briefing = null
  const memory = optionSwitch(args.memory, 'memory')
  if (memory !== undefined) settings.memory = memory
  if (memory === false) settings.session = null
  const selfCheck = optionSwitch(args.selfCheck ?? args['self-check'], 'selfCheck')
  if (selfCheck !== undefined) settings.selfCheck = selfCheck
  const briefingMode = args.briefingMode ?? args['briefing-mode']
  if (briefingMode !== undefined) {
    if (!isBriefingMode(briefingMode)) throw new Error('--briefing-mode: enhance oder direct.')
    settings.briefingMode = briefingMode
  }
  return settings
}

/** Generate cards: `model` / `effort` set the agent for the card's output (mode). */
function generateAgentSettings(args: Args, mode: OutputMode, agents: NodeProps['agents']): Partial<NodeProps> {
  if (args.model === undefined && args.effort === undefined) return {}
  const current = generateAgent(mode, agents[mode])
  const known = typeof args.model === 'string' ? resolveAgentModel(args.model) : resolveAgentModel(current.model)
  if (!known || !generateEngine(mode, known.id)) {
    const allowed = AGENT_MODELS.filter((entry) => generateEngine(mode, entry.id)).map((entry) => entry.id)
    throw new Error(`Für ${mode === 'image' ? 'Bilder' : 'SVGs'} erlaubte Modelle: ${allowed.join(', ')}`)
  }
  if (args.effort !== undefined && !isEffortFor(known.provider, args.effort)) {
    throw new Error(`Unbekannter Denkaufwand für ${known.label}. Erlaubt: ${agentEfforts(known.provider).map((effort) => effort.id).join(', ')}`)
  }
  const effort = isEffortFor(known.provider, args.effort) ? args.effort : clampAgentEffort(known.provider, current.effort)
  return { agents: { ...agents, [mode]: { model: known.id, effort } } }
}

/** Result `n` (1-based) of the run a generate card shows. */
function shownResult(shape: TLShape, n: unknown) {
  if (!isNode(shape) || shape.props.kind !== 'generate') throw new Error('--image gibt es nur für „Bild generieren“-Karten.')
  const run = shape.props.runs[shownRunIndex(shape.props)]
  if (!run?.images.length) throw new Error('Diese Karte hat noch keine Ergebnisse.')
  const index = optionNumber(n, 'image', 1, run.images.length) ?? 1
  return run.images[index - 1]
}


/** Like choosing a division/preset in the card: defaults apply unless given explicitly. */
async function withPresetDefaults(editor: Editor, args: Args, settings: Partial<NodeProps>) {
  if (!settings.preset && !settings.division) return settings
  const kit = await loadBrandKit(boardKitName(editor), true)
  const division = settings.division ? kit.divisions?.find((entry) => entry.id === settings.division) : undefined
  if (settings.division && !division) {
    throw new Error(`Sparte „${settings.division}“ nicht gefunden. Vorhanden: ${(kit.divisions ?? []).map(({ id }) => id).join(', ') || '–'}`)
  }
  const presetId = settings.preset || (args.preset === undefined ? division?.preset : undefined)
  const preset = presetId ? kit.presets.find((entry) => entry.id === presetId) : undefined
  if (settings.preset && !preset) throw new Error(`Preset „${settings.preset}“ nicht gefunden. Vorhanden: ${kit.presets.map(({ id }) => id).join(', ') || '–'}`)
  const palette = preset?.palette || division?.palette
  return {
    ...(division?.preset && args.preset === undefined && !settings.preset ? { preset: division.preset } : {}),
    ...(palette && args.palette === undefined ? { palette } : {}),
    ...(preset?.aspect && args.aspect === undefined ? { aspect: preset.aspect } : {}),
    ...(preset?.mode && args.mode === undefined ? { mode: preset.mode } : {}),
    ...(preset?.transparent && args.transparent === undefined ? { transparent: true } : {}),
    ...settings,
  }
}

/** What an agent needs to know about a card: settings, inputs, results and its place in a chain. */
function nodeInfo(editor: Editor, id: TLShapeId) {
  const node = editor.getShape(id)
  if (!isNode(node)) throw new Error('Karte nicht gefunden.')
  const { kind, prompt, aspect, count, mode, division, preset, palette, compare, runs, images, transparent, briefing } = node.props
  if (kind === 'notes') {
    // Notizblock card: its notepad and the cards its outputs feed.
    const pad = findPad(editor, padOfCard(editor, node))
    return {
      ...created(editor, id), kind, pad, notes: getNotes(editor, pad.id).map(noteInfo),
      next: getEdges(editor).filter((edge) => edge.from.nodeId === id).map((edge) => ({ card: edge.to.nodeId, output: edge.from.portId })),
    }
  }
  if (kind === 'agent') {
    // Agent card: its T3 project, division focus, thread and what is wired into it.
    return {
      ...created(editor, id), kind,
      project: typeof node.meta.project === 'string' && node.meta.project ? node.meta.project : null,
      division: typeof node.meta.division === 'string' && node.meta.division ? node.meta.division : null,
      thread: briefing?.thread ?? null,
      connected: agentSources(editor, id).map(({ id: source, kind: type, label, images: srcs }) => ({ id: source, type, label, images: srcs })),
    }
  }
  if (kind === 'effect') {
    const input = effectInputImage(editor, id)
    return {
      ...created(editor, id), kind,
      input: input?.src ?? null,
      params: effectParamsOf(node),
      images: images.map((image) => image.src),
      presets: EFFECT_PRESETS.map((p) => ({ id: p.id, name: p.name })),
    }
  }
  const inputs = kind === 'generate' ? describeInputs(editor, node) : undefined
  const roles = kind === 'generate' ? refRolesOf(node) : {}
  return {
    ...created(editor, id), kind, prompt, aspect, n: count, mode, division, preset, palette, compare, transparent,
    ...(briefing ? { briefing: { thread: briefing.thread, since: new Date(briefing.at).toISOString() } } : {}),
    connectedTexts: inputs?.texts,
    references: inputs?.refs.map(({ edge, images }) => {
      const role = roles[edge.id] ?? roles[edge.from.nodeId] ?? 'auto'
      return {
        from: edge.from.nodeId, images: images.map((image) => image.src),
        ...(role !== 'auto' ? { role } : {}),
        ...(edge.pick ? { picked: true } : {}),
      }
    }),
    ...(kind === 'generate' ? {
      step: chainDepth(editor, id),
      stale: hasStaleInputs(editor, node),
      next: getEdges(editor).filter((edge) => edge.from.nodeId === id).map((edge) => ({ card: edge.to.nodeId, image: edge.pick?.src ?? null })),
      agent: generateAgent(mode, node.props.agents[mode]),
      ...(mode === 'image' ? { generator: compare ? 'both' : imageGeneratorFor(generateAgent(mode, node.props.agents[mode]).model), briefingMode: node.props.briefingMode } : {}),
      memory: node.props.memory, selfCheck: node.props.selfCheck,
      session: node.props.session ? { engine: node.props.session.engine, mode: node.props.session.mode, model: node.props.session.model, runs: node.props.session.runs } : null,
    } : {}),
    images: images.map((image) => image.src),
    runs: runs.map((run) => ({
      id: run.id, at: run.at ? new Date(run.at).toISOString() : null, mode: run.mode, ...(run.transparent ? { transparent: true } : {}),
      images: run.images.map((image) => image.src), ...(run.agent ? { agent: run.agent } : {}), ...(run.brief ? { brief: run.brief } : {}),
    })),
  }
}

function addDesignShape(editor: Editor, args: Args, type: 'design-rect' | 'design-ellipse') {
  const w = optionNumber(args.w, 'w', 1) ?? 100
  const h = optionNumber(args.h, 'h', 1) ?? 100
  const opacity = optionNumber(args.opacity, 'opacity', 0, 1)
  const id = createShapeId()
  const props = { w, h, ...designProps(args, type) }
  editor.markHistoryStoppingPoint('Designform hinzufügen')
  editor.createShape({ id, type, ...place(editor, args, w, h), opacity, props })
  return created(editor, id)
}

function normalizeId(ref: string): TLShapeId {
  return (ref.startsWith('shape:') ? ref : `shape:${ref}`) as TLShapeId
}

/** Resolve a shape by id ("shape:abc" or "abc") or a frame/html shape by name (case-insensitive). */
export function resolveShape(editor: Editor, ref: string): TLShape {
  const byId = editor.getShape(normalizeId(ref))
  if (byId) return byId
  const needle = ref.trim().toLowerCase()
  const shapes = [...editor.getCurrentPageShapes()]
  const match =
    shapes.find((s) => s.type === 'frame' && (s.props as { name: string }).name.trim().toLowerCase() === needle) ??
    shapes.find((s) => s.type === 'html' && (s.props as { title: string }).title.trim().toLowerCase() === needle)
  if (!match) throw new Error(`No shape or frame named "${ref}" on this page`)
  return match
}

function shapeText(editor: Editor, shape: TLShape): string | undefined {
  const props = shape.props as Record<string, unknown>
  if (props.richText) return renderPlaintextFromRichText(editor, props.richText as never)
  if (shape.type === 'frame') return props.name as string
  return editor.getShapeUtil(shape).getText(shape)
}

/**
 * Pick a position (in parent space) for a new w×h item.
 * Inside a frame: fill rows left→right. On the page: right of all existing content.
 */
function place(editor: Editor, args: Args, w: number, h: number): { x: number; y: number; parentId?: TLParentId } {
  const frameRef = str(args.frame)
  const x = num(args.x)
  const y = num(args.y)

  if (frameRef) {
    const frame = resolveShape(editor, frameRef)
    if (frame.type !== 'frame') throw new Error(`"${frameRef}" is not a frame`)
    const parentId = frame.id
    if (x !== undefined && y !== undefined) return { x, y, parentId }
    const fw = (frame.props as { w: number }).w
    const children = editor.getSortedChildIdsForParent(frame.id).flatMap((id) => {
      const s = editor.getShape(id)
      if (!s || s.type === 'pipeline-connection') return []
      const b = editor.getShapeGeometry(s).bounds
      return [{ left: s.x, top: s.y, right: s.x + b.w, bottom: s.y + b.h }]
    })
    if (!children.length) return { x: FRAME_PAD, y: FRAME_PAD, parentId }
    const lastRowTop = Math.max(...children.map((c) => c.top))
    const row = children.filter((c) => c.bottom > lastRowTop)
    const nextX = Math.max(...row.map((c) => c.right)) + GAP / 2
    if (nextX + w <= fw - FRAME_PAD) return { x: nextX, y: lastRowTop, parentId }
    return { x: FRAME_PAD, y: Math.max(...children.map((c) => c.bottom)) + GAP / 2, parentId }
  }

  if (x !== undefined && y !== undefined) return { x, y }
  const bounds = editor.getCurrentPageBounds()
  if (!bounds) return { x: 0, y: 0 }
  return { x: bounds.maxX + GAP, y: bounds.minY }
}

function created(editor: Editor, id: TLShapeId) {
  const shape = editor.getShape(id)!
  const b = editor.getShapePageBounds(id)!
  return { id, type: shape.type, x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.w), h: Math.round(b.h) }
}

/** A note as agents see it (images by asset URL; the client adds their files). */
const noteInfo = (note: Note) => ({
  id: note.id, pad: padOfNote(note), text: note.text, ...(note.by ? { by: note.by } : {}), ...(note.collapsed ? { collapsed: true } : {}),
  at: note.at ? new Date(note.at).toISOString() : null,
  images: note.images.map((image) => image.src),
})

/** Images for a note: uploaded files/asset URLs (`images`) and canvas shapes (`shapes`: images as they are, others rendered). */
async function noteImages(editor: Editor, board: string, args: Args): Promise<NoteImage[]> {
  const given = Array.isArray(args.images) ? args.images : []
  const shapes = Array.isArray(args.shapes) ? args.shapes.flatMap((ref) => typeof ref === 'string' ? [resolveShape(editor, ref).id] : []) : []
  if (given.length + shapes.length > MAX_NOTE_IMAGES) throw new Error(`Höchstens ${MAX_NOTE_IMAGES} Bilder pro Notiz.`)
  const images: NoteImage[] = []
  for (const entry of given) {
    const image = entry as { src?: unknown; w?: unknown; h?: unknown; name?: unknown }
    const src = str(image.src)
    if (!src?.startsWith('/assets/')) throw new Error('Bilder als Datei, /assets/-URL oder Bild-ID angeben.')
    const w = num(image.w)
    const h = num(image.h)
    images.push({ src, ...(w && h ? { w, h } : await imageSize(src)), ...(str(image.name) ? { name: str(image.name) } : {}) })
  }
  if (shapes.length) images.push(...await selectionImages(editor, board, shapes))
  return images
}

/** A notepad by id or name; an unknown name creates it (so `add node notes --pad Logo` just works). */
function notepadFor(editor: Editor, ref: unknown) {
  const wanted = str(ref)?.trim()
  if (!wanted) return findPad(editor, undefined)
  try {
    return findPad(editor, wanted)
  } catch {
    return createPad(editor, wanted)
  }
}

const noteAuthor = (value: unknown) => str(value)?.trim().slice(0, 24) || undefined

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve((reader.result as string).split(',')[1] ?? '')
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

const commands: Record<string, (editor: Editor, args: Args, board: string) => unknown | Promise<unknown>> = {
  taste: tasteCommand,
  list(editor) {
    const page = editor.getCurrentPage()
    const shapes = [...editor.getCurrentPageShapes()].map((s) => {
      const b = editor.getShapePageBounds(s.id)
      const parent = s.parentId.startsWith('shape:') ? editor.getShape(s.parentId as TLShapeId) : undefined
      const props = s.props as Record<string, unknown>
      const design = s.type === 'frame' ? frameDesign(s)
        : s.type === 'design-rect' || s.type === 'design-ellipse' ? s.props : undefined
      return {
        id: s.id,
        type: s.type,
        ...(s.meta.taste ? { taste: s.meta.taste } : {}),
        ...(typeof s.meta.note === 'string' && s.meta.note.trim() ? { note: s.meta.note.trim() } : {}),
        ...(typeof s.meta.division === 'string' && s.meta.division.trim() ? { division: s.meta.division.trim() } : {}),
        kind: s.type === 'pipeline-node' ? s.props.kind : undefined,
        parent: parent ? (parent.type === 'frame' ? `frame:${(parent.props as { name: string }).name}` : parent.id) : null,
        ...(isArea(s) ? { area: true } : {}),
        ...(!isArea(s) && areaOf(editor, s.id) ? { inArea: (editor.getShape(areaOf(editor, s.id)!)!.props as { name: string }).name } : {}),
        ...(s.type === 'pipeline-node' && s.props.kind === 'notes' ? { pad: padOfCard(editor, s) } : {}),
        x: Math.round(b?.x ?? s.x),
        y: Math.round(b?.y ?? s.y),
        w: Math.round(b?.w ?? 0),
        h: Math.round(b?.h ?? 0),
        text: shapeText(editor, s) || undefined,
        ...(design ? {
          fill: design.fill, fillOpacity: design.fillOpacity,
          ...('stroke' in design ? { stroke: design.stroke, strokeWidth: design.strokeWidth } : {}),
          ...('radius' in design ? { radius: design.radius } : {}),
          opacity: s.opacity, rotation: s.rotation * 180 / Math.PI,
        } : {}),
        src:
          (props.src as string | undefined) ||
          (props.assetId ? (editor.getAsset(props.assetId as TLAssetId)?.props as { src?: string } | undefined)?.src : undefined) ||
          undefined,
      }
    })
    return { page: page.name, count: shapes.length, shapes }
  },

  async screenshot(editor, args) {
    const targets = (args.targets as string[] | undefined)?.filter(Boolean) ?? []
    const ids = targets.length
      ? targets.map((t) => resolveShape(editor, t).id)
      : [...editor.getCurrentPageShapeIds()]
    if (!ids.length) throw new Error('Nothing on the canvas to screenshot')
    const bounds = Box.Common(ids.map((id) => editor.getShapePageBounds(id)!).filter(Boolean))
    const maxSide = num(args.maxSide) ?? 2400
    const scale = num(args.scale) ?? Math.min(2, maxSide / Math.max(bounds.w, bounds.h, 1))
    const { blob, width, height } = await renderDesignImage(editor, ids, {
      format: 'png',
      background: true,
      padding: num(args.padding) ?? 32,
      scale,
      pixelRatio: 1,
    })
    return { width, height, base64: await blobToBase64(blob) }
  },

  async export(editor, args, board) {
    const target = resolveShape(editor, str(args.id) ?? '')
    const format = exportFormats.find((value) => value === (args.format ?? 'png'))
    const scale = exportScales.find((value) => value === (num(args.scale) ?? (args.scale === undefined ? 1 : undefined)))
    if (!format || !scale) throw new Error('PNG oder SVG und eine Exportgröße von 1, 2 oder 3 angeben.')
    const { blob, width, height, filename, path } = await exportDesign(editor, board, [target.id], format, scale)
    return { width, height, filename, path, base64: args.copy ? await blobToBase64(blob) : undefined }
  },

  focus(editor, args) {
    const targets = (args.targets as string[] | undefined)?.filter(Boolean) ?? []
    const ids = targets.length ? targets.map((t) => resolveShape(editor, t).id) : [...editor.getCurrentPageShapeIds()]
    const bounds = Box.Common(ids.map((id) => editor.getShapePageBounds(id)!).filter(Boolean))
    editor.zoomToBounds(bounds, { inset: 64, animation: { duration: 400 } })
    return { ok: true }
  },

  async 'add-image'(editor, args) {
    const src = str(args.src)
    if (!src) throw new Error('add-image needs src')
    const nw = num(args.naturalW)
    const nh = num(args.naturalH)
    const natural = nw && nw > 0 && nh && nh > 0 ? { w: nw, h: nh } : await imageSize(src)
    const w = num(args.w) ?? Math.min(natural.w, 800)
    const h = Math.round((natural.h / natural.w) * w)
    const mimeType = str(args.mimeType) ?? (/\.svg($|\?)/i.test(src) ? 'image/svg+xml' : undefined)
    const id = placeImage(editor, { src, ...natural }, place(editor, args, w, h), w,
      { name: str(args.name), mimeType })
    return created(editor, id)
  },

  async 'add-node'(editor, args) {
    const kind = NODE_KINDS.find((kind) => kind === args.type)
    if (!kind) throw new Error(`Unbekannte Karte. Erlaubt: ${MENU_KINDS.join(', ')}`)
    const { w, h } = NODE_DEFS[kind]
    const settings = await withPresetDefaults(editor, args, nodeSettings(args))
    if (kind === 'generate' && settings.mode === 'svg' && args.transparent === undefined && settings.transparent === undefined) {
      settings.transparent = true
    }
    // Agent cards: `model` (id from shared/agents.ts, or the older 'claude' | 'astra' as `agent`) and `effort`.
    if (kind === 'generate') Object.assign(settings, generateAgentSettings(args, settings.mode ?? 'image', {}))
    const wanted = kind === 'generate' ? undefined : args.model ?? args.agent
    if ((wanted !== undefined || args.effort !== undefined) && kind !== 'agent' && kind !== 'generate') {
      throw new Error('--model/--effort gelten nur für Agent- und Generieren-Karten.')
    }
    let agent: { model: string; effort: typeof DEFAULT_AGENT.effort } | undefined
    if (kind === 'agent' && (wanted !== undefined || args.effort !== undefined)) {
      const base = preferredAgent()
      const known = wanted !== undefined ? resolveAgentModel(wanted) : resolveAgentModel(base.model)
      if (!known) throw new Error(`Unbekanntes Modell. Erlaubt: ${AGENT_MODELS.map((model) => model.id).join(', ')}`)
      if (args.effort !== undefined && !isEffortFor(known.provider, args.effort)) {
        throw new Error(`Unbekannter Denkaufwand für ${known.label}. Erlaubt: ${agentEfforts(known.provider).map((effort) => effort.id).join(', ')}`)
      }
      const effort = isEffortFor(known.provider, args.effort)
        ? args.effort
        : clampAgentEffort(known.provider, wanted !== undefined ? DEFAULT_AGENT.effort : base.effort)
      agent = { model: known.id, effort }
    }
    editor.markHistoryStoppingPoint('Karte hinzufügen')
    if (args.pad !== undefined && kind !== 'notes') throw new Error('--pad gilt nur für Notizblock-Karten.')
    if ((args.project !== undefined || args.thread !== undefined) && kind !== 'agent') {
      throw new Error('--project/--thread gelten nur für Agent-Karten.')
    }
    const project = kind === 'agent' ? str(args.project) : undefined
    const divisionMeta = kind === 'agent' ? str(args.division) : undefined
    const threadId = kind === 'agent' ? str(args.thread) : undefined
    const briefing = threadId && threadId !== 'none' ? { thread: threadId, at: Date.now() } : undefined
    const id = createNode(editor, kind, place(editor, args, w, h), { prompt: str(args.prompt) ?? '', ...settings, agent: agent ?? undefined, project, divisionMeta, ...(briefing ? { briefing } : {}) })
    if (kind === 'notes') setCardPad(editor, id, notepadFor(editor, args.pad).id)
    return { ...created(editor, id), kind, ...(kind === 'notes' ? { pad: findPad(editor, padOfCard(editor, editor.getShape(id))) } : {}) }
  },

  connect(editor, args) {
    const from = resolveShape(editor, str(args.from) ?? '')
    const to = resolveShape(editor, str(args.to) ?? '')
    if (!isNode(to)) throw new Error('Das Ziel (--to) muss eine Karte sein, z. B. „Bild generieren“.')
    const pick = args.image === undefined ? null : shownResult(from, args.image)
    editor.markHistoryStoppingPoint('Verbinden')
    const edgeId = connectNodes(editor, from, to, str(args.fromPort), str(args.toPort), pick)
    if (args.role !== undefined && to.props.kind === 'generate') {
      if (!isRefRole(args.role)) throw new Error('--role: auto, subject, style, composition, edit oder texture.')
      const nextMap: Record<string, RefRole> = { ...refRolesOf(to) }
      if (args.role === 'auto') delete nextMap[edgeId]
      else nextMap[edgeId] = args.role
      editor.updateShape({ id: to.id, type: 'pipeline-node', meta: { refRoles: nextMap } })
    }
    return created(editor, edgeId)
  },

  /** Next chain step: a new card right of `id`, fed with result `image` (1-based) of its shown run. */
  chain(editor, args, board) {
    const node = resolveShape(editor, str(args.id) ?? '')
    if (!isNode(node) || node.props.kind !== 'generate') throw new Error('Eine „Bild generieren“-Karte angeben.')
    const image = shownResult(node, args.image ?? 1)
    const mode: ChainMode = args.mode === 'variants' || args.mode === 'refine' ? args.mode : 'develop'
    if (args.mode !== undefined && args.mode !== mode) throw new Error('--mode: develop, variants oder refine.')
    const prompt = str(args.prompt) ?? ''
    if (mode === 'refine' && !prompt.trim()) throw new Error('Für --mode refine die Änderung als --prompt angeben.')
    editor.markHistoryStoppingPoint('Weiterentwickeln')
    const id = chainFrom(editor, node, image, chainPrompt(mode, node, prompt))
    if (!id) throw new Error('Folgekarte konnte nicht angelegt werden.')
    const runId = mode !== 'develop' || args.run === true ? startPipeline(editor, board, id) : undefined
    return { ...nodeInfo(editor, id), ...(runId ? { runId } : {}) }
  },

  disconnect(editor, args) {
    const to = resolveShape(editor, str(args.to) ?? '')
    const from = str(args.from) ? resolveShape(editor, str(args.from)!).id : undefined
    const edges = incomingEdges(editor, to.id).filter((edge) => !from || edge.from.nodeId === from)
    editor.markHistoryStoppingPoint('Verbindung lösen')
    editor.deleteShapes(edges.map((edge) => edge.id))
    return { removed: edges.map((edge) => edge.id) }
  },

  async 'node-set'(editor, args) {
    const node = resolveShape(editor, str(args.id) ?? '')
    if (!isNode(node)) throw new Error('Eine Karte angeben.')
    const settings = await withPresetDefaults(editor, args, nodeSettings(args))
    if (node.props.kind === 'generate' && settings.mode === 'svg' && node.props.mode !== 'svg' && args.transparent === undefined && settings.transparent === undefined) {
      settings.transparent = true
    }
    if (node.props.kind === 'generate') Object.assign(settings, generateAgentSettings(args, settings.mode ?? node.props.mode, node.props.agents))
    else if (args.model !== undefined || args.effort !== undefined) throw new Error('--model/--effort: bei Agent-Karten beim Anlegen, sonst nur für Generieren-Karten.')
    if ((args.project !== undefined || args.thread !== undefined) && node.props.kind !== 'agent') {
      throw new Error('--project/--thread gelten nur für Agent-Karten.')
    }
    const threadArg = node.props.kind === 'agent' ? str(args.thread) : undefined
    if (threadArg !== undefined) settings.briefing = threadArg === 'none' || !threadArg ? null : { thread: threadArg, at: Date.now() }
    const projectArg = node.props.kind === 'agent' && args.project !== undefined ? (str(args.project) ?? '') : undefined
    const agentDivArg = node.props.kind === 'agent' && args.division !== undefined ? (str(args.division) ?? '') : undefined
    const metaUpdates: Record<string, string | Record<string, RefRole>> = {}
    if (projectArg !== undefined) metaUpdates.project = projectArg === 'none' ? '' : projectArg
    if (agentDivArg !== undefined) metaUpdates.division = agentDivArg === 'none' ? '' : agentDivArg
    if (node.props.kind === 'generate' && args.refRoles && typeof args.refRoles === 'object' && !Array.isArray(args.refRoles)) {
      const nextMap: Record<string, RefRole> = { ...refRolesOf(node) }
      for (const [key, val] of Object.entries(args.refRoles as Record<string, unknown>)) {
        if (!isRefRole(val)) throw new Error(`Ungültige Referenz-Rolle „${String(val)}“. Erlaubt: auto, subject, style, composition, edit, texture.`)
        const resolved = /^shape:/.test(key) ? key : resolveShape(editor, key).id
        if (val === 'auto') delete nextMap[resolved]
        else nextMap[resolved] = val
      }
      metaUpdates.refRoles = nextMap
    }
    const meta = Object.keys(metaUpdates).length ? metaUpdates : undefined
    const props = { ...settings, ...(typeof args.prompt === 'string' ? { prompt: args.prompt } : {}) }
    editor.markHistoryStoppingPoint('Karte bearbeiten')
    editor.updateShape({ id: node.id, type: 'pipeline-node', props, ...(meta ? { meta } : {}) })
    return nodeInfo(editor, node.id)
  },

  node(editor, args) {
    const node = resolveShape(editor, str(args.id) ?? '')
    if (!isNode(node)) throw new Error('Eine Karte angeben.')
    return nodeInfo(editor, node.id)
  },

  run(editor, args, board) {
    const node = resolveShape(editor, str(args.id) ?? '')
    if (!isNode(node)) throw new Error('Eine „Bild generieren“-Karte angeben.')
    return { runId: startPipeline(editor, board, node.id, args.chain === true) }
  },

  /** Puts results of a generate card on the canvas: all of the shown run, or `--index n` (1-based). */
  place(editor, args) {
    const node = resolveShape(editor, str(args.id) ?? '')
    if (!isNode(node) || node.props.kind !== 'generate') throw new Error('Eine „Bild generieren“-Karte angeben.')
    const run = node.props.runs[shownRunIndex(node.props)]
    if (!run?.images.length) throw new Error('Diese Karte hat noch keine Ergebnisse.')
    const index = optionNumber(args.index, 'index', 1, run.images.length)
    editor.markHistoryStoppingPoint('Ergebnisse platzieren')
    const ids = placeResults(editor, node, index ? [run.images[index - 1]] : run.images, run.prompt)
    return { shapes: ids.map((id) => created(editor, id)) }
  },

  /** Uploads happen in the CLI; this places an image (by URL) left of a card and wires it in as reference. */
  async 'add-reference'(editor, args) {
    const node = resolveShape(editor, str(args.id) ?? '')
    if (!isNode(node) || node.props.kind !== 'generate') throw new Error('Eine „Bild generieren“-Karte angeben.')
    const src = str(args.src)
    if (!src) throw new Error('add-reference braucht src.')
    const size = await imageSize(src)
    const current = editor.getShape(node.id)
    if (!isNode(current)) throw new Error('Die Karte wurde inzwischen gelöscht.')
    editor.markHistoryStoppingPoint('Referenz hinzufügen')
    const id = addReferenceImage(editor, current, { src, ...size }, { name: str(args.name), mimeType: str(args.mimeType) ?? null })
    if (!id) throw new Error('Referenz konnte nicht angelegt werden.')
    if (args.role !== undefined) {
      if (!isRefRole(args.role)) throw new Error('--role: auto, subject, style, composition, edit oder texture.')
      if (args.role !== 'auto') {
        const latest = editor.getShape(node.id)
        if (isNode(latest)) {
          editor.updateShape({ id: node.id, type: 'pipeline-node', meta: { refRoles: { ...refRolesOf(latest), [id]: args.role } } })
        }
      }
    }
    return created(editor, id)
  },

  /**
   * „Hintergrund entfernen“: `local` cuts out a flat background in place (free); `ai` starts a
   * generate card with the image as reference and a transparent background (GPT Image).
   */
  async 'remove-background'(editor, args, board) {
    const shape = resolveShape(editor, str(args.id) ?? '')
    if (shape.type !== 'image') throw new Error('Nur Bilder lassen sich freistellen.')
    if (args.method === 'ai') {
      const { card, runId } = cutoutWithAi(editor, board, shape.id)
      return { ...nodeInfo(editor, card), runId }
    }
    if (args.method !== undefined && args.method !== 'local') throw new Error('--method: local oder ai.')
    const tolerance = optionNumber(args.tolerance, 'tolerance', 0, 100)
    return cutoutImage(editor, board, shape.id, { tolerance, holes: optionSwitch(args.holes, 'holes') ?? false })
  },

  /** Applies a hex colour to shapes (fill of design shapes/frames, colour of text/notes/sketches, monochrome SVGs). */
  async 'apply-color'(editor, args, board) {
    const hex = normalizeHex(str(args.hex) ?? '')
    if (!hex) throw new Error('Einen Hexwert angeben, z. B. #0D99FF.')
    const refs = (args.ids as string[] | undefined)?.filter(Boolean) ?? []
    const shapes = refs.length ? refs.map((ref) => resolveShape(editor, ref)) : editor.getSelectedShapes()
    if (!shapes.length) throw new Error('Keine Ebenen angegeben und nichts ausgewählt.')
    const direct = applyColor(editor, hex, shapes)
    const svgChanged = await recolorSvgShapes(editor, hex, shapes, board)
    return { hex, changed: direct + svgChanged }
  },

  'extract-palette'(editor, args) {
    const ref = str(args.id)
    const shapes = ref ? [resolveShape(editor, ref)] : editor.getSelectedShapes()
    if (shapes.length !== 1 || shapes[0].type !== 'image') throw new Error('Genau ein Bild angeben oder auswählen.')
    return extractImagePalette(editor, shapes[0])
  },

  /** Lays out a palette of the board's brand kit as a swatch frame. */
  async 'place-palette'(editor, args) {
    const ref = (str(args.palette) ?? '').toLowerCase()
    const kit = await loadBrandKit(boardKitName(editor), true)
    const palette = kit.palettes.find((p) => p.id === ref) ?? kit.palettes.find((p) => p.name.toLowerCase() === ref)
    if (!palette) throw new Error(`Palette „${ref}“ nicht gefunden. Vorhanden: ${kit.palettes.map((p) => p.id).join(', ') || '–'}`)
    const x = num(args.x)
    const y = num(args.y)
    return created(editor, placePalette(editor, palette, x !== undefined && y !== undefined ? { x, y } : undefined))
  },

  /** The board's linked T3 Code project path; `--set <path|name|none>` updates it. */
  'board-project'(editor, args) {
    if (args.set !== undefined) {
      const next = str(args.set) ?? ''
      setBoardProject(editor, next === 'none' ? '' : next)
    }
    return { project: boardProjectMeta(editor) || null }
  },

  /** The board's brand kit name; `--set <kit>` switches the board to another kit. */
  'brand-kit'(editor, args) {
    const next = str(args.set)
    if (next) {
      if (!isBrandKitName(next)) throw new Error('Ungültiger Marken-Kit-Name.')
      const meta = editor.getDocumentSettings().meta
      editor.updateDocumentSettings({ meta: { ...meta, brandKit: next } })
    }
    return { kit: boardKitName(editor) }
  },

  /**
   * The board's notepads and the notes of one (`pad`: id or name; default the main notepad;
   * `all`: every notepad), oldest first, plus the Notizblock cards showing it.
   */
  notes(editor, args) {
    const pads = getPads(editor).map((pad) => ({ ...pad, notes: getNotes(editor, pad.id).length, cards: notesCards(editor, pad.id) }))
    if (str(args.pad) === 'all') return { pads, notes: pads.flatMap((pad) => getNotes(editor, pad.id).map(noteInfo)) }
    const pad = findPad(editor, str(args.pad))
    return { pads, pad, notes: getNotes(editor, pad.id).map(noteInfo), cards: notesCards(editor, pad.id) }
  },

  /** A new note with text and/or images in `pad` (`by`: author label such as „Claude“). */
  async 'notes-add'(editor, args, board) {
    const text = typeof args.text === 'string' ? args.text : ''
    const images = await noteImages(editor, board, args)
    if (!text.trim() && !images.length) throw new Error('Text oder Bilder für die Notiz angeben.')
    return noteInfo(addNote(editor, { text, images, by: noteAuthor(args.by), pad: findPad(editor, str(args.pad)).id }))
  },

  /** Attaches images (files, asset URLs, canvas shapes) to a note. */
  async 'notes-attach'(editor, args, board) {
    const id = str(args.id)
    if (!id) throw new Error('Eine Notiz-ID angeben (notes listet sie).')
    return noteInfo(attachToNote(editor, id, await noteImages(editor, board, args)))
  },

  'notes-update'(editor, args) {
    const id = str(args.id)
    if (!id) throw new Error('Eine Notiz-ID angeben (notes listet sie).')
    const change: Partial<Pick<Note, 'text' | 'by' | 'collapsed' | 'pad'>> = {}
    if (typeof args.text === 'string') change.text = args.text
    if (typeof args.collapsed === 'boolean') change.collapsed = args.collapsed
    if (args.by !== undefined) change.by = noteAuthor(args.by === 'none' ? '' : args.by) ?? ''
    // `pad` moves the note into another notepad.
    if (str(args.pad)) change.pad = findPad(editor, str(args.pad)).id
    return noteInfo(updateNote(editor, id, change))
  },

  'notes-remove'(editor, args) {
    const id = str(args.id)
    if (!id) throw new Error('Eine Notiz-ID angeben (notes listet sie).')
    removeNote(editor, id)
    return { removed: id }
  },

  /** Shows the card of a notepad – or puts one on the canvas (to wire it to generate or agent cards). */
  'notes-card'(editor, args) {
    const pad = findPad(editor, str(args.pad))
    return { ...created(editor, showNotesCard(editor, { select: false, pad: pad.id })), pad }
  },

  /** Notepads: `action` new (name), rename (pad, name) or rm (pad – deletes its notes and cards). */
  'notes-pad'(editor, args) {
    const action = str(args.action)
    const name = str(args.name)?.trim()
    if (action === 'new') return createPad(editor, name || 'Notizblock')
    const pad = findPad(editor, str(args.pad) ?? '')
    if (!str(args.pad)) throw new Error('Einen Notizblock angeben (pad: ID oder Name).')
    if (action === 'rename') {
      if (!name) throw new Error('Einen neuen Namen angeben.')
      return renamePad(editor, pad.id, name)
    }
    if (action === 'rm') {
      const notes = getNotes(editor, pad.id).length
      removePad(editor, pad.id)
      return { removed: pad, notes }
    }
    throw new Error('notes pad new|rename|rm')
  },

  /** A note into a generation: its text as prompt, its images as references (`card` or a new card). */
  'notes-generate'(editor, args) {
    const id = str(args.id)
    if (!id) throw new Error('Eine Notiz-ID angeben (notes listet sie).')
    const card = str(args.card) ? resolveShape(editor, str(args.card)!).id : undefined
    return nodeInfo(editor, noteToGenerator(editor, id, card))
  },

  /** Bereiche (working areas = top-level frames marked as area), left to right. */
  areas(editor) {
    return {
      areas: getAreas(editor).map((area) => ({
        id: area.id, name: area.name, x: Math.round(area.bounds.x), y: Math.round(area.bounds.y), w: Math.round(area.bounds.w), h: Math.round(area.bounds.h),
        shapes: areaContentCount(editor, area.id),
        notepads: [...new Set(notesCards(editor).filter((card) => areaOf(editor, card) === area.id).map((card) => padOfCard(editor, editor.getShape(card))))]
          .map((pad) => findPad(editor, pad)),
      })),
    }
  },

  /** A new Bereich: around `ids` (moved into it), at x/y/w/h, or empty right of the others. `notes`: with its own notepad. */
  'area-add'(editor, args) {
    const ids = Array.isArray(args.ids) ? args.ids.flatMap((ref) => typeof ref === 'string' ? [resolveShape(editor, ref).id] : []) : []
    const [x, y, w, h] = [num(args.x), num(args.y), num(args.w), num(args.h)]
    const bounds = x !== undefined && y !== undefined ? new Box(x, y, w ?? AREA_SIZE.w, h ?? AREA_SIZE.h) : undefined
    editor.markHistoryStoppingPoint('Bereich anlegen')
    const id = createArea(editor, { name: str(args.name), ids, bounds })
    const name = (editor.getShape(id)!.props as { name: string }).name
    let notes: { card: TLShapeId; pad: { id: string; name: string } } | undefined
    if (args.notes === true) {
      const pad = createPad(editor, name)
      const card = createNode(editor, 'notes', { x: FRAME_PAD, y: FRAME_PAD, parentId: id })
      setCardPad(editor, card, pad.id)
      notes = { card, pad }
    }
    return { ...created(editor, id), name, ...(notes ? { notes } : {}) }
  },

  'area-rename'(editor, args) {
    const area = findArea(editor, str(args.id) ?? '')
    const name = str(args.name)?.trim()
    if (!name) throw new Error('Einen neuen Namen angeben.')
    editor.markHistoryStoppingPoint('Bereich umbenennen')
    return { id: area.id, name: renameArea(editor, area.id, name) }
  },

  /** Dissolves a Bereich; its contents stay on the board unless `withContents`. */
  'area-rm'(editor, args) {
    const area = findArea(editor, str(args.id) ?? '')
    editor.markHistoryStoppingPoint('Bereich auflösen')
    removeArea(editor, area.id, { withContents: args.withContents === true })
    return { removed: area.id, name: area.name, contents: args.withContents === true ? 'gelöscht' : 'behalten' }
  },

  /** Turns a top-level frame into a Bereich (`off`: back into a plain frame). */
  'area-mark'(editor, args) {
    const frame = resolveShape(editor, str(args.id) ?? '')
    editor.markHistoryStoppingPoint('Rahmen als Bereich')
    setArea(editor, frame.id, args.off !== true)
    return { id: frame.id, area: args.off !== true }
  },

  /** Moves the view of the tab onto a Bereich. */
  'area-focus'(editor, args) {
    const area = findArea(editor, str(args.id) ?? '')
    focusArea(editor, area.id, { animate: false })
    return { id: area.id, name: area.name }
  },

  /** Tidies one Bereich (`area`: id or name) or the entire board. */
  tidy(editor, args) {
    const area = str(args.area)
    return area ? tidyArea(editor, area) : tidyBoard(editor)
  },

  /** Used by the server's Pinterest sync: places downloaded pins into the source's frame. */
  'place-inspiration'(editor, args) {
    const source = str(args.source)
    const items = Array.isArray(args.items) ? args.items as InspirationPlacement[] : []
    if (!source) throw new Error('place-inspiration braucht source.')
    const { keys, placed } = placeInspiration(editor, source, str(args.frame) ?? 'Inspiration', str(args.url) ?? '', items)
    return { keys, placed }
  },

  /** State of a run started in this tab, with the progress line of the card that is generating. */
  'run-status'(editor, args) {
    const runtime = pipelineRuntime(editor)
    const id = str(args.runId) ?? ''
    const status = runtime.results.get(id)
    if (!status) throw new Error('Pipeline-Lauf nicht gefunden.')
    const active = runtime.active.get().find((run) => run.id === id)
    const jobs = runtime.jobs.get()
    const job = active ? [...active.nodes].map((node) => jobs[node]).find((entry) => entry?.status === 'running' || entry?.status === 'queued') : undefined
    return { ...status, ...(job ? { progress: job.progress ?? (job.status === 'queued' ? 'In Warteschlange …' : 'Generiert …'), elapsedMs: job.elapsedMs } : {}) }
  },

  /** Generations running in this tab (the MCP server keeps its agent tab open while any run). */
  runs(editor) {
    return { runs: pipelineRuntime(editor).active.get().map((run) => ({ id: run.id, cards: [...run.nodes] })) }
  },

  'add-note'(editor, args) {
    const id = createShapeId()
    editor.createShape({
      id,
      type: 'note',
      ...place(editor, args, 200, 200),
      props: {
        richText: toRichText(str(args.text) ?? ''),
        color: optionColor(editor, args.color) ?? 'yellow',
      },
    })
    return created(editor, id)
  },

  'add-text'(editor, args) {
    const id = createShapeId()
    const w = num(args.w)
    editor.createShape({
      id,
      type: 'text',
      ...place(editor, args, w ?? 400, 80),
      props: {
        richText: toRichText(str(args.text) ?? ''),
        font: (str(args.font) ?? 'sans') as TLDefaultFontStyle,
        size: (str(args.size) ?? 'm') as TLDefaultSizeStyle,
        color: optionColor(editor, args.color) ?? 'black',
        ...(w ? { w, autoSize: false } : {}),
      },
    })
    return created(editor, id)
  },

  'add-rect'(editor, args) { return addDesignShape(editor, args, 'design-rect') },

  'add-ellipse'(editor, args) { return addDesignShape(editor, args, 'design-ellipse') },

  'add-frame'(editor, args) {
    const w = num(args.w) ?? 1600
    const h = num(args.h) ?? 1000
    const id = createShapeId()
    const props = { name: str(args.name) ?? 'Rahmen', w, h, ...designProps(args, 'frame') }
    editor.markHistoryStoppingPoint('Rahmen hinzufügen')
    editor.createShape({ id, type: 'frame', ...place(editor, args, w, h), props })
    return created(editor, id)
  },

  async 'html-write'(editor, args, board) {
    const shape = resolveShape(editor, str(args.id) ?? '')
    if (shape.type !== 'html') throw new Error('Eine HTML-Ebene auswählen.')
    await designRequest(board, { action: 'html-write', src: shape.props.src, html: args.html })
    editor.updateShape({ id: shape.id, type: 'html', props: { src: reloadHtmlSource(shape.props.src) } })
    return created(editor, shape.id)
  },
  async 'add-html'(editor, args, board) {
    const size = str(args.size)
    if (size && !Object.hasOwn(htmlSizes, size)) throw new Error('Unbekanntes HTML-Format.')
    const [width, height] = htmlSizes[size as keyof typeof htmlSizes] ?? [800, 600]
    const w = optionNumber(args.w, 'w', 1) ?? width
    const h = optionNumber(args.h, 'h', 1) ?? height
    const src = typeof args.html === 'string' ? (await designRequest<{ src: string }>(board, {
      action: 'html-new', title: args.title, html: args.html,
    })).src : str(args.src)
    if (!src) throw new Error('HTML oder Dateiquelle angeben.')
    const id = createShapeId()
    editor.createShape({
      id,
      type: 'html',
      ...place(editor, args, w, h),
      props: { src, w, h, title: str(args.title) ?? src.split('/').pop() ?? '' },
    })
    return created(editor, id)
  },

  update(editor, args) {
    const shape = resolveShape(editor, str(args.id) ?? '')
    const props: Record<string, unknown> = shape.type === 'design-rect' || shape.type === 'design-ellipse' || shape.type === 'frame'
      ? designProps(args, shape.type) : {}
    const rotation = optionNumber(args.rotation, 'rotation', -Infinity)
    const opacity = optionNumber(args.opacity, 'opacity', 0, 1)
    const p = shape.props as Record<string, unknown>
    if (num(args.w) !== undefined && 'w' in p) props.w = num(args.w)
    if (num(args.h) !== undefined && 'h' in p) props.h = num(args.h)
    if (str(args.text) !== undefined && 'richText' in p) props.richText = toRichText(str(args.text)!)
    if (str(args.name) !== undefined && 'name' in p) props.name = str(args.name)
    if (str(args.title) !== undefined && 'title' in p) props.title = str(args.title)
    if (str(args.src) !== undefined && 'src' in p) props.src = str(args.src)
    if (str(args.color) !== undefined && 'color' in p) props.color = optionColor(editor, args.color)
    const nextMeta = { ...shape.meta } as Record<string, unknown>
    let metaChanged = false
    if (typeof args.note === 'string') {
      const clean = args.note.trim()
      if (clean) nextMeta.note = clean
      else delete nextMeta.note
      metaChanged = true
    }
    if (typeof args.division === 'string') {
      const clean = args.division.trim()
      if (clean) nextMeta.division = clean
      else delete nextMeta.division
      metaChanged = true
    }
    editor.markHistoryStoppingPoint('Ebene bearbeiten')
    editor.updateShape({
      id: shape.id,
      type: shape.type,
      ...(rotation !== undefined ? { rotation: rotation * Math.PI / 180 } : {}),
      ...(opacity !== undefined ? { opacity } : {}),
      ...(num(args.x) !== undefined ? { x: num(args.x) } : {}),
      ...(num(args.y) !== undefined ? { y: num(args.y) } : {}),
      ...(metaChanged ? { meta: nextMeta } : {}),
      props,
    } as never)
    return created(editor, shape.id)
  },

  delete(editor, args) {
    const ids = ((args.ids as string[] | undefined) ?? []).map((ref) => resolveShape(editor, ref).id)
    editor.deleteShapes(ids)
    return { deleted: ids }
  },

  reload(editor, args) {
    // Force-reload an html shape's iframe after its file changed on disk.
    const shape = resolveShape(editor, str(args.id) ?? '')
    if (shape.type !== 'html' || !shape.props.src) throw new Error('Keine HTML-Ebene mit Quelle.')
    editor.updateShape({ id: shape.id, type: 'html', props: { src: reloadHtmlSource(shape.props.src) } })
    return created(editor, shape.id)
  },

  async overview(editor, _args, board) {
    const kit = await loadBrandKit(boardKitName(editor)).catch(() => undefined)
    return buildBoardOverview(editor, board, kit)
  },

  'production-chain'(editor, args) {
    const rawRefs = Array.isArray(args.references) ? args.references : []
    const references = rawRefs.flatMap((entry) => {
      if (typeof entry === 'string') return [{ id: resolveShape(editor, entry).id }]
      if (entry && typeof entry === 'object' && typeof (entry as { id?: unknown }).id === 'string') {
        const obj = entry as { id: string; role?: unknown }
        const role = isRefRole(obj.role) ? obj.role : undefined
        return [{ id: resolveShape(editor, obj.id).id, role }]
      }
      return []
    })
    const mode = isOutputMode(args.mode) ? args.mode : undefined
    const aspect = isAspect(args.aspect) ? args.aspect : undefined
    const x = num(args.x)
    const y = num(args.y)
    return buildProductionChain(editor, {
      references,
      prompt: str(args.prompt),
      division: str(args.division),
      preset: str(args.preset),
      palette: str(args.palette),
      mode,
      aspect,
      compare: typeof args.compare === 'boolean' ? args.compare : undefined,
      effectPreset: str(args.effectPreset),
      position: x !== undefined && y !== undefined ? { x, y } : undefined,
    })
  },

  adapt(editor, args) {
    const rawIds = Array.isArray(args.ids) ? args.ids.map(String) : []
    const ids = rawIds.length ? rawIds.map((ref) => resolveShape(editor, ref).id) : editor.getSelectedShapeIds()
    const mode = args.mode === 'ui-study' ? 'ui-study' : 'adapt'
    return openAdaptAgent(editor, ids, { note: str(args.note), division: str(args.division), mode })
  },

  review(editor, args) {
    const rawIds = Array.isArray(args.ids) ? args.ids.map(String) : []
    const rawRefs = Array.isArray(args.references) ? args.references.map(String) : []
    const ids = rawIds.length ? rawIds.map((ref) => resolveShape(editor, ref).id) : editor.getSelectedShapeIds()
    const references = rawRefs.map((ref) => resolveShape(editor, ref).id)
    return openReviewAgent(editor, ids, { note: str(args.note), division: str(args.division), references })
  },

  'effect-open'(editor, args) {
    const shape = resolveShape(editor, str(args.id) ?? '')
    const id = openEffectStudio(editor, shape.id, str(args.preset))
    return nodeInfo(editor, id)
  },

  'effect-set'(editor, args) {
    const node = resolveShape(editor, str(args.id) ?? '')
    if (!isNode(node) || node.props.kind !== 'effect') throw new Error('Eine Effekt-Studio-Karte angeben.')
    const { id: _id, ...patch } = args
    editor.markHistoryStoppingPoint('Effekt anpassen')
    updateEffectParams(editor, node.id, patch)
    return nodeInfo(editor, node.id)
  },

  async 'effect-render'(editor, args, board) {
    const node = resolveShape(editor, str(args.id) ?? '')
    if (!isNode(node) || node.props.kind !== 'effect') throw new Error('Eine Effekt-Studio-Karte angeben.')
    return await renderEffectCard(editor, board, node.id, {
      place: args.place === true,
      maxSide: optionNumber(args.maxSide, 'maxSide', 128, 4096) ?? 2200,
    })
  },

  async 'effect-embed'(editor, args, board) {
    const node = resolveShape(editor, str(args.id) ?? '')
    if (!isNode(node) || node.props.kind !== 'effect') throw new Error('Eine Effekt-Studio-Karte angeben.')
    return await embedEffectAsHtml(editor, board, node.id)
  },

  async 'effect-save-preset'(editor, args) {
    const node = resolveShape(editor, str(args.id) ?? '')
    if (!isNode(node) || node.props.kind !== 'effect') throw new Error('Eine Effekt-Studio-Karte angeben.')
    return await saveEffectPresetToBrand(editor, node.id, str(args.name) ?? '', str(args.subtitle) ?? '')
  },

  'effect-export'(editor, args) {
    const node = resolveShape(editor, str(args.id) ?? '')
    if (!isNode(node) || node.props.kind !== 'effect') throw new Error('Eine Effekt-Studio-Karte angeben.')
    const params = effectParamsOf(node)
    const input = effectInputImage(editor, node.id)
    return {
      id: node.id,
      preset: params.preset,
      mode: params.mode,
      html: buildEffectWebSnippet(params, str(args.imageSrc) ?? input?.src ?? '/assets/motif.png'),
    }
  },
}

export async function runCommand(editor: Editor, board: string, cmd: string, args: Args): Promise<unknown> {
  const fn = commands[cmd]
  if (!fn) throw new Error(`Unknown command "${cmd}". Known: ${Object.keys(commands).join(', ')}`)
  return await fn(editor, args, board)
}
