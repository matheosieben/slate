import { createSessionStateSnapshotSignal, getSnapshot, isEqual, loadSnapshot, react } from 'tldraw'
import type { Editor, TLRecord, TLSessionStateSnapshot, TLStoreSnapshot } from 'tldraw'
import { BOARD_CHANGED } from '../shared/slate'
import { putBoard, readBoard } from './boardApi'
import { colorNamesIn, ensureHexColors } from './colors'

/**
 * `user`: saves edits and remembers the camera per board; `agent` (headless MCP tab): saves edits
 * only; `capture` (screenshots): read-only.
 */
export type BoardMode = 'user' | 'agent' | 'capture'

/**
 * Brings the store to `document` by changing only what differs. `loadSnapshot` clears and
 * re-adds every record, so each save of an agent (or another tab) re-rendered every shape and
 * dropped every cached geometry; a diff touches just the records that actually changed.
 * Returns false when the snapshot can't be migrated (the caller falls back to `loadSnapshot`).
 */
function applyDocument(editor: Editor, document: TLStoreSnapshot) {
  const { store } = editor
  const migrated = store.schema.migrateStoreSnapshot(document)
  if (migrated.type !== 'success') return false
  const scope = store.scopedTypes.document
  const next = new Map<string, TLRecord>()
  for (const record of Object.values(migrated.value) as TLRecord[]) {
    if (scope.has(record.typeName)) next.set(record.id, record)
  }
  const removed = store.allRecords().filter((record) => scope.has(record.typeName) && !next.has(record.id)).map((record) => record.id)
  const changed = [...next.values()].filter((record) => {
    const current = store.get(record.id)
    return !current || !isEqual(current, record)
  })
  if (!removed.length && !changed.length) return true
  // Like loadStoreSnapshot: incoming records are a finished state, not edits to react to. The
  // switch is internal in tldraw's types but public at runtime (pinned tldraw 5.7).
  const effects = store.sideEffects as unknown as { isEnabled(): boolean; setIsEnabled(enabled: boolean): void }
  const enabled = effects.isEnabled()
  try {
    effects.setIsEnabled(false)
    // Runs inside mergeRemoteChanges, so this is one atomic remote change.
    if (removed.length) store.remove(removed)
    if (changed.length) store.put(changed)
  } finally {
    effects.setIsEnabled(enabled)
  }
  // A removed current page is repaired by mergeRemoteChanges (ensureStoreIsUsable).
  return true
}

