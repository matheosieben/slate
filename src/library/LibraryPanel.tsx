import { useCallback, useEffect, useMemo, useState, type DragEvent } from 'react'
import { useEditor, useToasts, useValue } from 'tldraw'
import { CLIPBOARD_CHANGED, type ClipboardState } from '../../shared/clipboard'
import { INSPIRATION_CHANGED, type InspirationImage, type InspirationSourceState } from '../../shared/inspiration'
import { MAX_IMAGE_REFS } from '../../shared/pipeline'
import { useBoardUi } from '../ui/boardContext'
import { Icon, type IconName } from '../ui/Icon'
import { PinterestBoards, syncSummary } from '../inspiration/PinterestBoards'
import { addedRefs, addToCard, generatorWith, LIBRARY_DRAG, placeItems, selectedCard, type LibraryItem } from './actions'
import { openAdaptAgent } from '../adapt/open'
import { libraryApi } from './api'

type View = 'clipboard' | 'pinterest'
const VIEW_KEY = 'slate:library-view'
const message = (error: unknown) => error instanceof Error ? error.message : String(error)

function readView(): View {
  try { return localStorage.getItem(VIEW_KEY) === 'pinterest' ? 'pinterest' : 'clipboard' } catch { return 'clipboard' }
}

function ago(ms: number) {
  const minutes = Math.round((Date.now() - ms) / 60_000)
  if (minutes < 1) return 'gerade eben'
  if (minutes < 60) return `vor ${minutes} Min.`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `vor ${hours} Std.`
  return `vor ${Math.round(hours / 24)} ${Math.round(hours / 24) === 1 ? 'Tag' : 'Tagen'}`
}

/** A grid tile: the item plus its tooltip (and the pin's Pinterest link). */
type Tile = LibraryItem & { tooltip: string; link?: string }

const clipItems = (state: ClipboardState | null): Tile[] => (state?.entries ?? []).map((entry) => ({
  kind: 'clipboard', key: `c:${entry.id}`, id: entry.id, url: entry.url, w: entry.w, h: entry.h, name: entry.name,
  tooltip: [entry.name, `${entry.w} × ${entry.h}`, ago(entry.at)].filter(Boolean).join(' · '),
}))

const pinItems = (pins: InspirationImage[]): Tile[] => pins.map((pin) => ({
  kind: 'pin', key: `p:${pin.key}`, src: pin.src, w: pin.w, h: pin.h, name: pin.title, link: pin.link,
  tooltip: [pin.title, pin.source].filter(Boolean).join(' · ') || 'Pin',
}))

/**
 * „Bilder“: the clipboard history and the Pinterest pins as a grid. Select images and place them,
 * start a generate card with them (optionally briefed in the chat) or drag them onto the canvas –
 * onto a generate card they become references.
 */
