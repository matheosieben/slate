import type { AgentChoice } from '../../shared/agents'
import { atom, type Atom, type Editor, type TLShapeId } from 'tldraw'
import { connectNodes, getEdges } from '../pipeline/connections'
import { createNode, isAgent, isNode, NODE_DEFS } from '../pipeline/model'
import { freeSlot, reveal } from '../pipeline/results'

/**
 * Opening an agent card: „Erst besprechen“ on a generate card (and „Besprechen“ in the images panel)
 * puts an agent card right of the card – or reuses the one already wired to it – and fills in a
 * draft. The card's composer consumes the draft.
 */

export const BRIEFING_DRAFT = 'Lass uns das erst besprechen, bevor wir generieren: Sieh dir die Referenzen an, stell mir Rückfragen und schlag einen Prompt vor.'

const drafts = new WeakMap<Editor, Atom<Record<string, { text: string; at: number }>>>()

/** Drafts waiting for an agent card's composer (card id → text). */
export function agentDrafts(editor: Editor) {
  let state = drafts.get(editor)
  if (!state) {
    state = atom('slate agent drafts', {})
    drafts.set(editor, state)
  }
  return state
}

/** The agent card wired to a card, if any. */
export function agentOf(editor: Editor, card: TLShapeId) {
  const edge = getEdges(editor).find((entry) => entry.from.nodeId === card && isAgent(editor.getShape(entry.to.nodeId)))
  return edge?.to.nodeId
}

/** The agent card showing a thread, if any is on the current page. */
export function agentWithThread(editor: Editor, thread: string) {
  return editor.getCurrentPageShapes().find((shape) => isAgent(shape) && shape.props.briefing?.thread === thread)?.id
}

/** Selects an agent card, scrolls it into view and focuses its composer (with an optional draft). */
export function focusAgent(editor: Editor, id: TLShapeId, draft?: string) {
  editor.select(id)
  reveal(editor, [id])
  agentDrafts(editor).update((value) => ({ ...value, [id]: { text: draft ?? '', at: Date.now() } }))
}

/** Opens the agent card of a generate card – creating and wiring one if there is none yet. */
export function openAgent(editor: Editor, card: TLShapeId, { draft, agent }: { draft?: string; agent?: AgentChoice } = {}) {
  const source = editor.getShape(card)
  if (!isNode(source)) throw new Error('Karte nicht gefunden.')
  let id = agentOf(editor, card)
  if (!id) {
    const bounds = editor.getShapePageBounds(source)
    const { w, h } = NODE_DEFS.agent
    const slot = freeSlot(editor, Math.round((bounds?.maxX ?? source.x) + 96), Math.round(bounds?.minY ?? source.y), w, h, [card])
    editor.markHistoryStoppingPoint('Agent-Karte')
    editor.run(() => {
      id = createNode(editor, 'agent', slot, { agent })
      const target = editor.getShape(id)
      if (isNode(target)) connectNodes(editor, source, target)
    })
    if (!id) throw new Error('Die Agent-Karte konnte nicht angelegt werden.')
    reveal(editor, [card, id])
  }
  const target = editor.getShape(id)
  // A card that already talks keeps its conversation; the draft only starts a new one.
  if (agent && isNode(target) && !target.props.briefing && JSON.stringify(target.meta.agent) !== JSON.stringify(agent)) {
    editor.updateShape({ id, type: 'pipeline-node', meta: { agent } })
  }
  focusAgent(editor, id, isNode(target) && target.props.briefing ? undefined : draft)
  return id
}
