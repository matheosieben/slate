import { atom, type Editor, type TLShapeId } from 'tldraw'
import { brandPromptParts } from '../../shared/brand'
import { DEFAULT_IMAGE_AGENTS, generateAgent, imageGeneratorLabel, MAX_IMAGE_REFS, type GenerateJob, type ImageCount, type PipelineImage, type RefRole } from '../../shared/pipeline'
import { boardKitName, loadBrandKit } from '../brand/store'
import { incomingEdges, outgoingEdges } from './connections'
import { generateImages } from './generation'
import { getNotes, notesImages, notesText, padOfCard } from '../notes/model'
import { renderEffectCard } from '../effects/actions'
import { isNode, MAX_RUNS, nodeSize, refRolesOf, sourceValue, type NodeProps, type NodeRun, type PipelineNode } from './model'

type Value = string | PipelineImage[]
type UpstreamRuns = NonNullable<NodeRun['upstreamRuns']>
type RunStatus = 'running' | 'done' | 'error' | 'cancelled'
/** `warnings`: caveats of finished jobs, e.g. an image that stayed opaque despite `transparent`. */
export type RunResult = { status: RunStatus; images?: string[]; error?: string; warnings?: string[] }
type ActiveRun = { id: string; abort: AbortController; nodes: Set<TLShapeId> }

const texts = (values: Value[]) => values.flatMap((value) => typeof value === 'string' && value.trim() ? [value.trim()] : [])
const images = (values: Value[]) => values.flatMap((value) => Array.isArray(value) ? value : [])

/** A Notizblock card feeds its notepad's texts (output `text`) or images (output `images`). */
const notesValue = (editor: Editor, card: TLShapeId, port: string): Value => {
  const notes = getNotes(editor, padOfCard(editor, editor.getShape(card)))
  return port === 'images' ? notesImages(notes) : notesText(notes)
}

function runtime() {
  return {
    active: atom<ActiveRun[]>('slate pipeline runs', []),
    jobs: atom<Record<string, GenerateJob>>('slate pipeline jobs', {}),
    results: new Map<string, RunResult>(),
  }
}

const runtimes = new WeakMap<Editor, ReturnType<typeof runtime>>()

export function pipelineRuntime(editor: Editor) {
  let state = runtimes.get(editor)
  if (!state) {
    state = runtime()
    runtimes.set(editor, state)
  }
  return state
}

export function cancelPipeline(editor: Editor, run: ActiveRun) {
  run.abort.abort(new DOMException('Generierung wurde abgebrochen.', 'AbortError'))
  const state = pipelineRuntime(editor)
  const jobs = { ...state.jobs.get() }
  for (const id of run.nodes) {
    const job = jobs[id]
    if (job?.status === 'queued' || job?.status === 'running') jobs[id] = { ...job, status: 'cancelled' }
  }
  state.jobs.set(jobs)
}

export function disposePipelines(editor: Editor) {
  for (const run of pipelineRuntime(editor).active.get()) cancelPipeline(editor, run)
}

export function activeRun(editor: Editor, id: TLShapeId) {
  return pipelineRuntime(editor).active.get().find(({ nodes }) => nodes.has(id))
}

/**
 * The prompt, references and brand settings a generate node would send right now
 * (without running upstream generate nodes). Used by the node UI and by agents.
 */
export function describeInputs(editor: Editor, node: PipelineNode) {
  const edges = incomingEdges(editor, node.id)
  const valuesOf = (ids: TLShapeId[], depth: number): Value[] => ids.flatMap((id) => {
    const shape = editor.getShape(id)
    if (!shape || depth > 8) return []
    if (!isNode(shape)) {
      const value = sourceValue(editor, shape)
      return value === undefined ? [] : [value]
    }
    if (shape.props.kind === 'prompt') return [shape.props.prompt]
    // Only the wire's port type matters below: texts keep strings, references keep images.
    if (shape.props.kind === 'notes') return [notesValue(editor, id, 'text'), notesValue(editor, id, 'images')]
    if (shape.props.kind === 'combine') {
      return [texts(valuesOf(incomingEdges(editor, id).map((edge) => edge.from.nodeId), depth + 1)).join('\n\n')]
    }
    return [shape.props.images]
  })
  const promptEdges = edges.filter((edge) => edge.to.portId === 'prompt')
  const refEdges = edges.filter((edge) => edge.to.portId === 'refs')
  return {
    texts: texts(valuesOf(promptEdges.map((edge) => edge.from.nodeId), 0)),
    refs: refEdges.map((edge) => ({ edge, images: edge.pick ? [edge.pick] : images(valuesOf([edge.from.nodeId], 0)) })),
  }
}

