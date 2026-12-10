import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useValue, type Editor, type TLShapeId } from 'tldraw'
import { agentChoice, agentModel, effortLabel, threadAgent } from '../../shared/agents'
import { AgentPicker } from '../chat/AgentPicker'
import { ProviderIcon } from './ProviderIcon'
import { rememberAgent } from './preference'
import { MAX_CHAT_MESSAGE } from '../../shared/chat'
import { useBrandKit } from '../brand/store'
import { chatApi } from '../chat/api'
import { boardProjectMeta, orderedProjects, resolveProjectPath, useChatList } from '../chat/projects'
import { errorText, STATUS, ThreadLog, useThread } from '../chat/thread'
import { usePipelineBoard } from '../pipeline/boardContext'
import { isNode, type PipelineNode } from '../pipeline/model'
import { reveal } from '../pipeline/results'
import { bindScrollWheel, useStop } from '../pipeline/stop'
import { Icon, type IconName } from '../ui/Icon'
import { agentContext, agentSources, agentTitle, writeAgentSnapshot, type AgentSource } from './context'
import { agentDrafts, BRIEFING_DRAFT } from './open'
import { NOTES_DRAFT } from '../notes/drafts'

/**
 * Body of the agent card: a T3 thread right on the canvas, wired to generator cards, images or
 * texts. Every message carries what is wired in (prompt, references, settings, results), so the agent
 * can discuss, set the card up and run it over the Slate MCP.
 */

const PAGE = 40
const SOURCE_ICONS: Record<AgentSource['kind'], IconName> = { generate: 'sparkles', prompt: 'prompt', image: 'image', text: 'text', notes: 'notepad', card: 'wire' }

const draftKey = (id: TLShapeId) => `slate:agent-draft:${id}`
const readDraft = (id: TLShapeId) => { try { return sessionStorage.getItem(draftKey(id)) ?? '' } catch { return '' } }
const writeDraft = (id: TLShapeId, text: string) => {
  try { if (text) sessionStorage.setItem(draftKey(id), text); else sessionStorage.removeItem(draftKey(id)) } catch { /* Storage may be disabled. */ }
}

type Suggestion = { label: string; text: string }

const NOTES_SUGGESTIONS: Suggestion[] = [
  { label: 'Weiterdenken', text: NOTES_DRAFT },
  { label: 'Ideen ergänzen', text: 'Lies den Notizblock und ergänze fünf neue, unterschiedliche Ideen als eigene Notizen – jeweils ein Satz Begründung.' },
  { label: 'Zusammenfassen', text: 'Fass den Notizblock in drei bis fünf Kernpunkten zusammen und sag mir, welche Richtung du am stärksten findest.' },
  { label: 'Prompt daraus', text: 'Mach aus den Notizen einen Bild-Prompt: Schlag mir zwei Varianten vor – ich wähle aus, dann legst du eine Generator-Karte an.' },
]

function suggestions(sources: AgentSource[]): Suggestion[] {
  const generator = sources.find((source) => source.kind === 'generate')
  if (!generator && sources.some((source) => source.kind === 'notes')) return NOTES_SUGGESTIONS
  if (!generator) {
    return [
      { label: 'Brainstorming', text: 'Lass uns Ideen sammeln: Schlag mir fünf unterschiedliche Richtungen vor, jeweils mit einem Satz Begründung.' },
      { label: 'Board ansehen', text: 'Sieh dir das Board an (shot) und sag mir, was dir auffällt und was als Nächstes sinnvoll wäre.' },
    ]
  }
  return [
    { label: 'Erst besprechen', text: BRIEFING_DRAFT },
    { label: 'Prompt verbessern', text: 'Verbessere den Prompt der Karte: Schlag mir zwei bis drei Varianten vor – ich wähle aus, dann setzt du ihn.' },
    ...(generator.images.length ? [{ label: 'Ergebnisse bewerten', text: 'Sieh dir die Ergebnisse an: Was funktioniert, was nicht – und was ändern wir im nächsten Lauf?' }] : []),
    { label: 'Als Vektorgrafik', text: 'Lass uns das als Vektorgrafik (SVG) umsetzen. Wie gehen wir am besten vor – SVG-Modus der Karte, selbst zeichnen oder ein Subagent?' },
    { label: 'Brainstorming', text: 'Lass uns Ideen sammeln: Schlag mir fünf unterschiedliche Richtungen für dieses Motiv vor, jeweils mit einem Satz Begründung.' },
  ]
}

