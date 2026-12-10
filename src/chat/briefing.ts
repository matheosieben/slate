import { atom, type Atom, type Editor, type TLShapeId } from 'tldraw'
import { agentWithThread, BRIEFING_DRAFT, focusAgent, openAgent } from '../agent/open'

/**
 * „Erst besprechen“ on a generate card opens its Claude card on the canvas. Briefings of older
 * boards ran in the chat panel: „Briefing läuft“ opens that thread there (the panel consumes the
 * request).
 */
export type ChatRequest = { kind: 'thread'; thread: string; at: number }

const requests = new WeakMap<Editor, Atom<ChatRequest | null>>()

export function chatRequest(editor: Editor) {
  let state = requests.get(editor)
  if (!state) {
    state = atom<ChatRequest | null>('slate chat request', null)
    requests.set(editor, state)
  }
  return state
}

/** Opens (or creates) the Claude card next to a generate card, with the briefing draft. */
export function requestBriefing(editor: Editor, card: TLShapeId) {
  openAgent(editor, card, { draft: BRIEFING_DRAFT })
}

/** Shows the conversation a briefing runs in: its Claude card, else the thread in the chat panel. */
export function openBriefingThread(editor: Editor, thread: string) {
  const agent = agentWithThread(editor, thread)
  if (agent) return focusAgent(editor, agent)
  chatRequest(editor).set({ kind: 'thread', thread, at: Date.now() })
}