function upstreamGenerator(editor: Editor, id: TLShapeId) {
  const shape = editor.getShape(id)
  return isNode(shape) && shape.props.kind === 'generate' ? shape : undefined
}

export function upstreamGenerators(editor: Editor, id: TLShapeId) {
  return incomingEdges(editor, id).flatMap(({ from }) => upstreamGenerator(editor, from.nodeId) ?? [])
}

export function hasStaleInputs(editor: Editor, node: PipelineNode) {
  const last = node.props.runs[0]
  if (!last) return false
  return upstreamGenerators(editor, node.id).some((source) => {
    const latest = source.props.runs[0]
    if (!latest) return false
    const used = last.upstreamRuns?.[source.id]
    return used === undefined ? latest.at > last.at : latest.id !== used.id && latest.at >= used.at
  })
}

export function startPipeline(editor: Editor, board: string, id: TLShapeId, chain = false) {
  const target = editor.getShape(id)
  if (!isNode(target)) throw new Error('Pipeline-Knoten nicht gefunden.')
  if (target.props.kind !== 'generate' && target.props.kind !== 'effect') throw new Error('Nur „Bild generieren“- oder „Effekt-Studio“-Knoten lassen sich starten.')
  const state = pipelineRuntime(editor)
  if (activeRun(editor, id)) throw new Error('Dieser Knoten generiert bereits.')

  // Running a card ends its briefing („Erst besprechen“): the decision was made.
  if (target.props.briefing) editor.updateShape({ id, type: 'pipeline-node', props: { briefing: null } })
  const run: ActiveRun = { id: crypto.randomUUID(), abort: new AbortController(), nodes: new Set([id]) }
  const signal = run.abort.signal
  const setJob = (nodeId: TLShapeId, job: GenerateJob) => state.jobs.set({ ...state.jobs.get(), [nodeId]: job })
  state.results.set(run.id, { status: 'running' })
  state.active.set([...state.active.get(), run])
  const memo = new Map<TLShapeId, Promise<Value>>()
  const observed: UpstreamRuns = {}
  let current = id

  const value = (nodeId: TLShapeId, visiting: Set<TLShapeId>): Promise<Value> => {
    if (visiting.has(nodeId)) throw new Error('Die Pipeline enthält einen Kreis.')
    let result = memo.get(nodeId)
    if (!result) {
      result = evaluate(nodeId, visiting)
      memo.set(nodeId, result)
    }
    return result
  }

  /**
   * In a chain run the upstream card generated anew, so a wire's picked result moves to the same
   * position in the new run (result 2 stays result 2); the wire shows the new pick.
   */
  function repick(edgeId: TLShapeId, sourceId: TLShapeId, pick: PipelineImage, output: Value) {
    if (!Array.isArray(output) || !output.length) return pick
    const runs = upstreamGenerator(editor, sourceId)?.props.runs ?? []
    const index = Math.max(0, runs.map((entry) => entry.images.findIndex(({ src }) => src === pick.src)).find((i) => i >= 0) ?? 0)
    const next = output[Math.min(index, output.length - 1)]
    if (next.src !== pick.src && editor.getShape(edgeId)) {
      editor.updateShape({ id: edgeId, type: 'pipeline-connection', props: { pick: next } })
    }
    return next
  }

  async function inputs(nodeId: TLShapeId, visiting: Set<TLShapeId>) {
    const next = new Set(visiting).add(nodeId)
    const upstreamRuns: UpstreamRuns = {}
    // Inputs resolve in parallel: two upstream cards of a chain generate at the same time.
    const received = await Promise.all(incomingEdges(editor, nodeId).map(async (edge) => {
      const sourceId = edge.from.nodeId
      // A wire carrying one picked result needs neither the upstream card's current output nor a
      // run of it – unless the whole chain runs.
      const fixed = edge.pick && !chain
      const source = editor.getShape(sourceId)
      const output = isNode(source) && source.props.kind === 'notes' ? notesValue(editor, sourceId, edge.from.portId)
        : fixed ? [] : await value(sourceId, next)
      const latest = fixed ? upstreamGenerator(editor, sourceId)?.props.runs[0] : observed[sourceId]
      if (latest) upstreamRuns[sourceId] = { id: latest.id, at: latest.at }
      const picked = edge.pick && (fixed ? edge.pick : repick(edge.id, sourceId, edge.pick, output))
      return { port: edge.to.portId, value: picked ? [picked] : output }
    }))
    return { received, upstreamRuns }
  }

  async function evaluate(nodeId: TLShapeId, visiting: Set<TLShapeId>): Promise<Value> {
    signal.throwIfAborted()
    const shape = editor.getShape(nodeId)
    if (!shape) throw new Error('Eine verbundene Ebene fehlt.')
    if (!isNode(shape)) {
      const result = sourceValue(editor, shape)
      if (result === undefined) throw new Error('Eine verbundene Ebene liefert weder Text noch Bild.')
      return result
    }
    const props = shape.props
    switch (props.kind) {
      case 'prompt': return props.prompt.trim()
      case 'combine': return texts((await inputs(nodeId, visiting)).received.map((input) => input.value)).join('\n\n')
      case 'load-image':
        if (!props.images.length) throw new Error('Im Knoten „Bild laden“ fehlt ein Bild.')
        return props.images
      case 'preview': return []
      // The Claude card only reads its inputs (as chat context); nothing runs through it.
      case 'agent': return []
      // Read per wire in `inputs` (texts or images); evaluated alone it yields its texts.
      case 'notes': return notesValue(editor, nodeId, 'text')
      case 'effect': {
        if (!chain && nodeId !== id && props.images.length) return props.images
        run.nodes.add(nodeId)
        state.active.set([...state.active.get()])
        await inputs(nodeId, visiting)
        const rendered = await renderEffectCard(editor, board, nodeId, { place: false })
        return [rendered.image]
      }
      case 'generate': {
        if (!chain && nodeId !== id && props.images.length) {
          const latest = props.runs[0]
          if (latest) observed[nodeId] = { id: latest.id, at: latest.at }
          return props.images
        }
        const other = activeRun(editor, nodeId)
        if (other && other !== run) throw new Error('Ein Vorgänger generiert bereits.')
        run.nodes.add(nodeId)
        state.active.set([...state.active.get()])
        const { received, upstreamRuns } = await inputs(nodeId, visiting)
        return generate(shape, received, upstreamRuns)
      }
    }
  }

  async function generate(node: PipelineNode, received: { port: string; value: Value }[], upstreamRuns: UpstreamRuns) {
    signal.throwIfAborted()
    current = node.id
    if (node.id !== id && node.props.briefing) {
      editor.updateShape({ id: node.id, type: 'pipeline-node', props: { briefing: null } })
    }
    const props = node.props
    const kit = await loadBrandKit(boardKitName(editor)).catch(() => undefined)
    const brand = brandPromptParts(kit, props.preset, props.palette, props.division)
    const prompt = [...texts(received.filter((input) => input.port === 'prompt').map((input) => input.value)),
      props.prompt.trim(), ...brand.parts].filter(Boolean).join('\n\n')
    if (!prompt.trim()) throw new Error('Einen Prompt eingeben oder einen Text verbinden.')

    // Collect references in deterministic order and pair each with its explicit RefRole (if tagged on the card).
    const roleMap = refRolesOf(node)
    const refEntries: { src: string; role: RefRole }[] = []
    const seen = new Set<string>()
    const refEdges = incomingEdges(editor, node.id).filter((edge) => edge.to.portId === 'refs')
    const receivedRefs = received.filter((input) => input.port === 'refs')
    receivedRefs.forEach((input, idx) => {
      const edge = refEdges[idx]
      const role: RefRole = (edge && (roleMap[edge.id] ?? roleMap[edge.from.nodeId])) ?? 'auto'
      for (const img of images([input.value])) {
        if (seen.has(img.src)) continue
        seen.add(img.src)
        refEntries.push({ src: img.src, role })
      }
    })
    for (const src of brand.refs) {
      if (seen.has(src)) continue
      seen.add(src)
      refEntries.push({ src, role: 'style' })
    }
    const refs = refEntries.map((entry) => entry.src)
    const refRoles = refEntries.some((entry) => entry.role !== 'auto') ? refEntries.map((entry) => entry.role) : undefined
    if (refs.length > MAX_IMAGE_REFS) throw new Error(`Höchstens ${MAX_IMAGE_REFS} Referenzbilder verbinden.`)

    // Detect if this generate card feeds a procedural Effect Studio card downstream → clean base photo mode!
    const basePhoto = props.mode === 'image' && outgoingEdges(editor, node.id).some((edge) => {
      const targetShape = editor.getShape(edge.to.nodeId)
      return isNode(targetShape) && (targetShape.props.kind as string) === 'effect'
    })

    setJob(node.id, { status: 'queued', images: [], elapsedMs: 0 })
    const agent = generateAgent(props.mode, props.agents[props.mode])
    const sharedPayload = {
      prompt, refs, ...(refRoles ? { refRoles } : {}), aspect: props.aspect, mode: props.mode,
      colors: brand.colors.map(({ hex }) => hex),
      ...(brand.avoid ? { avoid: brand.avoid } : {}),
      ...(basePhoto ? { basePhoto: true } : {}),
      transparent: props.transparent, briefingMode: props.briefingMode, selfCheck: props.selfCheck, card: node.id,
    }

    let output: PipelineImage[] = []
    let briefs: string[] = []
    let nextSession = null as NodeProps['session']
    let usedAgent = agent

    if (props.mode === 'image' && props.compare) {
      // Dual-Engine Comparison: run GPT Image (Codex) and Nano Banana 3 (Antigravity) in parallel!
      const perEngine = (props.count >= 2 ? 2 : 1) as ImageCount
      const gptAgent = agent.model.startsWith('gpt-') ? agent : DEFAULT_IMAGE_AGENTS['gpt-image']
      const nanoAgent = agent.model.startsWith('gemini-') ? agent : DEFAULT_IMAGE_AGENTS['nano-banana-3']
      const progressByEngine: Record<string, string> = { gpt: 'GPT Image startet …', nano: 'Nano Banana 3 startet …' }
      const started = Date.now()
      const publishCombined = () => setJob(node.id, {
        status: 'running', images: [], elapsedMs: Date.now() - started,
        progress: `Vergleich: ${progressByEngine.gpt} · ${progressByEngine.nano}`,
      })
      publishCombined()
      const [gptRes, nanoRes] = await Promise.allSettled([
        generateImages(board, { ...sharedPayload, n: perEngine, agent: gptAgent }, signal, (u) => {
          progressByEngine.gpt = u.status === 'done' ? 'GPT Image ✓' : u.status === 'error' ? 'GPT Image ✕' : (u.progress || 'GPT Image …')
          publishCombined()
        }),
        generateImages(board, { ...sharedPayload, n: perEngine, agent: nanoAgent }, signal, (u) => {
          progressByEngine.nano = u.status === 'done' ? 'Nano Banana 3 ✓' : u.status === 'error' ? 'Nano Banana 3 ✕' : (u.progress || 'Nano Banana 3 …')
          publishCombined()
        }),
      ])
      signal.throwIfAborted()
      const warnings: string[] = []
      if (gptRes.status === 'fulfilled') {
        output.push(...gptRes.value.images.map((img) => ({ ...img, label: imageGeneratorLabel('gpt-image') })))
        briefs.push(...(gptRes.value.brief ?? []).map((b) => `[GPT Image] ${b}`))
        if (gptRes.value.warning) warnings.push(`GPT Image: ${gptRes.value.warning}`)
      } else {
        warnings.push(`GPT Image fehlgeschlagen: ${gptRes.reason instanceof Error ? gptRes.reason.message : String(gptRes.reason)}`)
      }
      if (nanoRes.status === 'fulfilled') {
        output.push(...nanoRes.value.images.map((img) => ({ ...img, label: imageGeneratorLabel('nano-banana-3') })))
        briefs.push(...(nanoRes.value.brief ?? []).map((b) => `[Nano Banana 3] ${b}`))
        if (nanoRes.value.warning) warnings.push(`Nano Banana 3: ${nanoRes.value.warning}`)
      } else {
        warnings.push(`Nano Banana 3 fehlgeschlagen: ${nanoRes.reason instanceof Error ? nanoRes.reason.message : String(nanoRes.reason)}`)
      }
      if (!output.length) throw new Error(warnings.join(' | ') || 'Beide Bildmodelle sind fehlgeschlagen.')
      setJob(node.id, {
        status: 'done', images: output, elapsedMs: Date.now() - started, brief: briefs,
        ...(warnings.length ? { warning: warnings.join(' · ') } : {}),
      })
    } else {
      // Single-engine run with optional session memory.
      const session = props.memory && props.session?.mode === props.mode && props.session.model === agent.model ? props.session : undefined
      const job = await generateImages(board, {
        ...sharedPayload, n: props.count, agent,
        ...(session ? { session, previous: props.images.slice(0, 4).map(({ src }) => src) } : {}),
      }, signal, (update) => setJob(node.id, update))
      output = job.images
      briefs = job.brief ?? []
      nextSession = job.session ?? null
      usedAgent = job.agent ?? agent
    }
    signal.throwIfAborted()
    const latest = editor.getShape(node.id)
    if (isNode(latest) && latest.props.kind === 'generate') {
      // Results stay in the card (run history); placing them on the canvas is an explicit step.
      const entry: NodeRun = {
        id: crypto.randomUUID(), prompt: prompt.slice(0, 4000), images: output, mode: props.mode, at: Date.now(), upstreamRuns,
        ...(props.transparent ? { transparent: true } : {}), agent: usedAgent,
        ...(briefs.length ? { brief: briefs.map((text) => text.slice(0, 4000)) } : {}),
      }
      observed[node.id] = { id: entry.id, at: entry.at }
      const runs = [entry, ...latest.props.runs].slice(0, MAX_RUNS)
      editor.markHistoryStoppingPoint('Ergebnisse speichern')
      editor.updateShape({ id: node.id, type: 'pipeline-node', props: {
        images: output, runs, h: nodeSize({ ...latest.props, runs }).h,
        session: latest.props.memory && nextSession ? nextSession : null,
      } })
    }
    return output
  }

  void (async () => {
    try {
      const output = await value(id, new Set())
      const jobs = state.jobs.get()
      const warnings = [...run.nodes].flatMap((node) => jobs[node]?.warning ?? [])
      state.results.set(run.id, { status: 'done', images: images([output]).map(({ src }) => src), ...(warnings.length ? { warnings } : {}) })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      if (!signal.aborted) {
        const failed = state.jobs.get()[current]?.status === 'done' ? id : current
        setJob(failed, { status: 'error', elapsedMs: state.jobs.get()[failed]?.elapsedMs ?? 0, images: [], error: message })
      }
      state.results.set(run.id, { status: signal.aborted ? 'cancelled' : 'error', error: message })
    } finally {
      state.active.set(state.active.get().filter((entry) => entry.id !== run.id))
      if (state.results.size > 100) {
        for (const [key, result] of state.results) {
          if (result.status !== 'running' && key !== run.id) state.results.delete(key)
          if (state.results.size <= 100) break
        }
      }
    }
  })()
  return run.id
}