export function connectBoard(
  editor: Editor,
  board: string,
  onReady: () => void,
  onError: (message: string | null) => void,
  mode: BoardMode = 'user',
) {
  const interactive = mode === 'user'
  const saves = mode !== 'capture'
  const viewKey = `slate:view:${board}`
  const emptyDocument = getSnapshot(editor.store).document
  const defaultPage = editor.getCurrentPage()
  emptyDocument.store[defaultPage.id] = { ...defaultPage, name: 'Seite 1' }
  const view = createSessionStateSnapshotSignal(editor.store)
  let stopView: (() => void) | undefined
  let revision: string | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let request: AbortController | undefined
  let reloading: Promise<boolean> | undefined
  let saving: Promise<boolean> | undefined
  let dirty = false
  let ready = false
  let disposed = false

  function reload() {
    clearTimeout(timer)
    request?.abort()
    const controller = new AbortController()
    request = controller
    const operation = readBoard(board, controller.signal).then((result) => {
      if (controller.signal.aborted) return false
      // Hex colours must be registered before shapes that use them pass validation.
      ensureHexColors(editor, colorNamesIn(result?.document))
      editor.store.mergeRemoteChanges(() => {
        const document = result?.document ?? emptyDocument
        if (!ready || !applyDocument(editor, document)) loadSnapshot(editor.store, { document })
        if (!ready && interactive) {
          try {
            const saved = localStorage.getItem(viewKey)
            if (saved) {
              const session: TLSessionStateSnapshot = JSON.parse(saved)
              loadSnapshot(editor.store, { session })
            }
          } catch {
            // The browser may block storage or hold an older view snapshot.
          }
        }
        editor.setSelectedShapes(editor.getSelectedShapeIds().filter((id) => editor.getShape(id)))
      })

      revision = result?.revision ?? null
      dirty = false
      editor.clearHistory()
      if (!ready) {
        ready = true
        if (interactive) {
          // The session snapshot changes on every camera frame; serialising it into localStorage
          // (synchronous) each time made panning and zooming stutter. Store it once things settle.
          let viewTimer: ReturnType<typeof setTimeout> | undefined
          const storeView = () => {
            viewTimer = undefined
            const session = view.get()
            if (!session) return
            try {
              localStorage.setItem(viewKey, JSON.stringify(session))
            } catch {
              // The canvas can still run when browser storage is unavailable.
            }
          }
          const stopReact = react('slate viewer state', () => {
            view.get()
            clearTimeout(viewTimer)
            viewTimer = setTimeout(storeView, 300)
          })
          const flushView = () => { if (viewTimer) { clearTimeout(viewTimer); storeView() } }
          window.addEventListener('pagehide', flushView)
          stopView = () => {
            stopReact()
            flushView()
            window.removeEventListener('pagehide', flushView)
          }
        }
        onReady()
      }
      onError(null)
      return true
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) {
        onError(error instanceof Error ? error.message : 'Board konnte nicht geladen werden.')
      }
      return false
    }).finally(() => {
      if (request === controller) reloading = undefined
    })
    reloading = operation
    return operation
  }

  async function flush(keepalive = false): Promise<boolean> {
    // tldraw hands changes to store listeners on the next frame; deliver them now, so a save right
    // after an edit (agent commands, finished generations) includes it.
    if (saves && !disposed) editor.store._flushHistory()
    clearTimeout(timer)
    while (reloading) await reloading
    if (saving && !(await saving)) return false
    if (!dirty) return true
    if (disposed) return false

    const document = getSnapshot(editor.store).document
    const currentRequest = request
    dirty = false
    const operation = putBoard(board, document, revision, keepalive).then(async (response) => {
      if (disposed) return response.ok
      if (response.status === 412) {
        if (request === currentRequest) return reload()
        return true
      }
      if (!response.ok) throw new Error(`Speichern fehlgeschlagen (${response.status}).`)
      if (request === currentRequest) {
        revision = response.headers.get('ETag')
        onError(null)
      }
      return true
    }).catch((error: unknown) => {
      if (!disposed && request === currentRequest) {
        dirty = true
        onError(error instanceof Error ? error.message : 'Board konnte nicht gespeichert werden.')
      }
      return false
    }).finally(() => {
      if (saving === operation) saving = undefined
    })
    saving = operation
    return operation
  }

  const stopSaving = saves ? editor.store.listen(() => {
    if (!ready || disposed) return
    dirty = true
    clearTimeout(timer)
    timer = setTimeout(() => void flush(), 400)
  }, { source: 'user', scope: 'document' }) : undefined

  function onBoardChanged({ name }: { name: string }) {
    if (name === board) void reload()
  }

  function onPageHide() {
    void flush(true)
  }

  function onVisibilityChange() {
    if (document.visibilityState === 'hidden') onPageHide()
  }

  import.meta.hot?.on(BOARD_CHANGED, onBoardChanged)
  if (saves) {
    window.addEventListener('pagehide', onPageHide)
    document.addEventListener('visibilitychange', onVisibilityChange)
  }
  void reload()

  return {
    flush,
    reload,
    dispose() {
      disposed = true
      clearTimeout(timer)
      request?.abort()
      stopSaving?.()
      stopView?.()
      import.meta.hot?.off(BOARD_CHANGED, onBoardChanged)
      window.removeEventListener('pagehide', onPageHide)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    },
  }
}

export type BoardConnection = ReturnType<typeof connectBoard>
