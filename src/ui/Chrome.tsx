import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { useActions, useEditor, useTldrawUiComponents, useToasts, useValue } from 'tldraw'
import { BoardMenu } from '../boards/BoardMenu'
import { areaAt, getAreas } from '../areas/model'
import { tidyArea, tidyBoard, tidySummary } from '../areas/tidy'
import { useBoardUi } from './boardContext'
import { DesignPanel } from './DesignPanel'
import { Icon, IconButton, MenuButton, type IconName } from './Icon'
import { Layers } from './Layers'
import { chatRequest } from '../chat/briefing'
import { installColorDrop } from '../brand/actions'
import { paletteRequest } from '../brand/extract'
import { installLibraryDrop } from '../library/actions'
import { installNotesDrop } from '../notes/actions'
import { installPanelDrops } from './panelDrops'
import { Popover } from './Popover'

const BrandPanel = lazy(() => import('../brand/BrandPanel').then((module) => ({ default: module.BrandPanel })))
const ChatPanel = lazy(() => import('../chat/ChatPanel').then((module) => ({ default: module.ChatPanel })))
const LibraryPanel = lazy(() => import('../library/LibraryPanel').then((module) => ({ default: module.LibraryPanel })))
const AreasPanel = lazy(() => import('../areas/AreasPanel').then((module) => ({ default: module.AreasPanel })))
const NotesPanel = lazy(() => import('../notes/NotesPanel').then((module) => ({ default: module.NotesPanel })))
const HistoryPanel = lazy(() => import('../history/HistoryPanel').then((module) => ({ default: module.HistoryPanel })))
export const COLOR_KEY = 'slate:color-scheme'
type SidePanelTab = 'layers' | 'areas' | 'notes' | 'brand' | 'images' | 'history' | 'chat'
/** The panel icons in the file bar, in order; each can be hidden (right-click on the icons). */
const TABS: { id: SidePanelTab; icon: IconName; label: string; tooltip?: string }[] = [
  { id: 'layers', icon: 'layers', label: 'Ebenen' },
  { id: 'areas', icon: 'areas', label: 'Bereiche' },
  { id: 'notes', icon: 'notepad', label: 'Notizen' },
  { id: 'brand', icon: 'palette', label: 'Marken-Kit' },
  { id: 'images', icon: 'images', label: 'Bilder', tooltip: 'Bilder: Zwischenablage und Pinterest' },
  { id: 'history', icon: 'history', label: 'Verlauf', tooltip: 'Verlauf: alles Generierte dieses Boards' },
  { id: 'chat', icon: 'chat', label: 'Chat', tooltip: 'Chat mit T3' },
]
const TAB_LABELS = Object.fromEntries(TABS.map((tab) => [tab.id, tab.label])) as Record<SidePanelTab, string>
const WIDE_TABS: SidePanelTab[] = ['notes', 'images', 'history', 'chat']
const HIDDEN_KEY = 'slate:hidden-panels'

function readHidden(): SidePanelTab[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? '[]')
    return Array.isArray(value) ? TABS.map((tab) => tab.id).filter((id) => value.includes(id)) : []
  } catch { return [] }
}
const message = (error: unknown) => error instanceof Error ? error.message : String(error)

