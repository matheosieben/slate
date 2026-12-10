import { useEffect, useState, type FormEvent } from 'react'
import { useEditor, useToasts, type TLShapeId } from 'tldraw'
import type { InspirationSourceState, InspirationSyncResult, PinterestDiscovery } from '../../shared/inspiration'
import { libraryApi } from '../library/api'
import { useBoardUi } from '../ui/boardContext'
import { Icon, IconButton } from '../ui/Icon'
import { InspirationConnect } from './InspirationConnect'

const USER_KEY = 'slate:pinterest-user'
const message = (error: unknown) => error instanceof Error ? error.message : String(error)
const pins = (count: number) => `${count} ${count === 1 ? 'Pin' : 'Pins'}`

function ago(iso?: string) {
  if (!iso) return 'noch nie aktualisiert'
  const minutes = Math.round((Date.now() - Date.parse(iso)) / 60_000)
  if (minutes < 1) return 'gerade aktualisiert'
  if (minutes < 60) return `vor ${minutes} Min.`
  if (minutes < 24 * 60) return `vor ${Math.round(minutes / 60)} Std.`
  return new Date(iso).toLocaleDateString('de-DE')
}

function readUser() {
  try { return localStorage.getItem(USER_KEY) ?? '' } catch { return '' }
}

/** Short German summary of a sync for a toast. */
export function syncSummary(name: string, result?: InspirationSyncResult) {
  if (!result) return { title: `„${name}“ aktualisiert`, severity: 'success' as const }
  if (result.error) return { title: `„${name}“`, description: result.error, severity: 'warning' as const }
  const parts = [
    result.moved && `bei Pinterest umbenannt in „${result.moved.to}“`,
    result.added && `${result.added} neu`,
    result.removed && `${result.removed} bei Pinterest gelöscht`,
    result.failed && `${result.failed} nicht ladbar`,
  ].filter(Boolean)
  return { title: `„${name}“ aktualisiert`, description: parts.length ? parts.join(' · ') : 'Keine neuen Pins.', severity: 'success' as const }
}

/**
 * Pinterest board management in „Bilder“: connected boards (update, pause, relink, remove) and the
 * owner's other public boards to connect with one click. Same API as CLI/MCP `inspiration`.
 */
export function PinterestBoards({ sources, onChange }: { sources: InspirationSourceState[]; onChange: () => void }) {
  const owner = sources[0]?.owner
  return <div className="slate-pinterest">
    {sources.length > 0 && <>
      <h4 className="slate-pinterest-heading">Verbunden <span>{sources.length}</span></h4>
      <div className="slate-pinterest-list">
        {sources.map((source) => <SourceRow key={source.id} source={source} onChange={onChange} />)}
      </div>
    </>}
    <h4 className="slate-pinterest-heading">Board per Link verbinden</h4>
    <InspirationConnect onConnected={onChange} />
    <Suggestions owner={owner} sources={sources} onChange={onChange} />
  </div>
}