export function AgentBody({ editor, node, readOnly }: { editor: Editor; node: PipelineNode; readOnly: boolean }) {
  const board = usePipelineBoard()
  const stop = useStop(editor)
  const { kit } = useBrandKit(editor)
  const thread = node.props.briefing?.thread
  const culled = useValue('agent culled', () => editor.getCulledShapes().has(node.id), [editor, node.id])
  const [count, setCount] = useState(PAGE)
  const { detail, working, pending, error, setError, push } = useThread(thread, { enabled: !culled, count, idleMs: 10_000 })
  const { projects: rawProjects, threads, refresh: refreshChatList } = useChatList(!culled)
  const boardProject = useValue('agent board project', () => boardProjectMeta(editor), [editor])
  const cardProject = typeof node.meta.project === 'string' ? node.meta.project : ''
  const cardDivision = typeof node.meta.division === 'string' ? node.meta.division : ''
  const divisions = kit?.divisions ?? []
  const activeDivision = divisions.find((d) => d.id === cardDivision)
  const selectedProject = resolveProjectPath(board, rawProjects, cardProject, boardProject)
  const projects = orderedProjects(rawProjects, selectedProject)
  const sources = useValue('agent sources', () => agentSources(editor, node.id), [editor, node.id])
  const selected = useValue('agent selected', () => editor.getOnlySelectedShapeId() === node.id, [editor, node.id])
  const request = useValue('agent draft request', () => agentDrafts(editor).get()[node.id], [editor, node.id])
  const [draft, setDraftState] = useState(() => readDraft(node.id))
  const [sending, setSending] = useState(false)
  const log = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const pinned = useRef(true)
  const messages = detail?.messages ?? []
  const info = detail?.thread
  const agent = agentChoice(node.meta.agent)
  // A running thread shows its real model; the stored choice only knows the effort it was started with.
  const model = info ? threadAgent(info.provider, info.model) : agentModel(agent.model) ?? threadAgent('', agent.model)
  const label = model.name
  const badge = info && model.id === agent.model ? `${model.label} · ${effortLabel(agent.effort)}` : model.label

  useEffect(() => {
    if (!info || readOnly || !agentModel(info.model) || agent.model === info.model) return
    editor.run(() => editor.updateShape({ id: node.id, type: 'pipeline-node', meta: { agent: { ...agent, model: info.model } } }), { history: 'ignore' })
  }, [editor, info, node.id, agent, readOnly])

  const status = !thread ? 'new' : info?.status ?? 'unknown'

  const setDraft = (text: string) => {
    setDraftState(text)
    writeDraft(node.id, text)
  }

  // „Erst besprechen“ (or a suggestion elsewhere) asked for this card: take the draft, focus the field.
  useEffect(() => {
    if (!request) return
    agentDrafts(editor).update(({ [node.id]: _done, ...rest }) => rest)
    if (request.text && !readDraft(node.id).trim()) setDraft(request.text)
    requestAnimationFrame(() => field.current?.focus({ preventScroll: true }))
    // setDraft only writes state and storage.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request, editor, node.id])

  // The log and composer scroll themselves; the canvas must not pan while the wheel turns over them.
  useEffect(() => bindScrollWheel(log.current), [])
  useEffect(() => bindScrollWheel(field.current), [readOnly])

  useLayoutEffect(() => {
    const element = log.current
    if (element && pinned.current) element.scrollTop = element.scrollHeight
  }, [detail, pending.length, working])
  useEffect(() => { pinned.current = true }, [thread])

  useLayoutEffect(() => {
    const element = field.current
    if (!element) return
    const scrollTop = element.scrollTop
    element.style.height = 'auto'
    element.style.height = `${Math.min(element.scrollHeight, 120)}px`
    element.scrollTop = scrollTop
  }, [draft, node.props.w])

  async function send() {
    const text = draft.trim()
    if (!text || sending || readOnly) return
    if (text.length > MAX_CHAT_MESSAGE) return setError(`Höchstens ${MAX_CHAT_MESSAGE} Zeichen.`)
    setSending(true)
    setError('')
    try {
      const { context, initial, snapshot } = agentContext(editor, board, node.id, kit, { thread, messages: detail?.messages })
      let target = thread
      if (!target) {
        const { id } = await chatApi.start(selectedProject, text, context, agent, agentTitle(editor, node.id, board, text))
        if (!id) throw new Error('T3 hat keinen Thread angelegt.')
        target = id
        // The card keeps its thread; not an undo step of its own.
        if (isNode(editor.getShape(node.id))) {
          editor.run(() => editor.updateShape({ id: node.id, type: 'pipeline-node', props: { briefing: { thread: id, at: Date.now() } } }),
            { history: 'ignore' })
        }
        void refreshChatList(true)
      } else {
        await chatApi.send(target, text, context, { initial })
      }
      writeAgentSnapshot(target, snapshot)
      push({ thread: target, text, at: Date.now(), queued: !!thread && working })
      setDraft('')
      pinned.current = true
    } catch (error) {
      setError(errorText(error))
    } finally {
      setSending(false)
    }
  }

  function newConversation() {
    editor.markHistoryStoppingPoint('Neues Gespräch')
    editor.updateShape({ id: node.id, type: 'pipeline-node', props: { briefing: null } })
    setCount(PAGE)
    setError('')
    requestAnimationFrame(() => field.current?.focus({ preventScroll: true }))
  }

  function linkThread(id: string) {
    if (!id) return newConversation()
    const picked = threads.find((item) => item.id === id)
    editor.markHistoryStoppingPoint('T3-Chat verknüpfen')
    editor.updateShape({
      id: node.id,
      type: 'pipeline-node',
      props: { briefing: { thread: id, at: Date.now() } },
      ...(picked?.projectPath ? { meta: { project: picked.projectPath } } : {}),
    })
    setCount(PAGE)
    setError('')
  }

  const activeThread = thread ? threads.find((item) => item.id === thread) : undefined
  const activeProject = (thread && (info?.projectPath || activeThread?.projectPath)) || selectedProject
  const activeProjectEntry = projects.find((entry) => entry.path === activeProject)
  const projectThreads = threads.filter((item) =>
    item.projectPath === activeProject || (activeProjectEntry && item.project === activeProjectEntry.name),
  ).slice(0, 20)
  const shownThreads = thread && !projectThreads.some((item) => item.id === thread) && (info || activeThread)
    ? [info ?? activeThread!, ...projectThreads]
    : projectThreads

  function selectProject(nextPath: string) {
    const keepThread = thread && (info?.projectPath === nextPath || activeThread?.projectPath === nextPath)
    editor.updateShape({
      id: node.id,
      type: 'pipeline-node',
      meta: { project: nextPath },
      ...(thread && !keepThread ? { props: { briefing: null } } : {}),
    })
    if (thread && !keepThread) {
      setCount(PAGE)
      setError('')
    }
  }

  function showSource(id: TLShapeId) {
    editor.select(id)
    reveal(editor, [id])
  }

  const empty = !thread && !pending.length
  const placeholder = !thread ? (sources.length ? `Mit ${label} über die verbundenen Karten sprechen …` : `Frag ${label} – oder verbinde eine Karte links …`)
    : working ? 'Nachricht – wird als nächster Schritt zugestellt …' : 'Antworten …'

  return <>
    <header className="pipeline-card-header">
      <ProviderIcon provider={model.provider} />
      {thread ? <span className="agent-model-badge" data-tooltip={info?.model ? `${info.model} · in T3 gestartet` : undefined}>{badge}</span>
        : <div {...stop} className="agent-picker-slot">
          <AgentPicker compact value={agent} disabled={readOnly || sending} onChange={(choice) => {
            editor.updateShape({ id: node.id, type: 'pipeline-node', meta: { agent: choice } })
            rememberAgent(choice)
          }} />
        </div>}
      <div className="agent-head">
        <span className="agent-state" data-tooltip={info?.model ? `${STATUS[status] ?? status} · ${info.model}` : undefined}>
          <span className="slate-chat-dot" data-status={status} />{!thread ? 'Neu' : STATUS[status] ?? status}
        </span>
        {thread && !readOnly && <button {...stop} type="button" className="agent-icon" aria-label="Neues Gespräch"
          data-tooltip="Neues Gespräch beginnen (der bisherige Thread bleibt in T3)" onClick={newConversation}><Icon name="plus" size={14} /></button>}
        {info?.link && <a {...stop} className="agent-icon" href={info.link} target="_blank" rel="noreferrer" aria-label="In T3 öffnen"
          data-tooltip="In T3 öffnen"><Icon name="arrow" size={14} /></a>}
      </div>
    </header>
    <div className="agent-body">
      <div className="agent-sources">
        {divisions.length > 0 && !readOnly && <label {...stop} className="agent-division-pill"
          data-tooltip={activeDivision ? `Sparte: ${activeDivision.name} (${activeDivision.accent})` : 'Sparte für das Brand Brain wählen'}>
          <i style={{ background: activeDivision?.accent ?? 'var(--slate-muted)' }} />
          <select value={activeDivision ? activeDivision.id : ''} aria-label="Sparte"
            onChange={(event) => editor.updateShape({ id: node.id, type: 'pipeline-node', meta: { division: event.currentTarget.value || '' } })}>
            <option value="">Alle Sparten</option>
            {divisions.map((div) => <option key={div.id} value={div.id}>{div.name}</option>)}
          </select>
        </label>}
        {sources.length ? sources.slice(0, 4).map((source) => <button {...stop} key={source.id} type="button" className="agent-source"
          data-tooltip={`${source.label} – klicken zum Zeigen`} onClick={() => showSource(source.id)}>
          <Icon name={SOURCE_ICONS[source.kind]} size={12} /><span>{source.label}</span>
        </button>) : <span className="agent-sources-hint">Nichts verbunden – Karte oder Bilder an den Eingang links ziehen.</span>}
        {sources.length > 4 && <span className="agent-sources-more">+{sources.length - 4}</span>}
      </div>
      {info && info.pending > 0 && <a {...stop} className="slate-chat-pending agent-pending" href={info.link} target="_blank" rel="noreferrer">
        {label} wartet auf eine Freigabe oder Antwort – in T3 beantworten
      </a>}
      <div {...(selected ? stop : {})} ref={log} className="agent-log slate-chat-log" data-selectable={selected || undefined}
        onScroll={(event) => {
          const element = event.currentTarget
          pinned.current = element.scrollHeight - element.scrollTop - element.clientHeight < 48
        }}>
        {empty && <div className="agent-empty">
          <ProviderIcon provider={model.provider} size={20} />
          {sources.some((source) => source.kind === 'notes') && !sources.some((source) => source.kind === 'generate') ? <>
            <p>Mit {label} am Notizblock weiterdenken</p>
            <small>{label} liest die Notizen, stellt Rückfragen und hält neue Ideen als eigene Notizen fest.</small>
          </> : sources.length ? <>
            <p>Mit {label} an dieser Generierung arbeiten</p>
            <small>Besprechen, Prompt schärfen, generieren lassen, Ergebnisse bewerten oder als Vektorgrafik umsetzen – {label} sieht, was links verbunden ist.</small>
          </> : <>
            <p>{label} auf dem Canvas</p>
            <small>Verbinde eine Generator-Karte, Bilder oder Texte mit dem Eingang links – oder frag einfach los. {label} kann das Board lesen und Karten anlegen.</small>
          </>}
          {!readOnly && <div className="agent-suggestions">
            {suggestions(sources).map((entry) => <button {...stop} key={entry.label} type="button" data-tooltip={entry.text}
              onClick={() => { setDraft(entry.text); requestAnimationFrame(() => field.current?.focus({ preventScroll: true })) }}>
              {entry.label}
            </button>)}
          </div>}
        </div>}
        {thread && detail && messages.length >= count && <button {...stop} type="button" className="slate-chat-more"
          onClick={() => { pinned.current = false; setCount((value) => value + PAGE) }}>Ältere Nachrichten laden</button>}
        <ThreadLog messages={messages} pending={pending} />
        {working && <div className="slate-chat-working"><Icon name="loader" size={12} className="pipeline-spin" />{label} arbeitet …</div>}
        {thread && !detail && !error && <div className="slate-chat-working"><Icon name="loader" size={12} className="pipeline-spin" />Lädt Verlauf …</div>}
      </div>
      {error && <p className="agent-error" role="alert" data-tooltip={error}>{error}</p>}
      {!readOnly && <form className="agent-composer" onSubmit={(event) => { event.preventDefault(); void send() }}>
        <textarea {...stop} ref={field} value={draft} rows={1} maxLength={MAX_CHAT_MESSAGE} placeholder={placeholder} aria-label={`Nachricht an ${label}`}
          onChange={(event) => setDraft(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault()
              void send()
            }
          }} />
        <div {...stop} className="agent-composer-row">
          {projects.length > 0 && <>
            <label className="pipeline-select agent-project-select" data-tooltip="T3-Ordner (Code-Umgebung)">
              <Icon name="branch" size={11} />
              <select value={activeProject} disabled={sending} aria-label="T3-Ordner"
                onChange={(event) => selectProject(event.currentTarget.value)}>
                {projects.map((entry) => <option key={entry.path} value={entry.path}>{entry.name}</option>)}
              </select>
              <Icon name="chevron" size={11} className="pipeline-select-chevron" />
            </label>
            <label className="pipeline-select agent-thread-select" data-linked={thread ? true : undefined}
              data-tooltip={thread ? 'Verknüpfter T3-Chat – wechseln oder „Neuer Chat“ wählen' : `T3-Chat aus ${activeProjectEntry?.name ?? 'diesem Ordner'} verknüpfen`}>
              <Icon name="link" size={11} />
              <select value={thread ?? ''} disabled={sending} aria-label="T3-Chat"
                onChange={(event) => linkThread(event.currentTarget.value)}>
                <option value="">Neuer Chat</option>
                {shownThreads.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
              </select>
              <Icon name="chevron" size={11} className="pipeline-select-chevron" />
            </label>
          </>}
          <button {...stop} type="submit" className="slate-chat-send" disabled={!draft.trim() || sending} aria-label="Senden" data-tooltip="Senden  ↩">
            <Icon name={sending ? 'loader' : 'send'} size={14} className={sending ? 'pipeline-spin' : undefined} />
          </button>
        </div>
      </form>}
    </div>
  </>
}
