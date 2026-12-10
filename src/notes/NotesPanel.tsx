import { useEffect, useRef, useState } from 'react'
import { useEditor, useValue } from 'tldraw'
import { areaAt, areaOf } from '../areas/model'
import { useBoardUi } from '../ui/boardContext'
import { Icon } from '../ui/Icon'
import { attachSelection, discussNotes, showNotesCard } from './actions'
import { activePad, createPad, getNotes, getPads, isNotesCard, MAIN_PAD, notesCards, padOfCard, removePad, renamePad } from './model'
import { NoteList, useAttachableSelection } from './NoteList'

/** „Notizen“ tab of the left panel: the board's notepads, one at a time. */
export function NotesPanel() {
  const editor = useEditor()
  const { board } = useBoardUi()
  const canAttach = useAttachableSelection(editor)
  const pads = useValue('slate notepads', () => getPads(editor), [editor])
  const chosen = useValue('slate active notepad', () => activePad(editor).get(), [editor])
  const pad = pads.some((entry) => entry.id === chosen) ? chosen : MAIN_PAD
  const current = pads.find((entry) => entry.id === pad) ?? pads[0]
  const hasCard = useValue('slate notes card', () => notesCards(editor, pad).length > 0, [editor, pad])
  const count = useValue('slate notes count', () => getNotes(editor, pad).length, [editor, pad])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const [armed, setArmed] = useState(false)
  const nameField = useRef<HTMLInputElement>(null)

  // Selecting a Notizblock card shows its notepad here.
  useEffect(() => editor.store.listen(() => {
    const selected = editor.getOnlySelectedShape() ?? undefined
    if (isNotesCard(selected)) {
      const next = padOfCard(editor, selected)
      if (activePad(editor).get() !== next) activePad(editor).set(next)
    }
  }, { scope: 'session', source: 'all' }), [editor])

  // Moving into a Bereich with a notepad card shows that notepad (a manual choice holds until the next move).
  const areaPad = useValue('slate notes area pad', () => {
    const area = areaAt(editor, editor.getViewportPageBounds().center)
    const card = area && notesCards(editor).find((id) => areaOf(editor, id) === area.id)
    return card ? padOfCard(editor, editor.getShape(card)) : undefined
  }, [editor])
  useEffect(() => { if (areaPad) activePad(editor).set(areaPad) }, [editor, areaPad])

  useEffect(() => { if (renaming) nameField.current?.select() }, [renaming])
  useEffect(() => {
    setArmed(false)
    setRenaming(false)
  }, [pad])
  useEffect(() => {
    if (!armed) return
    const timeout = setTimeout(() => setArmed(false), 3000)
    return () => clearTimeout(timeout)
  }, [armed])

  function act(task: () => unknown) {
    setError('')
    try {
      task()
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem))
    }
  }

  function rename(value: string) {
    setRenaming(false)
    if (value.trim() && value.trim() !== current.name) act(() => renamePad(editor, pad, value))
  }

  return <div className="slate-notes">
    <div className="slate-notes-pads">
      {renaming
        ? <input ref={nameField} className="slate-notes-pad-name" defaultValue={current.name} aria-label="Name des Notizblocks" maxLength={60}
          onBlur={(event) => rename(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') rename(event.currentTarget.value)
            if (event.key === 'Escape') setRenaming(false)
          }} />
        : <label className="slate-notes-pad-select" data-tooltip="Notizblock wählen">
          <Icon name="notepad" size={14} />
          <select value={pad} aria-label="Notizblock" onChange={(event) => activePad(editor).set(event.currentTarget.value)}>
            {pads.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
          </select>
          <Icon name="chevron" size={12} />
        </label>}
      <button type="button" className="slate-icon-button" data-tooltip="Umbenennen" aria-label="Notizblock umbenennen" onClick={() => setRenaming(true)}>
        <Icon name="type" size={14} />
      </button>
      <button type="button" className="slate-icon-button" data-tooltip="Neuer Notizblock" aria-label="Neuer Notizblock"
        onClick={() => act(() => {
          const created = createPad(editor, 'Notizblock')
          activePad(editor).set(created.id)
          setRenaming(true)
        })}>
        <Icon name="plus" size={14} />
      </button>
      <button type="button" className="slate-icon-button" data-armed={armed || undefined}
        disabled={pad === MAIN_PAD && !count}
        data-tooltip={armed ? 'Nochmal klicken zum Löschen' : pad === MAIN_PAD ? 'Alle Notizen dieses Notizblocks löschen' : 'Notizblock samt Notizen und Karte löschen'}
        aria-label="Notizblock löschen"
        onClick={() => {
          if (!armed) return setArmed(true)
          setArmed(false)
          act(() => {
            removePad(editor, pad)
            activePad(editor).set(MAIN_PAD)
          })
        }}>
        <Icon name="trash" size={14} />
      </button>
    </div>
    <div className="slate-notes-bar">
      <button type="button" disabled={!canAttach || busy} data-tooltip="Die Auswahl vom Canvas als neue Notiz anhängen – oder sie hierher ziehen"
        onClick={() => {
          setBusy(true)
          setError('')
          attachSelection(editor, board, null, editor.getSelectedShapeIds(), pad)
            .catch((problem: unknown) => setError(problem instanceof Error ? problem.message : String(problem)))
            .finally(() => setBusy(false))
        }}>
        <Icon name={busy ? 'loader' : 'paperclip'} size={14} className={busy ? 'pipeline-spin' : undefined} />Auswahl anhängen
      </button>
      <button type="button" data-tooltip={hasCard ? 'Den Notizblock auf dem Canvas zeigen' : 'Den Notizblock als Karte auf den Canvas legen – zum Verbinden mit Generator- und Agent-Karten'}
        onClick={() => act(() => showNotesCard(editor, { pad }))}>
        <Icon name="notepad" size={14} />{hasCard ? 'Karte zeigen' : 'Auf den Canvas'}
      </button>
      <button type="button" data-tooltip="Eine Agent-Karte mit dem Notizblock verbinden und das Brainstorming weiterführen"
        onClick={() => act(() => discussNotes(editor, undefined, pad))}>
        <Icon name="chat" size={14} />Besprechen
      </button>
    </div>
    {error && <p className="slate-notes-error" role="alert">{error}</p>}
    <NoteList key={pad} editor={editor} board={board} zone="panel" pad={pad} />
  </div>
}