function SourceRow({ source, onChange }: { source: InspirationSourceState; onChange: () => void }) {
  const editor = useEditor()
  const { board } = useBoardUi()
  const { addToast } = useToasts()
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<'relink' | 'remove' | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const count = source.placed + source.pending
  const here = source.board === board
  const frames = () => here ? editor.getCurrentPageShapes()
    .filter((shape) => shape.type === 'frame' && shape.meta.inspirationSource === source.id).map((shape) => shape.id) : []
  const expanded = open || !!source.lastError || mode !== null

  async function run(task: () => Promise<unknown>) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await task()
      setMode(null)
    } catch (reason) {
      setError(message(reason))
    } finally {
      setBusy(false)
      onChange()
    }
  }

  function showFrame() {
    const [frame] = frames()
    if (!frame) return addToast({ title: 'Rahmen nicht auf dieser Seite', description: 'Neue Pins legen ihn beim nächsten Abgleich wieder an.', severity: 'info' })
    editor.select(frame)
    editor.zoomToSelection({ animation: { duration: 240 } })
  }

  // Only the 50 newest pins are reachable; smaller gaps are pins sharing one image.
  const status = source.syncing ? 'Wird aktualisiert …'
    : [!source.enabled && 'Pausiert', source.pinCount && source.pinCount > 50 ? `${count} von ${source.pinCount} Pins` : pins(count),
      source.enabled && !source.lastError && ago(source.lastSync), source.pending > 0 && `${source.pending} warten`,
      !here && `Board „${source.board}“`].filter(Boolean).join(' · ')

  return <div className="slate-pinterest-source" data-error={source.lastError ? true : undefined} data-paused={!source.enabled || undefined}>
    <div className="slate-pinterest-row">
      <span className="slate-pinterest-cover">
        {source.cover ? <img src={source.cover} alt="" loading="lazy" draggable={false} /> : <Icon name="pin" size={14} />}
      </span>
      <span className="slate-pinterest-text">
        <a href={source.url} target="_blank" rel="noreferrer" data-tooltip="Auf Pinterest öffnen">{source.name}</a>
        <small>{status}</small>
      </span>
      <IconButton icon="refresh" size={14} label="Jetzt aktualisieren" className={source.syncing ? 'slate-spin' : undefined}
        disabled={source.syncing || busy} onClick={() => void run(async () => {
          const [result] = await libraryApi.sync(source.id)
          addToast(syncSummary(source.name, result))
        })} />
      {!source.lastError && <IconButton icon="ellipsis" size={14} label={expanded ? 'Weniger' : 'Verwalten'} active={expanded}
        onClick={() => { setOpen(!expanded); setMode(null) }} />}
    </div>
    {source.lastError && <p className="slate-pinterest-error">{source.lastError}</p>}
    {expanded && mode === null && <div className="slate-pinterest-actions">
      {source.lastError ? <>
        <button type="button" data-primary onClick={() => setMode('relink')}><Icon name="link" size={12} />Neuen Link eintragen</button>
        <button type="button" onClick={() => setMode('remove')}><Icon name="trash" size={12} />Entfernen</button>
      </> : <>
        {here && <button type="button" onClick={showFrame}><Icon name="frame" size={12} />Rahmen zeigen</button>}
        <button type="button" disabled={busy} onClick={() => void run(() => libraryApi.updateSource(source.id, { enabled: !source.enabled }))}>
          <Icon name={source.enabled ? 'pause' : 'play'} size={12} />{source.enabled ? 'Pausieren' : 'Fortsetzen'}
        </button>
        <button type="button" onClick={() => setMode('relink')}><Icon name="link" size={12} />Link ändern</button>
        <button type="button" data-danger onClick={() => setMode('remove')}><Icon name="trash" size={12} />Entfernen</button>
      </>}
    </div>}
    {mode === 'relink' && <RelinkForm source={source} busy={busy} onCancel={() => setMode(null)}
      onSubmit={(url) => void run(async () => {
        const next = await libraryApi.updateSource(source.id, { url })
        addToast(syncSummary(next.name, next.result))
      })} />}
    {mode === 'remove' && <RemoveConfirm source={source} frames={frames().length} busy={busy} onCancel={() => setMode(null)}
      onRemove={(withFrame) => void run(async () => {
        const ids = withFrame ? frames() : []
        await libraryApi.removeSource(source.id)
        if (ids.length) {
          editor.markHistoryStoppingPoint('Pinterest-Rahmen löschen')
          editor.deleteShapes(ids as TLShapeId[])
        }
        addToast({ title: `„${source.name}“ entfernt`, description: ids.length ? 'Verbindung und Rahmen gelöscht.' : 'Die Bilder auf dem Canvas bleiben.', severity: 'info' })
      })} />}
    {error && <p className="slate-pinterest-error" role="alert">{error}</p>}
  </div>
}

function RelinkForm({ source, busy, onSubmit, onCancel }: {
  source: InspirationSourceState; busy: boolean; onSubmit: (url: string) => void; onCancel: () => void
}) {
  const [url, setUrl] = useState(source.lastError ? '' : source.url)
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (url.trim()) onSubmit(url.trim())
  }
  return <form className="slate-pinterest-panel" onSubmit={submit}>
    <p>Neuer Link zum Board – Rahmen und bisherige Pins bleiben, neue Pins kommen dazu.</p>
    <input className="slate-brand-text" aria-label="Neuer Board-Link" placeholder="pinterest.com/<name>/<board>/" autoFocus
      value={url} disabled={busy} spellCheck={false} onChange={(event) => setUrl(event.currentTarget.value)}
      onKeyDown={(event) => { event.stopPropagation(); if (event.key === 'Escape') onCancel() }} />
    <div className="slate-pinterest-buttons">
      <button type="button" className="slate-library-text-button" onClick={onCancel}>Abbrechen</button>
      <button type="submit" className="slate-inspiration-connect" disabled={busy || !url.trim()}>{busy ? 'Prüft …' : 'Übernehmen'}</button>
    </div>
  </form>
}