export function FilePanel() {
  const ui = useBoardUi()
  const editor = useEditor()
  const actions = useActions()
  const dark = useValue('slate color scheme', () => editor.getColorMode() === 'dark', [editor])
  const undo = useValue('slate can undo', () => editor.canUndo(), [editor])
  const redo = useValue('slate can redo', () => editor.canRedo(), [editor])
  // Primitive values: an object would be new on every camera frame and re-render the whole panel.
  const hereAreaId = useValue('slate menu area in view', () => areaAt(editor, editor.getViewportPageBounds().center)?.id, [editor])
  const hereAreaName = useValue('slate menu area name', () => hereAreaId && getAreas(editor).find((area) => area.id === hereAreaId)?.name, [editor, hereAreaId])
  const hereArea = hereAreaId && hereAreaName ? { id: hereAreaId, name: hereAreaName } : undefined
  const [panel, setPanelState] = useState<SidePanelTab | null>(null)
  // The chat stays mounted while the panel is open, so switching tabs keeps its state.
  const [chatOpened, setChatOpened] = useState(false)
  const setPanel = (tab: SidePanelTab | null) => {
    if (tab !== 'brand') paletteRequest(editor).set(null)
    setPanelState(tab)
    if (tab === 'chat') setChatOpened(true)
    if (tab === null) setChatOpened(false)
  }
  const toggle = (tab: SidePanelTab) => setPanel(panel === tab ? null : tab)
  const [hidden, setHiddenState] = useState<SidePanelTab[]>(readHidden)
  const [railMenu, setRailMenu] = useState<{ x: number; y: number } | null>(null)
  const setHidden = (next: SidePanelTab[]) => {
    setHiddenState(next)
    try { localStorage.setItem(HIDDEN_KEY, JSON.stringify(next)) } catch { /* Storage may be disabled. */ }
  }
  const fileBar = useRef<HTMLDivElement>(null)
  const closeRailMenu = useCallback(() => setRailMenu(null), [])
  // A generate card asks for the chat („Erst besprechen“, „Briefing läuft“): the chat panel handles it.
  const chatWanted = useValue('slate chat request', () => !!chatRequest(editor).get(), [editor])
  useEffect(() => {
    if (!chatWanted) return
    paletteRequest(editor).set(null)
    setPanelState('chat')
    setChatOpened(true)
  }, [chatWanted, editor])
  // Swatches (Marken-Kit, „Passende Farben“) can be dragged onto layers anywhere.
  useEffect(() => installColorDrop(editor), [editor])
  useEffect(() => installPanelDrops(editor), [editor])
  // A canvas selection dragged onto the notepad (panel or card) attaches to a note; images of a
  // note (or of the „Bilder“ panel) dragged onto the canvas land there or on a generate card.
  const { addToast } = useToasts()
  useEffect(() => {
    const report = (error: unknown, done?: string) => {
      if (error) addToast({ title: message(error), severity: 'error' })
      else if (done) addToast({ title: done, severity: 'success' })
    }
    const stopNotes = installNotesDrop(editor, ui.board, report)
    const stopLibrary = installLibraryDrop(editor, ui.board, report)
    return () => { stopNotes(); stopLibrary() }
  }, [editor, ui.board, addToast])
  const palette = useValue('slate palette reveal', () => paletteRequest(editor).get(), [editor])
  useEffect(() => {
    if (palette) setPanelState('brand')
  }, [palette])

  function changeTheme() {
    const colorScheme = dark ? 'light' : 'dark'
    editor.user.updateUserPreferences({ colorScheme })
    try { localStorage.setItem(COLOR_KEY, colorScheme) } catch { /* Storage may be disabled. */ }
  }

  return <div className="slate-file-stack" data-wide={(panel && WIDE_TABS.includes(panel)) || undefined}>
    <div ref={fileBar} className="slate-surface slate-file">
      <Popover label="Slate-Menü" trigger={<><img className="slate-logo" src="/favicon.svg" alt="" draggable={false} />
        <span className="slate-file-name">{ui.board}</span><Icon name="chevron" size={12} /></>}>
        {(close) => <div className="slate-file-menu">
          <BoardMenu close={close} />
          <div className="slate-menu-divider" />
          <MenuButton icon={dark ? 'sun' : 'moon'} onClick={() => { changeTheme(); close(); editor.focus() }}>
            {dark ? 'Heller Modus' : 'Dunkler Modus'}
          </MenuButton>
          <MenuButton icon="undo" shortcut="⌘ Z" disabled={!undo}
            onClick={() => { close(); actions.undo.onSelect('menu'); editor.focus() }}>Rückgängig</MenuButton>
          <MenuButton icon="redo" shortcut="⇧ ⌘ Z" disabled={!redo}
            onClick={() => { close(); actions.redo.onSelect('menu'); editor.focus() }}>Wiederholen</MenuButton>
          <div className="slate-menu-divider" />
          {hereArea && <MenuButton icon="brush" onClick={() => {
            close()
            const result = tidyArea(editor, hereArea.id)
            addToast({ ...tidySummary(result), severity: 'success' })
            editor.focus()
          }}>Bereich „{hereArea.name}“ aufräumen</MenuButton>}
          <MenuButton icon="brush" onClick={() => {
            close()
            const result = tidyBoard(editor)
            editor.zoomToFit({ animation: { duration: 320 } })
            addToast({ ...tidySummary(result), severity: 'success' })
            editor.focus()
          }}>{hereArea ? 'Gesamtes Board aufräumen' : 'Board aufräumen'}</MenuButton>
          <div className="slate-menu-divider" />
          <MenuButton icon="export" onClick={() => {
            close()
            ui.setInspectOpen(true)
            requestAnimationFrame(() => editor.getContainer().querySelector('[data-slate-export]')?.scrollIntoView({ block: 'nearest' }))
          }}>Export …</MenuButton>
          <MenuButton icon="keys" onClick={() => {
            close()
            actions['open-kbd-shortcuts'].onSelect('menu')
          }}>Tastenkürzel</MenuButton>
          <MenuButton icon="panelLeft" onClick={() => {
            close()
            const bounds = fileBar.current?.getBoundingClientRect()
            setRailMenu({ x: (bounds?.right ?? 240) - 220, y: (bounds?.bottom ?? 48) + 6 })
          }}>Seitenleiste anpassen …</MenuButton>
        </div>}
      </Popover>
      <span className="slate-file-actions" onContextMenu={(event) => {
        event.preventDefault()
        setRailMenu({ x: event.clientX, y: event.clientY })
      }}>
        {TABS.filter((tab) => !hidden.includes(tab.id) || panel === tab.id).map((tab) =>
          <IconButton key={tab.id} icon={tab.icon} label={tab.tooltip ?? tab.label} active={panel === tab.id} onClick={() => toggle(tab.id)} />)}
      </span>
    </div>
    {railMenu && <RailMenu at={railMenu} hidden={hidden} close={closeRailMenu} onShowAll={() => setHidden([])} onChange={(id, visible) => {
      setHidden(visible ? hidden.filter((entry) => entry !== id) : [...hidden, id])
      if (!visible && panel === id) setPanel(null)
    }} />}
    {ui.error && <div role="alert" className="slate-surface slate-board-error">{ui.error}</div>}
    {panel && <section className="slate-surface slate-side-panel" data-tab={panel} aria-labelledby="slate-side-title">
      <div className="slate-panel-heading slate-side-heading">
        <h2 id="slate-side-title">{TAB_LABELS[panel]}</h2>
        <IconButton icon="close" label="Panel schließen" onClick={() => setPanel(null)} size={14} />
      </div>
      {panel === 'layers' && <Layers />}
      {panel === 'areas' && <Suspense fallback={null}><AreasPanel /></Suspense>}
      {panel === 'notes' && <Suspense fallback={null}><NotesPanel /></Suspense>}
      {/* Separate boundaries: loading one panel's code never hides the (kept-alive) chat. */}
      {panel === 'brand' && <Suspense fallback={null}><div className="slate-side-scroll"><BrandPanel /></div></Suspense>}
      {panel === 'images' && <Suspense fallback={null}><LibraryPanel /></Suspense>}
      {panel === 'history' && <Suspense fallback={null}><HistoryPanel /></Suspense>}
      {chatOpened && <Suspense fallback={null}><ChatPanel visible={panel === 'chat'} /></Suspense>}
    </section>}
  </div>
}

