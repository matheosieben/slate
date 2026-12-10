import { useCallback, useEffect, useRef, useState } from 'react'
import type { SubmitEvent } from 'react'
import { createTLSchema, DocumentRecordType, getIndexAbove, PageRecordType, TLDOCUMENT_ID } from 'tldraw'
import { BOARD_REMOVED } from '../shared/boards'
import { BOARD_CHANGED, DEFAULT_BOARD, isBoardName } from '../shared/slate'
import { BoardCanvas } from './BoardCanvas'
import { listBoards, putBoard } from './boardApi'
import type { BoardConnection } from './sync'
import { BoardUiContext } from './ui/boardContext'

function boardFromUrl() {
  const board = new URLSearchParams(location.search).get('board')
  return board && isBoardName(board) ? board : DEFAULT_BOARD
}

function boardUrl(board: string) {
  const url = new URL(location.href)
  url.searchParams.set('board', board)
  return url
}

export function App() {
  const [board, setBoard] = useState(boardFromUrl)
  const [boards, setBoards] = useState<string[]>([])
  const [isCreating, setCreating] = useState(false)
  const [inspectOpen, setInspectOpen] = useState(false)
  const [isBusy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const connection = useRef<BoardConnection | null>(null)

  const onConnect = useCallback((current: BoardConnection | null) => {
    connection.current = current
  }, [])

  useEffect(() => {
    let request: AbortController | undefined
    function refresh() {
      request?.abort()
      const controller = new AbortController()
      request = controller
      void listBoards(controller.signal).then((names) => {
        if (!controller.signal.aborted) setBoards(names)
      }).catch(() => {
        if (!controller.signal.aborted) setError('Die Board-Liste konnte nicht geladen werden.')
      })
    }

    refresh()
    import.meta.hot?.on(BOARD_CHANGED, refresh)
    window.addEventListener('focus', refresh)
    return () => {
      request?.abort()
      import.meta.hot?.off(BOARD_CHANGED, refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [])

  const switchBoard = useCallback(async (next: string, push: boolean) => {
    if (next === board) return true
    if (connection.current && !(await connection.current.flush())) return false
    if (push) history.pushState(null, '', boardUrl(next))
    setBoard(next)
    return true
  }, [board])

  useEffect(() => {
    function onPopState() {
      void switchBoard(boardFromUrl(), false).then((changed) => {
        if (!changed) history.replaceState(null, '', boardUrl(board))
      })
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [board, switchBoard])

  // A board was renamed or deleted (here or in another tab, or by an agent): leave it without
  // saving – its file is gone or moved, a save would only meet a conflict.
  useEffect(() => {
    function onRemoved({ name, to }: { name: string; to?: string }) {
      setBoards((previous) => [...new Set(previous.filter((entry) => entry !== name).concat(to ? [to] : []))].sort())
      if (name !== board) return
      const next = to && isBoardName(to) ? to : DEFAULT_BOARD
      history.replaceState(null, '', boardUrl(next))
      setBoard(next)
    }
    import.meta.hot?.on(BOARD_REMOVED, onRemoved)
    return () => import.meta.hot?.off(BOARD_REMOVED, onRemoved)
  }, [board])

  const flush = useCallback(async () => !connection.current || connection.current.flush(), [])

  async function selectBoard(next: string) {
    setBusy(true)
    try {
      await switchBoard(next, true)
    } finally {
      setBusy(false)
    }
  }

  async function createBoard(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    const name = new FormData(event.currentTarget).get('name')
    if (typeof name !== 'string' || !isBoardName(name)) return
    setBusy(true)
    setError(null)
    try {
      if (connection.current && !(await connection.current.flush())) return
      const document = DocumentRecordType.create({ id: TLDOCUMENT_ID, name })
      const page = PageRecordType.create({ id: PageRecordType.createId('page'), name: 'Seite 1', index: getIndexAbove() })
      const response = await putBoard(name, {
        schema: createTLSchema().serialize(),
        store: { [document.id]: document, [page.id]: page },
      }, null)
      if (!response.ok && response.status !== 412) {
        throw new Error(`Board konnte nicht erstellt werden (${response.status}).`)
      }
      setBoards((previous) => [...new Set([...previous, name])].sort())
      if (name === board && response.ok) await connection.current?.reload()
      if (await switchBoard(name, true)) setCreating(false)
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Board konnte nicht erstellt werden.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main>
      <BoardUiContext.Provider value={{
        board, boards, busy: isBusy, error, creating: isCreating, setCreating,
        inspectOpen, setInspectOpen, selectBoard, createBoard, flush,
      }}>
        <BoardCanvas key={board} board={board} onConnect={onConnect} />
      </BoardUiContext.Provider>
    </main>
  )
}
