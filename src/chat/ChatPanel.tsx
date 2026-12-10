import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useEditor, useValue, type Editor } from 'tldraw'
import { agentModel, threadAgent } from '../../shared/agents'
import { ProviderIcon } from '../agent/ProviderIcon'
import { preferredAgent, rememberAgent } from '../agent/preference'
import { AgentPicker } from './AgentPicker'
import { MAX_CHAT_MESSAGE } from '../../shared/chat'
import { uploadBoardAsset } from '../assets'
import { useBrandKit } from '../brand/store'
import { useBoardUi } from '../ui/boardContext'
import { Icon, MenuButton } from '../ui/Icon'
import { Popover } from '../ui/Popover'
import { chatApi } from './api'
import { chatRequest } from './briefing'
import { planPanelContext, writePanelSnapshot } from './panelContext'
import { boardProjectMeta, orderedProjects, resolveProjectPath, useChatList } from './projects'
import { errorText as message, relative, STATUS, ThreadLog, useThread } from './thread'

const THREAD_KEY = 'slate:chat-thread'
const DRAFT_KEY = 'slate:chat-draft'
const PAGE = 60

const storage = {
  get(key: string, session = false) {
    try { return (session ? sessionStorage : localStorage).getItem(key) } catch { return null }
  },
  set(key: string, value: string | null, session = false) {
    try {
      const store = session ? sessionStorage : localStorage
      if (value === null) store.removeItem(key)
      else store.setItem(key, value)
    } catch { /* Storage may be disabled. */ }
  },
}

async function selectionScreenshot(editor: Editor, board: string) {
  try {
    const ids = editor.getSelectedShapeIds()
    const bounds = editor.getSelectionPageBounds()
    if (!ids.length || !bounds) return
    // Large selections shrink to 1600 px, small ones (a word, a logo) are enlarged so the agent can read them.
    const scale = Math.min(4, 1600 / Math.max(bounds.w, bounds.h, 1))
    const { blob } = await editor.toImage(ids, { format: 'png', bounds, scale, pixelRatio: 1, padding: 0 })
    const { src } = await uploadBoardAsset(board, new File([blob], 'chat-auswahl.png', { type: 'image/png' }))
    return src
  } catch {
    return undefined
  }
}

/**
 * Chat panel: continues a T3 Code thread (Slate or website project) from inside Slate.
 * Messages go through the local T3 CLI; the agent keeps running in T3.
 */
