import { useCallback, useEffect, useState } from 'react'
import { useEditor, useToasts, type TLShapeId } from 'tldraw'
import { HISTORY_CHANGED, type HistoryEntry, type HistoryKind } from '../../shared/history'
import { JOB_UPDATE, type JobUpdate } from '../../shared/pipeline'
import { imageSize, placeImage } from '../images'
import { useBoardUi } from '../ui/boardContext'
import { Icon, type IconName } from '../ui/Icon'
import { thumbSrc } from '../assets'
import './history.css'

type Filter = 'all' | HistoryKind
const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'Alle' }, { id: 'generate', label: 'Generiert' }, { id: 'taste', label: 'Taste' }, { id: 'agent', label: 'Agenten' },
]
const FILTER_KEY = 'slate:history-filter'
const KIND_ICONS: Record<HistoryKind, IconName> = { generate: 'sparkles', taste: 'style', agent: 'chat' }
const message = (error: unknown) => error instanceof Error ? error.message : String(error)

function readFilter(): Filter {
  try {
    const value = localStorage.getItem(FILTER_KEY)
    return FILTERS.some((filter) => filter.id === value) ? value as Filter : 'all'
  } catch { return 'all' }
}

function ago(ms: number) {
  const minutes = Math.round((Date.now() - ms) / 60_000)
  if (minutes < 1) return 'gerade eben'
  if (minutes < 60) return `vor ${minutes} Min.`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `vor ${hours} Std.`
  const days = Math.round(hours / 24)
  if (days < 7) return `vor ${days} ${days === 1 ? 'Tag' : 'Tagen'}`
  return new Date(ms).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' })
}

/**
 * „Verlauf“: everything generated or created on this board, newest first – generate-card runs with
 * the brief the agent actually sent to the image tool, taste extractions and agent work via MCP/CLI.
 * Entries stay collapsed; details (prompt, brief, settings) open one by one.
 */
export function HistoryPanel() {
  const editor = useEditor()
  const { board } = useBoardUi()
  const { addToast } = useToasts()
  const [entries, setEntries] = useState<HistoryEntry[] | null>(null)
  const [error, setError] = useState('')
  const [filter, setFilterState] = useState<Filter>(readFilter)
  const [open, setOpen] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const response = await fetch(`/api/history/${encodeURIComponent(board)}?limit=300`)
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? `Verlauf: Fehler ${response.status}`)
      setEntries(body)
      setError('')
    } catch (error) {
      setError(message(error))
      setEntries((current) => current ?? [])
    }
  }, [board])

  useEffect(() => {
    void load()
    const hot = import.meta.hot
    const onHistory = (data: { board?: string }) => { if (data?.board === board) void load() }
    const onJob = (update: JobUpdate) => { if (update.board === board && update.status === 'done') void load() }
    hot?.on(HISTORY_CHANGED, onHistory)
    hot?.on(JOB_UPDATE, onJob)
    // Relative times move on.
    const interval = setInterval(() => { if (!document.hidden) setEntries((current) => current && [...current]) }, 60_000)
    return () => {
      hot?.off(HISTORY_CHANGED, onHistory)
      hot?.off(JOB_UPDATE, onJob)
      clearInterval(interval)
    }
  }, [board, load])

  function setFilter(next: Filter) {
    setFilterState(next)
    try { localStorage.setItem(FILTER_KEY, next) } catch { /* Storage may be disabled. */ }
  }

  async function run(task: () => Promise<unknown> | unknown, done?: string) {
    try {
      await task()
      if (done) addToast({ title: done, severity: 'success' })
    } catch (error) {
      addToast({ title: message(error), severity: 'error' })
    }
  }

  const shown = (entries ?? []).filter((entry) => filter === 'all' || entry.kind === filter)
  const counts = Object.fromEntries(FILTERS.map(({ id }) => [id, (entries ?? []).filter((entry) => id === 'all' || entry.kind === id).length]))

  return <div className="slate-history">
    <div className="slate-history-filters" role="tablist" aria-label="Verlauf filtern">
      {FILTERS.map(({ id, label }) => <button key={id} type="button" role="tab" aria-selected={filter === id}
        onClick={() => setFilter(id)}>{label}{entries && <span>{counts[id]}</span>}</button>)}
    </div>
    {error && <p className="slate-history-error" role="alert">{error}</p>}
    <div className="slate-side-scroll slate-history-scroll">
      {entries === null ? <p className="slate-history-empty">Lädt …</p>
        : !shown.length ? <p className="slate-history-empty">{filter === 'all'
          ? 'Noch nichts generiert. Läufe von Generieren-Karten, Taste-Extraktionen und was Agenten über MCP anlegen, erscheinen hier.'
          : 'Keine Einträge dieser Art.'}</p>
        : <ol className="slate-history-list">
          {shown.map((entry) => <HistoryItem key={entry.id} entry={entry} open={open === entry.id}
            toggle={() => setOpen(open === entry.id ? null : entry.id)} run={run} editor={editor} board={board} />)}
        </ol>}
    </div>
  </div>
}

