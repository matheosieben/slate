import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useEditor, useToasts } from 'tldraw'
import { PROTECTED_BOARDS, type BoardAdminState, type BoardInfo, type BoardTrashEntry } from '../../shared/boards'
import { BOARD_CHANGED, BOARD_NAME_PATTERN, DEFAULT_BOARD, isBoardName } from '../../shared/slate'
import { useBoardUi } from '../ui/boardContext'
import { Icon, MenuButton } from '../ui/Icon'
import { boardAdmin } from './api'

/**
 * Boards section of the file menu: switch, create, rename, duplicate, delete (into the trash) and
 * restore. Everything is also available to agents (CLI `board …`, MCP `board_manage`).
 */

type Mode = { kind: 'rename' | 'duplicate' | 'delete'; name: string }

function ago(iso: string) {
  const minutes = Math.round((Date.now() - Date.parse(iso)) / 60_000)
  if (!Number.isFinite(minutes)) return ''
  if (minutes < 1) return 'gerade eben'
  if (minutes < 60) return `vor ${minutes} Min.`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `vor ${hours} Std.`
  const days = Math.round(hours / 24)
  return days < 7 ? `vor ${days} ${days === 1 ? 'Tag' : 'Tagen'}` : new Date(iso).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' })
}

function size(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0).replace('.', ',')} MB`
}

/** „Mein Board“ → „mein-board“ (the pattern board names follow). */
export function slugify(text: string) {
  return text.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/[^a-z0-9_-]+/g, '-').replace(/^[-_]+|-+$/g, '').slice(0, 64)
}

function freeName(base: string, taken: string[]) {
  let name = `${base}-kopie`.slice(0, 64)
  for (let n = 2; taken.includes(name); n++) name = `${base}-kopie-${n}`.slice(0, 64)
  return name
}

function NameForm({ initial, label, busy, onSubmit, onCancel }: {
  initial: string; label: string; busy: boolean; onSubmit: (name: string) => void; onCancel: () => void
}) {
  const [value, setValue] = useState(initial)
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => { field.current?.select() }, [])
  const name = slugify(value)
  return <form className="slate-board-form" onSubmit={(event: FormEvent) => {
    event.preventDefault()
    if (isBoardName(name)) onSubmit(name)
  }}>
    <input ref={field} value={value} aria-label={label} maxLength={64} autoFocus disabled={busy}
      onChange={(event) => setValue(event.currentTarget.value)}
      onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); onCancel() } }} />
    <button type="submit" className="slate-action" disabled={busy || !isBoardName(name) || name === initial && label === 'Neuer Name'}>OK</button>
  </form>
}

export function BoardMenu({ close }: { close: () => void }) {
  const editor = useEditor()
  const ui = useBoardUi()
  const { addToast } = useToasts()
  const [state, setState] = useState<BoardAdminState | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [mode, setMode] = useState<Mode | null>(null)
  const [trashOpen, setTrashOpen] = useState(false)
  const [purging, setPurging] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(() => {
    boardAdmin.state().then(setState, (error: unknown) => setError(error instanceof Error ? error.message : String(error)))
  }, [])
  useEffect(() => {
    load()
    import.meta.hot?.on(BOARD_CHANGED, load)
    return () => import.meta.hot?.off(BOARD_CHANGED, load)
  }, [load])

  // The open board may not be saved yet; the list always shows it.
  const known = state?.boards ?? []
  const rows: BoardInfo[] = [...known]
  for (const name of [ui.board, DEFAULT_BOARD, ...ui.boards]) {
    if (!rows.some((row) => row.name === name)) rows.push({ name, updatedAt: '', bytes: 0, images: 0, sources: 0, protected: PROTECTED_BOARDS.includes(name) })
  }
  rows.sort((a, b) => a.name.localeCompare(b.name))
  const names = rows.map((row) => row.name)
  const trash = state?.trash ?? []

  async function act(work: () => Promise<void>) {
    setBusy(true)
    setError('')
    try {
      await work()
      setMode(null)
      setOpen(null)
      load()
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(false)
    }
  }

  /** Pending edits of the open board reach the disk before its file is renamed, copied or moved. */
  async function settle(name: string) {
    if (name === ui.board && !(await ui.flush())) throw new Error('Das Board konnte nicht gespeichert werden – bitte erneut versuchen.')
  }

  const rename = (from: string, to: string) => act(async () => {
    await settle(from)
    await boardAdmin.rename(from, to)
    addToast({ title: `Umbenannt in „${to}“`, severity: 'success' })
  })

  const duplicate = (from: string, to: string) => act(async () => {
    await settle(from)
    await boardAdmin.duplicate(from, to)
    addToast({
      title: `Kopie „${to}“ angelegt`, description: 'Mit allen Bildern; Pinterest-Verbindungen und Claude-Gespräche bleiben beim Original.',
      severity: 'success', actions: [{ type: 'primary', label: 'Öffnen', onClick: () => void ui.selectBoard(to) }],
    })
  })

  const restore = (entry: Pick<BoardTrashEntry, 'id' | 'name'>, openAfter = false) => act(async () => {
    const board = await boardAdmin.restore(entry.id)
    if (openAfter) await ui.selectBoard(board.name)
    else addToast({
      title: board.name === entry.name ? `„${board.name}“ wiederhergestellt` : `Als „${board.name}“ wiederhergestellt`, severity: 'success',
      actions: [{ type: 'primary', label: 'Öffnen', onClick: () => void ui.selectBoard(board.name) }],
    })
  })

  const remove = (name: string) => act(async () => {
    const wasOpen = name === ui.board
    await settle(name)
    const result = await boardAdmin.remove(name)
    addToast({
      title: `„${name}“ gelöscht`,
      description: ['Liegt im Papierkorb (Board-Menü).', result.kept.length
        ? `${result.kept.length} ${result.kept.length === 1 ? 'Bild bleibt' : 'Bilder bleiben'}, weil ${result.kept.length === 1 ? 'es' : 'sie'} anderswo genutzt ${result.kept.length === 1 ? 'wird' : 'werden'}.` : ''].filter(Boolean).join(' '),
      severity: 'info',
      actions: [{ type: 'primary', label: 'Rückgängig', onClick: () => void restore(result, wasOpen) }],
    })
  })

  const purge = (id: string) => act(async () => {
    await boardAdmin.purge(id)
    setPurging(null)
  })

  function submit(name: string) {
    if (!mode) return
    if (mode.kind === 'rename') void rename(mode.name, name)
    if (mode.kind === 'duplicate') void duplicate(mode.name, name)
  }

  return <>
    <div className="slate-menu-title">Boards</div>
    <div className="slate-board-list">
      {rows.map((row) => {
        const current = row.name === ui.board
        const editing = mode?.name === row.name
        return <div key={row.name} className="slate-board-entry" data-open={open === row.name || editing || undefined}>
          <div className="slate-board-row">
            <MenuButton icon="frame" checked={current} disabled={ui.busy || busy} onClick={() => { close(); void ui.selectBoard(row.name) }}>
              <span className="slate-board-name">{row.name}</span>
              {row.updatedAt && <span className="slate-board-meta">{ago(row.updatedAt)}</span>}
            </MenuButton>
            <button type="button" className="slate-icon-button slate-board-more" aria-label={`Aktionen für „${row.name}“`} aria-expanded={open === row.name}
              data-tooltip="Umbenennen, duplizieren, löschen" disabled={busy}
              onClick={() => { setMode(null); setOpen(open === row.name ? null : row.name) }}><Icon name="ellipsis" size={14} /></button>
          </div>
          {open === row.name && !editing && <div className="slate-board-actions">
            {row.updatedAt && <small>{[row.images ? `${row.images} ${row.images === 1 ? 'Bild' : 'Bilder'}` : 'Keine Bilder', size(row.bytes),
              row.sources ? `${row.sources} Pinterest-${row.sources === 1 ? 'Board' : 'Boards'}` : ''].filter(Boolean).join(' · ')}</small>}
            <div>
              <button type="button" disabled={row.protected || !row.updatedAt} onClick={() => setMode({ kind: 'rename', name: row.name })}
                data-tooltip={row.protected ? `„${row.name}“ ist das Standard-Board und behält seinen Namen` : undefined}>Umbenennen</button>
              <button type="button" disabled={!row.updatedAt} onClick={() => setMode({ kind: 'duplicate', name: row.name })}>Duplizieren</button>
              <button type="button" className="slate-board-danger" disabled={row.protected || !row.updatedAt}
                data-tooltip={row.protected ? `„${row.name}“ ist das Standard-Board und lässt sich nicht löschen` : undefined}
                onClick={() => setMode({ kind: 'delete', name: row.name })}>Löschen</button>
            </div>
          </div>}
          {editing && mode.kind !== 'delete' && <NameForm key={mode.kind} busy={busy} onCancel={() => setMode(null)} onSubmit={submit}
            label={mode.kind === 'rename' ? 'Neuer Name' : 'Name der Kopie'}
            initial={mode.kind === 'rename' ? row.name : freeName(row.name, names)} />}
          {editing && mode.kind === 'delete' && <div className="slate-board-confirm" role="alertdialog" aria-label={`„${row.name}“ löschen?`}>
            <p>„{row.name}“ löschen?</p>
            <small>Kommt in den Papierkorb und lässt sich wiederherstellen.{row.sources ? ` ${row.sources} Pinterest-${row.sources === 1 ? 'Board synchronisiert' : 'Boards synchronisieren'} dann nicht mehr.` : ''} Bilder, die ein anderes Board oder das Marken-Kit nutzt, bleiben erhalten.</small>
            <div>
              <button type="button" className="slate-board-danger" disabled={busy} autoFocus onClick={() => void remove(row.name)}>Löschen</button>
              <button type="button" disabled={busy} onClick={() => setMode(null)}>Abbrechen</button>
            </div>
          </div>}
        </div>
      })}
    </div>
    <MenuButton icon="plus" onClick={() => { setMode(null); setOpen(null); ui.setCreating(!ui.creating) }}>Neues Board</MenuButton>
    {ui.creating && <form className="slate-board-form" onSubmit={(event) => {
      void ui.createBoard(event).then(() => { if (!editor.isDisposed) editor.focus() })
    }}>
      <input name="name" aria-label="Board-Name" placeholder="board-name" required maxLength={64}
        pattern={BOARD_NAME_PATTERN} autoFocus disabled={ui.busy} />
      <button type="submit" className="slate-action" disabled={ui.busy}>Erstellen</button>
    </form>}
    {trash.length > 0 && <MenuButton icon="trash" onClick={() => setTrashOpen(!trashOpen)}>
      <span className="slate-board-name">Papierkorb</span><span className="slate-board-meta">{trash.length}</span>
    </MenuButton>}
    {trashOpen && trash.length > 0 && <div className="slate-board-trash">
      {trash.map((entry) => <div key={entry.id} className="slate-board-trash-row">
        <span><b>{entry.name}</b><small>gelöscht {ago(entry.deletedAt)}{entry.images ? ` · ${entry.images} ${entry.images === 1 ? 'Bild' : 'Bilder'}` : ''}</small></span>
        <button type="button" disabled={busy} onClick={() => void restore(entry)}>Wiederherstellen</button>
        <button type="button" className="slate-icon-button slate-board-danger" disabled={busy}
          aria-label={purging === entry.id ? `„${entry.name}“ endgültig löschen – klicken zum Bestätigen` : `„${entry.name}“ endgültig löschen`}
          data-tooltip={purging === entry.id ? 'Nochmal klicken: endgültig löschen' : 'Endgültig löschen'} data-armed={purging === entry.id || undefined}
          onClick={() => purging === entry.id ? void purge(entry.id) : setPurging(entry.id)}><Icon name="trash" size={13} /></button>
      </div>)}
      {trash.length > 1 && <button type="button" className="slate-board-danger slate-board-empty" disabled={busy}
        onClick={() => purging === 'all' ? void purge('all') : setPurging('all')}>
        {purging === 'all' ? 'Wirklich alle endgültig löschen?' : 'Papierkorb leeren'}
      </button>}
    </div>}
    {error && <p className="slate-board-menu-error" role="alert">{error}</p>}
  </>
}