function RemoveConfirm({ source, frames, busy, onRemove, onCancel }: {
  source: InspirationSourceState; frames: number; busy: boolean; onRemove: (withFrame: boolean) => void; onCancel: () => void
}) {
  const [withFrame, setWithFrame] = useState(false)
  return <div className="slate-pinterest-panel">
    <p>„{source.name}“ nicht mehr abgleichen? Die Pins verschwinden aus „Bilder“{frames ? '.' : ', die Bilder auf dem Canvas bleiben.'}</p>
    {frames > 0 && <label className="slate-pinterest-check">
      <input type="checkbox" checked={withFrame} onChange={(event) => setWithFrame(event.currentTarget.checked)} />
      Auch den Rahmen mit den Bildern auf diesem Board löschen
    </label>}
    <div className="slate-pinterest-buttons">
      <button type="button" className="slate-library-text-button" onClick={onCancel}>Abbrechen</button>
      <button type="button" className="slate-pinterest-danger" disabled={busy} onClick={() => onRemove(withFrame)}>
        {busy ? 'Entfernt …' : 'Entfernen'}
      </button>
    </div>
  </div>
}

/** The owner's other public boards (those with recent pins), one click to connect. */
function Suggestions({ owner, sources, onChange }: { owner?: string; sources: InspirationSourceState[]; onChange: () => void }) {
  const { board } = useBoardUi()
  const { addToast } = useToasts()
  const [user, setUser] = useState(() => owner ?? readUser())
  const [draft, setDraft] = useState('')
  const [discovery, setDiscovery] = useState<PinterestDiscovery | null>(null)
  const [error, setError] = useState('')
  const [connecting, setConnecting] = useState<string>()
  const connected = sources.map((source) => `${source.boardId ?? ''}|${source.url.toLowerCase()}`).join(',')

  useEffect(() => { if (owner) setUser(owner) }, [owner])
  useEffect(() => {
    if (!user) return
    let cancelled = false
    setError('')
    libraryApi.discover(user).then((result) => {
      if (cancelled) return
      setDiscovery(result)
      try { localStorage.setItem(USER_KEY, result.user) } catch { /* Storage may be disabled. */ }
    }, (reason) => { if (!cancelled) setError(message(reason)) })
    return () => { cancelled = true }
  }, [user, connected])

  async function connect(url: string, name: string) {
    setConnecting(url)
    setError('')
    try {
      const source = await libraryApi.connect(url, board)
      addToast({ ...syncSummary(name, source.result), title: `„${name}“ verbunden` })
    } catch (reason) {
      setError(message(reason))
    } finally {
      setConnecting(undefined)
      onChange()
    }
  }

  const open = discovery?.boards.filter((entry) => !entry.connected) ?? []
  return <>
    <h4 className="slate-pinterest-heading">
      {discovery ? `Weitere Boards von ${discovery.name}` : 'Deine Pinterest-Boards'}
      {discovery && !owner && <button type="button" className="slate-library-text-button" onClick={() => { setDiscovery(null); setUser('') }}>Ändern</button>}
    </h4>
    {!user && <form className="slate-inspiration-add" onSubmit={(event) => { event.preventDefault(); if (draft.trim()) setUser(draft.trim()) }}>
      <input className="slate-brand-text" aria-label="Pinterest-Name oder Profil-Link" placeholder="Pinterest-Name oder Profil-Link"
        value={draft} spellCheck={false} onChange={(event) => setDraft(event.currentTarget.value)} onKeyDown={(event) => event.stopPropagation()} />
      <button type="submit" className="slate-inspiration-connect slate-library-board-add" disabled={!draft.trim()}>Boards zeigen</button>
    </form>}
    {user && !discovery && !error && <p className="slate-pinterest-hint">Lädt Boards …</p>}
    {open.length > 0 && <div className="slate-pinterest-list">
      {open.map((entry) => <div key={entry.id} className="slate-pinterest-row">
        <span className="slate-pinterest-cover">
          {entry.thumbnail ? <img src={entry.thumbnail} alt="" loading="lazy" draggable={false} /> : <Icon name="pin" size={14} />}
        </span>
        <span className="slate-pinterest-text">
          <a href={entry.url} target="_blank" rel="noreferrer" data-tooltip="Auf Pinterest öffnen">{entry.name}</a>
          <small>{pins(entry.pinCount)}{entry.pinCount > 50 ? ' · die 50 neuesten' : ''}</small>
        </span>
        <button type="button" className="slate-library-text-button slate-pinterest-add" disabled={!!connecting}
          onClick={() => void connect(entry.url, entry.name)}>{connecting === entry.url ? 'Verbindet …' : 'Verbinden'}</button>
      </div>)}
    </div>}
    {discovery && !open.length && <p className="slate-pinterest-hint">Alle Boards mit neuen Pins sind verbunden.</p>}
    {discovery && <p className="slate-pinterest-hint">Hier erscheinen Boards mit neuen Pins. Andere per Link verbinden.</p>}
    {error && <p className="slate-pinterest-error" role="alert">{error}</p>}
  </>
}
