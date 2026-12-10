import { useEffect, useRef, useState } from 'react'
import { useEditor, useToasts, useValue, type TLShapeId } from 'tldraw'
import { newNotepadHere } from '../notes/actions'
import { isNotesCard } from '../notes/model'
import { Icon } from '../ui/Icon'
import {
  areaAt, areaContentCount, createArea, focusArea, getAreas, isArea, removeArea, renameArea, setArea,
} from './model'
import { tidyArea, tidyBoard, tidySummary } from './tidy'
import '../notes/notes.css'
import './areas.css'

const message = (problem: unknown) => problem instanceof Error ? problem.message : String(problem)

/** „Bereiche“ tab: the board's working areas – jump between them, add, rename, dissolve. */
export function AreasPanel() {
  const editor = useEditor()
  const { addToast } = useToasts()
  const areas = useValue('slate areas', () => getAreas(editor).map((area) => ({
    id: area.id, name: area.name, count: areaContentCount(editor, area.id),
    notes: editor.getSortedChildIdsForParent(area.id).some((child) => isNotesCard(editor.getShape(child))),
  })), [editor])
  const here = useValue('slate area in view', () => areaAt(editor, editor.getViewportPageBounds().center)?.id, [editor])
  const selection = useValue('slate area selection', () => {
    const shapes = editor.getSelectedShapes()
    const only = editor.getOnlySelectedShape()
    return {
      wrap: shapes.length > 0 && !shapes.some(isArea),
      frame: only?.type === 'frame' && only.meta.area !== true && only.parentId === editor.getCurrentPageId() ? only.id : undefined,
    }
  }, [editor])
  const [renaming, setRenaming] = useState<TLShapeId | null>(null)
  const [armed, setArmed] = useState<TLShapeId | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!armed) return
    const timeout = setTimeout(() => setArmed(null), 3000)
    return () => clearTimeout(timeout)
  }, [armed])

  function act(task: () => unknown) {
    setError('')
    try {
      task()
    } catch (problem) {
      setError(message(problem))
    }
  }

  function add(fromSelection: boolean) {
    act(() => {
      editor.markHistoryStoppingPoint('Bereich anlegen')
      const id = createArea(editor, { ids: fromSelection ? editor.getSelectedShapeIds() : [] })
      editor.select(id)
      focusArea(editor, id)
      setRenaming(id)
    })
  }

  return <div className="slate-areas">
    <div className="slate-notes-bar slate-areas-bar">
      <button type="button" data-tooltip="Einen leeren Bereich rechts neben den anderen anlegen" onClick={() => add(false)}>
        <Icon name="plus" size={14} />Neuer Bereich
      </button>
      {selection.frame
        ? <button type="button" data-tooltip="Den ausgewählten Rahmen zum Bereich machen"
          onClick={() => act(() => {
            editor.markHistoryStoppingPoint('Rahmen als Bereich')
            setArea(editor, selection.frame!, true)
          })}>
          <Icon name="areas" size={14} />Als Bereich
        </button>
        : <button type="button" disabled={!selection.wrap} data-tooltip={selection.wrap ? 'Die Auswahl in einen neuen Bereich legen' : 'Erst Ebenen auf dem Canvas auswählen'}
          onClick={() => add(true)}>
          <Icon name="frame" size={14} />Aus Auswahl
        </button>}
      <span className="slate-areas-bar-icons">
        <button type="button" className="slate-icon-button" disabled={!areas.length} aria-label="Alles einpassen"
          data-tooltip="Das ganze Board zeigen"
          onClick={() => editor.zoomToFit({ animation: { duration: 320 } })}>
          <Icon name="expand" size={14} />
        </button>
        <button type="button" className="slate-icon-button" aria-label="Board aufräumen"
          data-tooltip="Gesamtes Board aufräumen – Bereiche und freie Ebenen ordnen"
          onClick={() => act(() => {
            const result = tidyBoard(editor)
            editor.zoomToFit({ animation: { duration: 320 } })
            addToast({ ...tidySummary(result), severity: 'success' })
          })}>
          <Icon name="brush" size={14} />
        </button>
      </span>
    </div>
    {error && <p className="slate-notes-error" role="alert">{error}</p>}
    <ul className="slate-areas-list" aria-label="Bereiche">
      {areas.map((area) => <li key={area.id} className="slate-area-row" data-here={area.id === here || undefined}>
        {renaming === area.id
          ? <RenameField name={area.name} onDone={(value) => {
            setRenaming(null)
            if (value.trim() && value.trim() !== area.name) act(() => {
              editor.markHistoryStoppingPoint('Bereich umbenennen')
              renameArea(editor, area.id, value)
            })
          }} />
          : <button type="button" className="slate-area-open" data-tooltip="Zum Bereich – Doppelklick zum Umbenennen"
            onClick={() => focusArea(editor, area.id)} onDoubleClick={() => setRenaming(area.id)}>
            <Icon name="areas" size={14} />
            <span className="slate-area-name">{area.name}</span>
            <span className="slate-area-count">{area.count === 1 ? '1 Ebene' : `${area.count} Ebenen`}</span>
          </button>}
        <span className="slate-area-actions">
          <button type="button" className="slate-icon-button" disabled={!area.count} aria-label={`${area.name} aufräumen`}
            data-tooltip={area.count ? `Bereich „${area.name}“ aufräumen` : 'Bereich ist noch leer'}
            onClick={() => act(() => {
              const result = tidyArea(editor, area.id)
              focusArea(editor, area.id)
              addToast({ ...tidySummary(result), severity: 'success' })
            })}>
            <Icon name="brush" size={14} />
          </button>
          <button type="button" className="slate-icon-button" aria-label={`Notizblock für ${area.name}`}
            data-tooltip={area.notes ? 'Notizblock des Bereichs zeigen' : 'Notizblock für diesen Bereich anlegen'}
            onClick={() => act(() => {
              focusArea(editor, area.id, { animate: false })
              newNotepadHere(editor)
            })}>
            <Icon name="notepad" size={14} />
          </button>
          <button type="button" className="slate-icon-button" aria-label={`${area.name} umbenennen`} data-tooltip="Umbenennen"
            onClick={() => setRenaming(area.id)}>
            <Icon name="type" size={14} />
          </button>
          <button type="button" className="slate-icon-button" data-armed={armed === area.id || undefined} aria-label={`${area.name} auflösen`}
            data-tooltip={armed === area.id ? 'Nochmal klicken: Bereich auflösen (Inhalt bleibt)' : 'Bereich auflösen – der Inhalt bleibt auf dem Board'}
            onClick={() => {
              if (armed !== area.id) return setArmed(area.id)
              setArmed(null)
              act(() => {
                editor.markHistoryStoppingPoint('Bereich auflösen')
                removeArea(editor, area.id)
              })
            }}>
            <Icon name="trash" size={14} />
          </button>
        </span>
      </li>)}
    </ul>
    {!areas.length && <p className="slate-notes-hint slate-areas-hint">
      Bereiche gliedern ein Board in Arbeitsfelder – etwa „Name“, „Logo“, „Website“. Jeder Bereich ist ein großer Rahmen:
      Was du darin anlegst, gehört zu ihm und zieht mit, und jeder Bereich kann seinen eigenen Notizblock haben.
    </p>}
    {here && <p className="slate-areas-foot">Du bist im Bereich „{areas.find((area) => area.id === here)?.name}“.
      Neue Karten und Notizblöcke landen hier.</p>}
  </div>
}

function RenameField({ name, onDone }: { name: string; onDone: (value: string) => void }) {
  const field = useRef<HTMLInputElement>(null)
  const done = useRef(false)
  useEffect(() => field.current?.select(), [])
  const finish = (value: string) => {
    if (done.current) return
    done.current = true
    onDone(value)
  }
  return <input ref={field} className="slate-notes-pad-name" defaultValue={name} maxLength={60} aria-label="Name des Bereichs"
    onBlur={(event) => finish(event.currentTarget.value)}
    onKeyDown={(event) => {
      if (event.key === 'Enter') finish(event.currentTarget.value)
      if (event.key === 'Escape') finish(name)
    }} />
}