function HistoryItem({ entry, open, toggle, run, editor, board }: {
  entry: HistoryEntry; open: boolean; toggle: () => void; board: string
  run: (task: () => Promise<unknown> | unknown, done?: string) => Promise<void>
  editor: ReturnType<typeof useEditor>
}) {
  const thumb = entry.images[0]
  const onCanvas = (entry.shapes ?? []).filter((id) => editor.getShape(id as TLShapeId))
  const prompt = entry.sections.find((section) => section.label === 'Prompt')?.text

  function show() {
    const ids = onCanvas as TLShapeId[]
    editor.select(...ids)
    editor.zoomToSelection({ animation: { duration: 240 } })
  }

  async function place(srcs: string[]) {
    const center = editor.getViewportPageBounds().center
    const sizes = await Promise.all(srcs.map((src) => imageSize(src)))
    const widths = sizes.map((size) => Math.round(Math.min(size.w, 480)))
    let x = center.x - (widths.reduce((sum, w) => sum + w, 0) + 24 * (srcs.length - 1)) / 2
    const ids: TLShapeId[] = []
    editor.markHistoryStoppingPoint('Aus dem Verlauf platzieren')
    editor.run(() => {
      srcs.forEach((src, i) => {
        const h = Math.round(sizes[i].h * widths[i] / sizes[i].w)
        ids.push(placeImage(editor, { src, ...sizes[i] }, { x, y: center.y - h / 2 }, widths[i]))
        x += widths[i] + 24
      })
      editor.select(...ids)
    })
  }

  async function reveal(path: string) {
    const response = await fetch(`/api/history/${encodeURIComponent(board)}/reveal`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-slate-history': '1' }, body: JSON.stringify({ path }),
    })
    if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error ?? 'Datei konnte nicht gezeigt werden.')
  }

  return <li className="slate-history-item" data-open={open || undefined}>
    <button type="button" className="slate-history-row" aria-expanded={open} onClick={toggle}>
      <span className="slate-history-thumb" data-svg={thumb?.endsWith('.svg') || undefined}>
        {thumb ? <img src={thumbSrc(thumb, 48)} alt="" loading="lazy" draggable={false} /> : <Icon name={KIND_ICONS[entry.kind]} size={14} />}
        {entry.images.length > 1 && <span className="slate-history-more">{entry.images.length}</span>}
      </span>
      <span className="slate-history-text">
        <span className="slate-history-title">{entry.title}</span>
        <span className="slate-history-meta"><Icon name={KIND_ICONS[entry.kind]} size={11} />{entry.by} · {ago(entry.at)}</span>
      </span>
      <Icon name="chevron" size={12} className="slate-history-chevron" />
    </button>
    {open && <div className="slate-history-details">
      {entry.images.length > 0 && <div className="slate-history-images">
        {entry.images.map((src) => <a key={src} href={src} target="_blank" rel="noreferrer" data-svg={src.endsWith('.svg') || undefined}
          data-tooltip="In neuem Tab öffnen"><img src={thumbSrc(src, 96)} alt="" loading="lazy" draggable={false} /></a>)}
      </div>}
      {!!entry.refs?.length && <div className="slate-history-refs">
        <span>Referenzen</span>
        {entry.refs.map((src) => <a key={src} href={src} target="_blank" rel="noreferrer"><img src={thumbSrc(src, 96)} alt="" loading="lazy" draggable={false} /></a>)}
      </div>}
      {entry.sections.map((section, i) => <details key={section.label} className="slate-history-section"
        open={i === 0 || section.label.startsWith('Briefing') || undefined}>
        <summary>{section.label}
          <button type="button" aria-label={`${section.label} kopieren`} data-tooltip="Kopieren"
            onClick={(event) => { event.preventDefault(); void run(() => navigator.clipboard.writeText(section.text), `${section.label} kopiert`) }}>
            <Icon name="copy" size={12} />
          </button>
        </summary>
        <pre data-mono={section.mono || undefined}>{section.text}</pre>
      </details>)}
      <div className="slate-history-actions">
        {onCanvas.length > 0 && <button type="button" onClick={show}><Icon name="eye" size={13} />{entry.kind === 'generate' ? 'Karte zeigen' : 'Zeigen'}</button>}
        {entry.kind === 'generate' && entry.images.length > 0 && <button type="button"
          onClick={() => void run(() => place(entry.images), 'Auf Canvas gelegt')}><Icon name="imagePlus" size={13} />Platzieren</button>}
        {prompt && <button type="button" onClick={() => void run(() => navigator.clipboard.writeText(prompt), 'Prompt kopiert')}>
          <Icon name="copy" size={13} />Prompt</button>}
        {entry.link && <a href={entry.link} target="_blank" rel="noreferrer"><Icon name="share" size={13} />Öffnen</a>}
        {entry.files[0] && <button type="button" onClick={() => void run(() => reveal(entry.files[0]))}>
          <Icon name="forward" size={13} />Im Finder</button>}
      </div>
    </div>}
  </li>
}
