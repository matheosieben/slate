import type { Editor } from 'tldraw'
import { runCommand } from './commands'

/**
 * Connects the open tab to the agent bridge over Vite's websocket.
 * The server routes each command to the most recently active user tab showing that board (an
 * agent tab only when no user tab is open), so a command runs exactly once even with several
 * tabs open. `tab` identifies this page load, so an agent can follow a run in the tab that
 * started it.
 */
export function installBridge(
  editor: Editor,
  board: string,
  flush: () => Promise<boolean>,
  { tab, agent = false }: { tab: string; agent?: boolean },
): () => void {
  const hot = import.meta.hot
  if (!hot) return () => {}

  const hello = () => {
    // A headless agent tab is never "visible" to a person, but must stay reachable.
    if (agent || document.visibilityState === 'visible') hot.send('slate:hello', { board, tab, agent })
  }

  const onCmd = async (msg: { id: string; board: string; cmd: string; args: Record<string, unknown> }) => {
    if (msg.board !== board) return
    try {
      const result = await runCommand(editor, board, msg.cmd, msg.args ?? {})
      if (msg.cmd === 'run-status' && (result as { status?: string }).status === 'done' && !(await flush())) {
        throw new Error('Das Pipeline-Ergebnis konnte nicht gespeichert werden.')
      }
      // The server marks imported pins as placed only once the board is on disk. An agent tab may
      // be closed right after a command, so it saves every change at once.
      if ((msg.cmd === 'place-inspiration' || agent) && !(await flush())) throw new Error('Das Board konnte nicht gespeichert werden.')
      hot.send('slate:result', { id: msg.id, ok: true, result })
    } catch (err) {
      hot.send('slate:result', { id: msg.id, ok: false, error: err instanceof Error ? err.message : String(err) })
    }
  }

  hot.on('slate:cmd', onCmd)
  hot.on('vite:ws:connect', hello)
  window.addEventListener('focus', hello)
  document.addEventListener('visibilitychange', hello)
  window.addEventListener('pointerdown', hello, { capture: true })
  hello()

  return () => {
    hot.off('slate:cmd', onCmd)
    hot.off('vite:ws:connect', hello)
    window.removeEventListener('focus', hello)
    document.removeEventListener('visibilitychange', hello)
    window.removeEventListener('pointerdown', hello, { capture: true })
  }
}
