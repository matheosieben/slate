import { createContext, useContext, type SubmitEvent } from 'react'

type BoardUi = {
  board: string
  boards: string[]
  busy: boolean
  error: string | null
  inspectOpen: boolean
  setInspectOpen: (value: boolean) => void
  creating: boolean
  setCreating: (value: boolean) => void
  selectBoard: (name: string) => Promise<void>
  createBoard: (event: SubmitEvent<HTMLFormElement>) => Promise<void>
  /** Saves pending edits of the open board; false when that failed. */
  flush: () => Promise<boolean>
}

export const BoardUiContext = createContext<BoardUi | null>(null)

export function useBoardUi() {
  const context = useContext(BoardUiContext)
  if (!context) throw new Error('Missing Slate board controls')
  return context
}