/** „Seitenleiste anpassen“: which panel icons the file bar shows. */
function RailMenu({ at, hidden, close, onChange, onShowAll }: {
  at: { x: number; y: number }; hidden: SidePanelTab[]; close: () => void
  onChange: (id: SidePanelTab, visible: boolean) => void; onShowAll: () => void
}) {
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const outside = (event: PointerEvent) => { if (event.target instanceof Node && !root.current?.contains(event.target)) close() }
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') close() }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [close])
  const left = Math.max(8, Math.min(at.x, window.innerWidth - 236))
  const top = Math.max(8, Math.min(at.y, window.innerHeight - 320))
  return <div ref={root} className="slate-surface slate-popover-content slate-rail-menu" role="menu" style={{ left, top }}
    onContextMenu={(event) => event.preventDefault()}>
    <div className="slate-menu-title">Seitenleiste anzeigen</div>
    {TABS.map((tab) => <MenuButton key={tab.id} icon={tab.icon} checked={!hidden.includes(tab.id)}
      onClick={() => onChange(tab.id, hidden.includes(tab.id))}>{tab.label}</MenuButton>)}
    <div className="slate-menu-divider" />
    <MenuButton icon="refresh" disabled={!hidden.length} onClick={() => { onShowAll(); close() }}>
      Alle einblenden</MenuButton>
  </div>
}