export function ChatPanel({ visible }: { visible: boolean }) {
  const editor = useEditor()
  const { board } = useBoardUi()
  const { kit } = useBrandKit(editor)
  const { list, projects: rawProjects, threads, refresh: loadList } = useChatList(visible)
  const boardProject = useValue('chat board project', () => boardProjectMeta(editor), [editor])
  const defaultProject = resolveProjectPath(board, rawProjects, boardProject)
  const projects = orderedProjects(rawProjects, defaultProject)
  const [chosen, setChosen] = useState<string | null>(() => storage.get(THREAD_KEY))
  const [composing, setComposing] = useState(false)
  const [agent, setAgent] = useState(preferredAgent)
  const [project, setProject] = useState('')
  const [count, setCount] = useState(PAGE)
  const [draft, setDraft] = useState(() => storage.get(DRAFT_KEY, true) ?? '')
  const [withContext, setWithContext] = useState(true)
  const [contextTick, setContextTick] = useState(0)
  const [sending, setSending] = useState(false)
  const log = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const pinned = useRef(true)
  const selection = useValue('chat selection count', () => editor.getSelectedShapeIds().length, [editor])
  const request = useValue('chat request', () => chatRequest(editor).get(), [editor])

  const activeProject = project || defaultProject || projects[0]?.path || ''
  const activeProjectEntry = projects.find((entry) => entry.path === activeProject)
  const projectThreads = threads.filter((item) =>
    item.projectPath === activeProject || (activeProjectEntry && item.project === activeProjectEntry.name),
  )

  const active = composing ? undefined : projectThreads.find((thread) => thread.id === chosen) ?? projectThreads[0]
  const activeId = active?.id
  const { detail: shown, working, pending, error, setError, push } = useThread(activeId, { enabled: visible, count, status: active?.status })
  const thread = shown?.thread ?? active
  const messages = shown?.messages ?? []
  const contextPlan = useValue(
    'chat panel context plan',
    () => planPanelContext(editor, board, { thread: composing ? undefined : activeId, messages: shown?.messages, enabled: withContext, kit }),
    [editor, board, composing, activeId, shown?.messages, withContext, contextTick, kit],
  )

  useEffect(() => {
    if (!visible) return
    void loadList()
    const interval = setInterval(() => { if (!document.hidden) void loadList() }, 15_000)
    return () => clearInterval(interval)
  }, [visible, loadList])

  // Stay at the newest message unless the user scrolled up to read.
  useLayoutEffect(() => {
    const element = log.current
    if (element && pinned.current) element.scrollTop = element.scrollHeight
  }, [shown, pending.length, visible, composing])
  useEffect(() => { pinned.current = true }, [activeId])

  useLayoutEffect(() => {
    const element = field.current
    if (!element) return
    element.style.height = 'auto'
    element.style.height = `${Math.min(element.scrollHeight, 160)}px`
  }, [draft, visible])
  useEffect(() => { storage.set(DRAFT_KEY, draft || null, true) }, [draft])

  function choose(id: string | null) {
    setComposing(id === null)
    if (!id) setAgent(preferredAgent())
    if (id) {
      setChosen(id)
      storage.set(THREAD_KEY, id)
    }
    setCount(PAGE)
    setError('')
    requestAnimationFrame(() => field.current?.focus())
  }

  function selectProject(nextPath: string) {
    setProject(nextPath)
    if (active && active.projectPath !== nextPath) {
      setComposing(true)
      setChosen(null)
      setCount(PAGE)
      setError('')
    }
  }

  // „Briefing läuft“ on a card of an older board: open the thread the briefing runs in.
  useEffect(() => {
    if (!request) return
    chatRequest(editor).set(null)
    const found = threads.find((item) => item.id === request.thread)
    if (found?.projectPath) setProject(found.projectPath)
    choose(request.thread)
    // choose() only changes React state, so this effect needs nothing else from the render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request, editor])

  async function send() {
    const text = draft.trim()
    if (!text || sending) return
    if (text.length > MAX_CHAT_MESSAGE) return setError(`Höchstens ${MAX_CHAT_MESSAGE} Zeichen.`)
    setSending(true)
    setError('')
    const plan = planPanelContext(editor, board, { thread: composing ? undefined : activeId, messages: shown?.messages, enabled: withContext, kit })
    let context = plan.context
    try {
      if (plan.needsScreenshot) {
        const screenshot = await selectionScreenshot(editor, board)
        if (screenshot) context = `${context}\nScreenshot der Auswahl: ${screenshot}`
      }
      let target = activeId
      if (composing || !activeId) {
        const { id } = await chatApi.start(activeProject, text, context, agent)
        target = id
        setComposing(false)
        if (id) {
          setChosen(id)
          storage.set(THREAD_KEY, id)
        }
        await loadList(true)
      } else {
        await chatApi.send(activeId, text, context, { initial: plan.initial })
      }
      if (target) {
        if (withContext) {
          writePanelSnapshot(target, plan.snapshot)
          setContextTick((value) => value + 1)
        }
        push({ thread: target, text, at: Date.now(), queued: !composing && working })
      }
      setDraft('')
      pinned.current = true
    } catch (error) {
      setError(message(error))
    } finally {
      setSending(false)
    }
  }

  const unavailable = list && !list.available
  const placeholder = composing || !activeId ? 'Neuen Chat in T3 starten …' : working ? 'Nachricht – wird als nächster Schritt zugestellt …' : 'Nachricht an den Agenten …'

  return <div className="slate-chat" hidden={!visible}>
    <div className="slate-chat-bar">
      <Popover label="Chat wählen" className="slate-chat-picker" trigger={<>
        <span className="slate-chat-dot" data-status={composing || !activeId ? 'new' : thread?.status} />
        <span className="slate-chat-title">{composing || !activeId ? 'Neuer Chat' : thread?.title ?? (list ? 'Kein Chat' : 'Lädt …')}</span>
        <Icon name="chevron" size={12} />
      </>}>
        {(close) => <div className="slate-chat-menu">
          <MenuButton icon="plus" checked={composing || !activeId} onClick={() => { close(); choose(null) }}>Neuer Chat</MenuButton>
          {projectThreads.length > 0 && <>
            <div className="slate-menu-divider" />
            {activeProjectEntry && <div className="slate-menu-title">{activeProjectEntry.name}</div>}
            {projectThreads.slice(0, 20).map((item) => <MenuButton key={item.id} checked={!composing && item.id === activeId}
              onClick={() => { close(); choose(item.id) }}>
              <span className="slate-chat-menu-title">{item.title}</span>
              <span className="agent-model-badge" title={item.model}><ProviderIcon provider={threadAgent(item.provider, item.model).provider} size={11} />{threadAgent(item.provider, item.model).name}</span>
              <span className="slate-chat-menu-meta">{item.status === 'running' ? 'arbeitet' : relative(item.updatedAt)}</span>
            </MenuButton>)}
          </>}
        </div>}
      </Popover>
      {thread?.link && !composing && <a className="slate-icon-button slate-chat-open" href={thread.link} target="_blank" rel="noreferrer"
        aria-label="In T3 öffnen" data-tooltip="In T3 öffnen"><Icon name="arrow" size={14} /></a>}
    </div>
    {thread && !composing && <div className="slate-chat-status">
      <span className="slate-chat-project">{thread.project}</span>
      <span data-working={working || undefined}>{STATUS[thread.status] ?? thread.status}</span>
      {thread.model && <span className="slate-chat-model" title={thread.model}>{threadAgent(thread.provider, thread.model).label}</span>}
    </div>}
    {thread && !composing && thread.pending > 0 && <a className="slate-chat-pending" href={thread.link} target="_blank" rel="noreferrer">
      Der Agent wartet auf eine Freigabe oder Antwort – in T3 beantworten
    </a>}

    <div ref={log} className="slate-chat-log" onScroll={(event) => {
      const element = event.currentTarget
      pinned.current = element.scrollHeight - element.scrollTop - element.clientHeight < 48
    }}>
      {unavailable && <div className="slate-chat-empty">
        <Icon name="chat" size={20} />
        <p>T3 Code ist nicht erreichbar.</p>
        <small>{list.error}</small>
        <button type="button" className="slate-chat-retry" onClick={() => void loadList(true)}>Erneut versuchen</button>
      </div>}
      {!unavailable && (composing || (list && !projectThreads.length)) && <div className="slate-chat-empty">
        <ProviderIcon provider={agentModel(agent.model)?.provider ?? 'claudeAgent'} size={20} />
        <p>Neuer Chat</p>
        <AgentPicker value={agent} disabled={sending} onChange={(choice) => {
          setAgent(choice)
          rememberAgent(choice)
        }} />
        <small>Die Nachricht startet einen Thread in T3 Code. Der Agent arbeitet dort weiter – hier und in T3 siehst du denselben Verlauf.</small>
      </div>}
      {!composing && shown && messages.length >= count && <button type="button" className="slate-chat-more"
        onClick={() => { pinned.current = false; setCount((value) => value + PAGE) }}>Ältere Nachrichten laden</button>}
      {!composing && <ThreadLog messages={messages} pending={pending} />}
      {!composing && working && <div className="slate-chat-working"><Icon name="loader" size={12} className="pipeline-spin" />Agent arbeitet …</div>}
      {!composing && activeId && !shown && !error && <div className="slate-chat-working"><Icon name="loader" size={12} className="pipeline-spin" />Lädt Verlauf …</div>}
    </div>

    {error && <p className="slate-chat-error" role="alert">{error}</p>}
    <form className="slate-chat-composer" onSubmit={(event) => { event.preventDefault(); void send() }}>
      <textarea ref={field} value={draft} rows={1} maxLength={MAX_CHAT_MESSAGE} placeholder={placeholder} aria-label="Nachricht"
        disabled={!!unavailable} onChange={(event) => setDraft(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault()
            void send()
          }
        }} />
      <div className="slate-chat-composer-row">
        <button type="button" className="slate-chat-context" aria-pressed={withContext}
          data-idle={withContext && !contextPlan.willSend ? 'true' : undefined}
          onClick={() => setWithContext(!withContext)}
          data-tooltip={!withContext
            ? 'Ohne Board-Kontext senden – klicken zum Einschalten'
            : !contextPlan.willSend
              ? 'Kontext bereits im Chat – wird erst bei neuer Auswahl oder Board-Wechsel aktualisiert (klicken zum Abschalten)'
              : contextPlan.initial
                ? 'Board-Link, Auswahl und Screenshot werden mitgesendet – klicken zum Abschalten'
                : 'Geänderte Auswahl bzw. Board wird mitgesendet – klicken zum Abschalten'}>
          <Icon name="frame" size={12} />
          {!withContext
            ? 'Ohne Kontext'
            : !contextPlan.willSend
              ? 'Kontext: aktuell'
              : selection ? `Kontext: ${selection} ${selection === 1 ? 'Ebene' : 'Ebenen'}` : 'Kontext: Board'}
        </button>
        {projects.length > 0 && <label className="slate-chat-project-select" data-tooltip="T3-Ordner (Code-Umgebung)">
          <Icon name="branch" size={11} className="slate-chat-project-icon" />
          <select value={activeProject} disabled={sending} aria-label="T3-Ordner" onChange={(event) => selectProject(event.currentTarget.value)}>
            {projects.map((entry) => <option key={entry.path} value={entry.path}>{entry.name}</option>)}
          </select>
          <Icon name="chevron" size={11} className="slate-chat-project-chevron" />
        </label>}
        <button type="submit" className="slate-chat-send" disabled={!draft.trim() || sending || !!unavailable}
          aria-label="Senden" data-tooltip="Senden  ↩"><Icon name={sending ? 'loader' : 'send'} size={14} className={sending ? "pipeline-spin" : undefined} /></button>
      </div>
    </form>
  </div>
}
