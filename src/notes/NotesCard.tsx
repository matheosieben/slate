import { useState } from 'react'
import { useValue, type Editor } from 'tldraw'
import { agentOf } from '../agent/open'
import { usePipelineBoard } from '../pipeline/boardContext'
import type { PipelineNode } from '../pipeline/model'
import { useStop } from '../pipeline/stop'
import { Icon } from '../ui/Icon'
import { attachSelection, discussNotes } from './actions'
import { getNotes, getPads, padOfCard, setCardPad } from './model'
import { NoteList, useAttachableSelection } from './NoteList'

/** Body of the Notizblock card: the board's notepad on the canvas, with outputs for its texts and images. */
export function NotesBody({ editor, node, readOnly }: { editor: Editor; node: PipelineNode; readOnly: boolean }) {
  const board = usePipelineBoard()
  const stop = useStop(editor)
  const pad = useValue('slate notes card pad', () => padOfCard(editor, editor.getShape(node.id)), [editor, node.id])
  const count = useValue('slate notes count', () => getNotes(editor, pad).length, [editor, pad])
  const canAttach = useAttachableSelection(editor)
  const hasAgent = useValue('slate notes agent', () => !!agentOf(editor, node.id), [editor, node.id])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  return <>
    <span className="notes-count">{count === 1 ? '1 Notiz' : `${count} Notizen`}</span>
    <div className="notes-body">
      <NoteList editor={editor} board={board} zone={node.id} pad={pad} readOnly={readOnly} compact />
      {error && <p className="slate-notes-error" role="alert">{error}</p>}
      {!readOnly && <div className="notes-actions">
        <button {...stop} type="button" disabled={!canAttach || busy}
          data-tooltip={canAttach ? 'Die Auswahl als neue Notiz anhängen – oder sie auf den Notizblock ziehen' : 'Erst etwas auf dem Canvas auswählen'}
          onClick={() => {
            setBusy(true)
            setError('')
            attachSelection(editor, board, null, editor.getSelectedShapeIds(), pad)
              .catch((problem: unknown) => setError(problem instanceof Error ? problem.message : String(problem)))
              .finally(() => setBusy(false))
          }}>
          <Icon name={busy ? 'loader' : 'paperclip'} size={13} className={busy ? 'pipeline-spin' : undefined} />Auswahl anhängen
        </button>
        <button {...stop} type="button" data-tooltip="Agent-Karte mit dem Notizblock verbinden und weiter brainstormen"
          onClick={() => {
            setError('')
            try {
              discussNotes(editor, node.id)
            } catch (problem) {
              setError(problem instanceof Error ? problem.message : String(problem))
            }
          }}>
          <Icon name="chat" size={13} />{hasAgent ? 'Agent-Karte zeigen' : 'Besprechen'}
        </button>
      </div>}
    </div>
  </>
}

/** Title of a Notizblock card: the notepad it shows, switchable when the board has several. */
export function NotesPadPicker({ editor, node, readOnly }: { editor: Editor; node: PipelineNode; readOnly: boolean }) {
  const stop = useStop(editor)
  const pads = useValue('slate notepads', () => getPads(editor), [editor])
  const pad = useValue('slate notes card pad', () => padOfCard(editor, editor.getShape(node.id)), [editor, node.id])
  const name = pads.find((entry) => entry.id === pad)?.name ?? pads[0].name
  if (pads.length < 2 || readOnly) return <span className="pipeline-card-title">{name}</span>
  return <span className="pipeline-card-title notes-pad-picker" data-tooltip="Notizblock wechseln">
    <select {...stop} value={pad} aria-label="Notizblock dieser Karte" onChange={(event) => {
      editor.markHistoryStoppingPoint('Notizblock wechseln')
      setCardPad(editor, node.id, event.currentTarget.value)
    }}>
      {pads.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
    </select>
    <Icon name="chevron" size={12} />
  </span>
}