const zoomItems = [
  ['zoom-in', 'Vergrößern', '⌘ +', 'plus'],
  ['zoom-out', 'Verkleinern', '⌘ −', 'minus'],
  ['zoom-to-100', 'Auf 100 % zoomen', '⇧ 0', undefined],
  ['zoom-to-fit', 'Alles einpassen', '⇧ 1', undefined],
  ['zoom-to-selection', 'Auswahl einpassen', '⇧ 2', undefined],
] as const

export function ZoomMenu() {
  const editor = useEditor()
  const actions = useActions()
  const zoom = useValue('slate zoom percentage', () => Math.round(editor.getZoomLevel() * 100), [editor])
  const hasSelection = useValue('slate zoom selection', () => editor.getSelectedShapeIds().length > 0, [editor])
  return <Popover label="Zoom-Menü" trigger={<><span>{zoom} %</span><Icon name="chevron" size={12} /></>} align="end" className="slate-zoom">
    {(close) => <><div className="slate-menu-title">Ansicht</div>
      {zoomItems.map(([id, label, shortcut, icon]) => <MenuButton key={id} icon={icon} shortcut={shortcut}
        disabled={id === 'zoom-to-selection' && !hasSelection}
        onClick={() => { close(); actions[id].onSelect('menu'); editor.focus() }}>{label}</MenuButton>)}
    </>}
  </Popover>
}

export function InspectorPanel() {
  const { ZoomMenu } = useTldrawUiComponents()
  const { inspectOpen, setInspectOpen } = useBoardUi()
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle')

  async function share() {
    try {
      await navigator.clipboard.writeText(location.href)
      setCopyState('copied')
    } catch {
      setCopyState('failed')
    }
    setTimeout(() => setCopyState('idle'), 2200)
  }

  return <div className="slate-inspector-stack" data-open={inspectOpen}>
    <div className="slate-surface slate-view">
      {ZoomMenu && <ZoomMenu />}
      <button className="slate-share" type="button" aria-label="Board-Link kopieren" data-tooltip="Board-Link kopieren" onClick={() => void share()}>
        <Icon name={copyState === 'copied' ? 'check' : 'link'} size={15} />
        <span aria-live="polite">{copyState === 'copied' ? 'Kopiert' : copyState === 'failed' ? 'Fehlgeschlagen' : 'Link kopieren'}</span>
      </button>
      <div className="slate-mobile-inspector-open">
        <IconButton icon="inspect" label="Design anzeigen" active={inspectOpen} onClick={() => setInspectOpen(!inspectOpen)} />
      </div>
    </div>
    <DesignPanel close={() => setInspectOpen(false)} />
  </div>
}