export function LibraryPanel() {
  const editor = useEditor()
  const { board } = useBoardUi()
  const { addToast } = useToasts()
  const [view, setViewState] = useState<View>(readView)
  const [clipboard, setClipboard] = useState<ClipboardState | null>(null)
  const [pins, setPins] = useState<InspirationImage[] | null>(null)
  const [sources, setSources] = useState<InspirationSourceState[]>([])
  const [source, setSource] = useState('')
  const [selected, setSelected] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [managing, setManaging] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [confirmClear, setConfirmClear] = useState(false)
  const [error, setError] = useState('')
  const card = useValue('library selected card', () => selectedCard(editor), [editor])

  const loadClipboard = useCallback(async () => {
    try {
      setClipboard(await libraryApi.clipboard())
    } catch (error) {
      setClipboard({ available: false, enabled: false, watching: false, error: message(error), keepDays: 7, entries: [] })
    }
  }, [])
  const loadPins = useCallback(async () => {
    try {
      const [images, list] = await Promise.all([libraryApi.pins(), libraryApi.sources()])
      setPins(images)
      setSources(list)
    } catch (error) {
      setPins([])
      setError(message(error))
    }
  }, [])

  useEffect(() => {
    void loadClipboard()
    void loadPins()
    const hot = import.meta.hot
    const onClipboard = () => void loadClipboard()
    const onPins = () => void loadPins()
    hot?.on(CLIPBOARD_CHANGED, onClipboard)
    hot?.on(INSPIRATION_CHANGED, onPins)
    // Relative times and the retention window move on; the server also notifies on changes.
    const interval = setInterval(() => { if (!document.hidden) void loadClipboard() }, 60_000)
    return () => {
      hot?.off(CLIPBOARD_CHANGED, onClipboard)
      hot?.off(INSPIRATION_CHANGED, onPins)
      clearInterval(interval)
    }
  }, [loadClipboard, loadPins])

  // Drops on the canvas are handled by installLibraryDrop (installed by the file panel).

  const items = useMemo(() => view === 'clipboard' ? clipItems(clipboard)
    : pinItems((pins ?? []).filter((pin) => !source || pin.sourceId === source)), [view, clipboard, pins, source])
  const picked = selected.flatMap((key) => items.find((item) => item.key === key) ?? [])
  useEffect(() => { setSelected((keys) => keys.filter((key) => items.some((item) => item.key === key))) }, [items])

  function setView(next: View) {
    setViewState(next)
    setSelected([])
    setManaging(false)
    setError('')
    try { localStorage.setItem(VIEW_KEY, next) } catch { /* Storage may be disabled. */ }
  }

  const toggle = (key: string) => setSelected((keys) => keys.includes(key) ? keys.filter((entry) => entry !== key) : [...keys, key])

  async function act(task: () => Promise<unknown>, done?: string) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await task()
      setSelected([])
      if (done) addToast({ title: done, severity: 'success' })
    } catch (error) {
      setError(message(error))
    } finally {
      setBusy(false)
    }
  }

  function dragStart(event: DragEvent, item: Tile) {
    const group = selected.includes(item.key) ? picked : [item]
    event.dataTransfer.setData(LIBRARY_DRAG, JSON.stringify(group.map(({ tooltip: _tooltip, link: _link, ...entry }) => entry)))
    event.dataTransfer.effectAllowed = 'copy'
  }

  const tooMany = picked.length > MAX_IMAGE_REFS
  // Without a connected board the management view (connect + suggestions) is the Pinterest tab.
  const manage = view === 'pinterest' && (managing || (pins !== null && !sources.length))
  const broken = sources.filter((entry) => entry.lastError)

  function syncAll() {
    setSyncing(true)
    setError('')
    void libraryApi.sync().then((results) => {
      const changed = results.filter((result) => result.added || result.removed || result.moved || result.error)
      if (changed.length === 1) {
        addToast(syncSummary(sources.find((entry) => entry.id === changed[0].id)?.name ?? 'Pinterest', changed[0]))
      } else {
        const added = results.reduce((sum, result) => sum + result.added, 0)
        addToast({ title: 'Pinterest aktualisiert', description: added ? `${added} neue Pins.` : 'Keine neuen Pins.', severity: 'success' })
      }
    }).catch((error) => setError(message(error))).finally(() => {
      setSyncing(false)
      void loadPins()
    })
  }

  return <div className="slate-library">
    <div className="slate-library-switch" role="tablist" aria-label="Bildquelle">
      {(['clipboard', 'pinterest'] as const).map((entry) => <button key={entry} type="button" role="tab" aria-selected={view === entry}
        onClick={() => setView(entry)}>
        <Icon name={entry === 'clipboard' ? 'copy' : 'pin'} size={13} />
        {entry === 'clipboard' ? 'Zwischenablage' : 'Pinterest'}
        <span className="slate-library-count">{entry === 'clipboard' ? clipboard?.entries.length ?? '' : pins?.length ?? ''}</span>
      </button>)}
    </div>

    {view === 'clipboard' && <ClipboardBar state={clipboard} confirmClear={confirmClear} setConfirmClear={setConfirmClear}
      onChange={setClipboard} onError={setError} />}
    {view === 'pinterest' && <div className="slate-library-bar">
      {manage ? <>
        {sources.length > 0 ? <button type="button" className="slate-library-text-button slate-library-back" onClick={() => setManaging(false)}>
          <Icon name="chevronRight" size={12} />Zurück zu den Pins
        </button> : <span className="slate-library-status">Pinterest-Boards</span>}
      </> : <>
        <label className="slate-library-select">
          <select value={source} aria-label="Pinterest-Board" onChange={(event) => setSource(event.currentTarget.value)}>
            <option value="">Alle Boards ({pins?.length ?? 0})</option>
            {sources.map((entry) => <option key={entry.id} value={entry.id}>
              {entry.name} ({(pins ?? []).filter((pin) => pin.sourceId === entry.id).length})
            </option>)}
          </select>
          <Icon name="chevron" size={12} />
        </label>
        <button type="button" className="slate-inspiration-connect slate-library-board-add" data-alert={broken.length > 0 || undefined}
          data-tooltip="Boards verbinden, aktualisieren, pausieren oder entfernen" onClick={() => setManaging(true)}>Boards</button>
      </>}
      <button type="button" className="slate-icon-button" aria-label="Alle Boards aktualisieren" data-tooltip="Alle Boards jetzt aktualisieren"
        disabled={syncing || !sources.length} data-spinning={syncing || undefined} onClick={syncAll}><Icon name="refresh" size={14} /></button>
    </div>}

    {view === 'pinterest' && !manage && broken.length > 0 && <button type="button" className="slate-library-alert" onClick={() => setManaging(true)}>
      <Icon name="pin" size={13} />
      <span>{broken.length === 1 ? `„${broken[0].name}“ ist bei Pinterest nicht erreichbar.` : `${broken.length} Boards sind bei Pinterest nicht erreichbar.`}</span>
      <b>Beheben</b>
    </button>}

    <div className="slate-library-scroll">
      {manage && <PinterestBoards sources={sources} onChange={() => {
        setSource('')
        void loadPins()
      }} />}
      {view === 'clipboard' && clipboard && !items.length && <div className="slate-library-empty">
        <Icon name="copy" size={20} />
        {clipboard.available
          ? <><p>{clipboard.enabled ? 'Noch keine kopierten Bilder' : 'Pausiert'}</p>
            <small>{clipboard.enabled
              ? `Kopiere ein Bild – im Browser „Bild kopieren“, ein Screenshot mit ⌘⇧⌃4 oder eine Bilddatei im Finder. Bilder bleiben ${clipboard.keepDays} Tage.`
              : 'Neue Bilder in der Zwischenablage werden gerade nicht erfasst.'}</small></>
          : <><p>Zwischenablage nicht verfügbar</p><small>{clipboard.error}</small></>}
      </div>}
      {view === 'pinterest' && !manage && pins && !items.length && <div className="slate-library-empty">
        <Icon name="pin" size={20} />
        <p>Noch keine Pins geladen</p>
        <small>Mit ↻ jetzt aktualisieren.</small>
      </div>}
      {!manage && items.length > 0 && <div className="slate-library-grid">
        {items.map((item) => {
          const index = selected.indexOf(item.key)
          return <div key={item.key} className="slate-library-tile" data-selected={index >= 0 || undefined}>
            <button type="button" className="slate-library-image" aria-pressed={index >= 0} data-tooltip={item.tooltip}
              aria-label={`${item.tooltip} – auswählen oder auf den Canvas ziehen`} draggable
              onDragStart={(event) => dragStart(event, item)} onClick={() => toggle(item.key)}
              onDoubleClick={() => void act(() => placeItems(editor, board, [item]))}>
              <img src={item.kind === 'clipboard' ? item.url : item.src} alt="" loading="lazy" decoding="async" draggable={false} />
            </button>
            {index >= 0 && <span className="slate-library-index">{index + 1}</span>}
            {item.kind === 'clipboard' && <button type="button" className="slate-library-remove" aria-label="Aus der Liste entfernen"
              data-tooltip="Aus der Liste entfernen" onClick={() => {
                void libraryApi.remove(item.id).then(loadClipboard).catch((error) => setError(message(error)))
              }}><Icon name="close" size={10} /></button>}
            {item.link && <a className="slate-library-remove" href={item.link} target="_blank" rel="noreferrer"
              aria-label="Pin auf Pinterest öffnen" data-tooltip="Auf Pinterest öffnen"><Icon name="arrow" size={10} /></a>}
          </div>
        })}
      </div>}
    </div>

    {error && <p className="slate-library-error" role="alert">{error}</p>}
    {!manage && picked.length > 0 && <div className="slate-library-actions" aria-busy={busy}>
      <div className="slate-library-actions-head">
        <span>{picked.length} ausgewählt{tooMany ? ` – höchstens ${MAX_IMAGE_REFS} als Referenzen` : ''}</span>
        <button type="button" className="slate-library-text-button" onClick={() => setSelected([])}>Aufheben</button>
      </div>
      <div className="slate-library-actions-row">
        <ActionButton icon="imagePlus" label="Platzieren" tooltip="Auf den Canvas legen (oder ziehen)" disabled={busy}
          onClick={() => void act(() => placeItems(editor, board, picked))} />
        <ActionButton icon="sparkles" label="Generieren" primary disabled={busy || tooMany}
          tooltip="Neue Generator-Karte mit diesen Bildern als Referenzen"
          onClick={() => void act(() => generatorWith(editor, board, picked))} />
        <ActionButton icon="chat" label="Adaptieren" disabled={busy}
          tooltip="Auf den Canvas legen und durchs Brand Brain für deine Marke adaptieren (Skill slate-adapt)"
          onClick={() => void act(async () => openAdaptAgent(editor, await placeItems(editor, board, picked)))} />
        <ActionButton icon="inspect" label="UI studieren" disabled={busy}
          tooltip="Website-/UI-Screenshot im ibelick-Stil als echte HTML/CSS-Komponenten studieren (extract-taste)"
          onClick={() => void act(async () => openAdaptAgent(editor, await placeItems(editor, board, picked), { mode: 'ui-study' }))} />
        <ActionButton icon="chat" label="Besprechen" disabled={busy || tooMany}
          tooltip="Neue Karte mit diesen Bildern – und gleich im Chat besprechen"
          onClick={() => void act(() => generatorWith(editor, board, picked, { briefing: true }))} />
        {card && <ActionButton icon="link" label="Zur Karte" disabled={busy}
          tooltip="Zur ausgewählten Karte hinzufügen – Generator: als Referenzen, Agent-Karte: als Kontext (z. B. für den Taste)"
          onClick={() => void act(() => addToCard(editor, board, card, picked), addedRefs(picked.length))} />}
      </div>
    </div>}
  </div>
}

