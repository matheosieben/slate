import { atom, type Atom, type Editor, type TLShapeId } from 'tldraw'

type LightboxState = { nodeId: TLShapeId; index: number } | null

const states = new WeakMap<Editor, Atom<LightboxState>>()

/** Which result of which card the lightbox shows (null = closed). */
export function lightbox(editor: Editor) {
  let state = states.get(editor)
  if (!state) {
    state = atom<LightboxState>('slate pipeline lightbox', null)
    states.set(editor, state)
  }
  return state
}