function ActionButton({ icon, label, tooltip, onClick, disabled, primary }: {
  icon: IconName; label: string; tooltip: string; onClick: () => void; disabled?: boolean; primary?: boolean
}) {
  return <button type="button" className="slate-library-action" data-primary={primary || undefined} disabled={disabled}
    data-tooltip={tooltip} onClick={onClick}><Icon name={icon} size={13} />{label}</button>
}

function ClipboardBar({ state, confirmClear, setConfirmClear, onChange, onError }: {
  state: ClipboardState | null; confirmClear: boolean; setConfirmClear: (value: boolean) => void
  onChange: (state: ClipboardState) => void; onError: (error: string) => void
}) {
  useEffect(() => {
    if (!confirmClear) return
    const timer = setTimeout(() => setConfirmClear(false), 3000)
    return () => clearTimeout(timer)
  }, [confirmClear, setConfirmClear])
  if (!state) return <div className="slate-library-bar"><span className="slate-library-status">Lädt …</span></div>
  const status = !state.available ? 'error' : !state.enabled ? 'paused' : state.watching ? 'on' : 'starting'
  const label = { error: 'Nicht verfügbar', paused: 'Pausiert', on: `Beobachtet · ${state.keepDays} Tage`, starting: 'Startet …' }[status]
  return <div className="slate-library-bar">
    <span className="slate-library-status" data-status={status} data-tooltip={state.error ?? 'Kopierte Bilder (nie Text) landen hier – lokal in clipboard/, nur auf diesem Mac.'}>
      <i />{label}
    </span>
    {state.available && <button type="button" className="slate-icon-button" aria-pressed={!state.enabled}
      aria-label={state.enabled ? 'Pausieren' : 'Fortsetzen'} data-tooltip={state.enabled ? 'Beobachtung pausieren' : 'Beobachtung fortsetzen'}
      onClick={() => void libraryApi.setWatching(!state.enabled).then(onChange).catch((error) => onError(message(error)))}>
      <Icon name={state.enabled ? 'pause' : 'play'} size={14} />
    </button>}
    <button type="button" className="slate-library-text-button" data-danger={confirmClear || undefined}
      disabled={!state.entries.length} onClick={() => {
        if (!confirmClear) return setConfirmClear(true)
        setConfirmClear(false)
        void libraryApi.clear().then(onChange).catch((error) => onError(message(error)))
      }}>{confirmClear ? 'Wirklich leeren?' : 'Leeren'}</button>
  </div>
}
