import { randomUUID } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { ViteDevServer, WebSocketClient } from 'vite'

/**
 * Agent bridge: POST /api/bridge/:board  { cmd, args, tab? }  →  runs the command in an open
 * browser tab for that board and responds with its result and the tab id that ran it.
 * Without `tab`, the newest user tab wins; headless agent tabs (`?agent=1`, opened by the MCP
 * server) are only used when no user tab is open. With `tab`, exactly that tab runs it (410 when
 * it is gone) – used to follow a generation in the tab that started it.
 *
 * GET /api/bridge/:board/status → { connected, tabs: [{ tab, agent, at }] }
 */

type Pending = { resolve: (v: unknown) => void; timer: NodeJS.Timeout }
type TabInfo = { board: string; at: number; tab: string; agent: boolean }

const TIMEOUT_MS = 30_000

function readJson(req: IncomingMessage): Promise<any> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {})
      } catch (e) {
        reject(e)
      }
    })
    req.on('error', reject)
  })
}

function send(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status
  res.setHeader('content-type', 'application/json')
  res.end(JSON.stringify(body))
}

export type BridgeResult = { ok: boolean; result?: unknown; error?: string; tab?: string }

export type Bridge = {
  /** Is a tab for the board open? */
  connected(board: string): boolean
  /** Runs a command in the board's newest tab (same as POST /api/bridge/:board). */
  run(board: string, cmd: string, args?: Record<string, unknown>, tab?: string): Promise<BridgeResult>
  /** Called whenever a tab announces itself for a board (open, focus, reconnect). */
  onHello(listener: (board: string) => void): () => void
}

/** Called after an agent's (CLI/MCP) command succeeded – feeds the board history. */
export type BridgeListener = (board: string, cmd: string, args: Record<string, unknown>, result: unknown, by: string) => void

export function setupBridge(server: ViteDevServer, onCommand?: BridgeListener): Bridge {
  /** Most recent "hello" per tab. */
  const tabs = new Map<WebSocketClient, TabInfo>()
  const pending = new Map<string, Pending>()
  const helloListeners = new Set<(board: string) => void>()

  server.ws.on('slate:hello', (data: { board?: string; tab?: string; agent?: boolean }, client: WebSocketClient) => {
    if (typeof data?.board !== 'string') return
    const tab = typeof data.tab === 'string' && data.tab ? data.tab.slice(0, 80) : tabs.get(client)?.tab ?? randomUUID()
    tabs.set(client, { board: data.board, at: Date.now(), tab, agent: data.agent === true })
    for (const listener of helloListeners) listener(data.board)
  })

  server.ws.on('slate:result', (data: { id: string; ok: boolean; result?: unknown; error?: string }) => {
    const p = pending.get(data?.id)
    if (!p) return
    clearTimeout(p.timer)
    pending.delete(data.id)
    p.resolve(data)
  })

  function live(board: string) {
    const found: { client: WebSocketClient; info: TabInfo }[] = []
    for (const [client, info] of tabs) {
      if (!server.ws.clients.has(client)) {
        tabs.delete(client)
        continue
      }
      if (info.board === board) found.push({ client, info })
    }
    return found
  }

  /** The pinned tab, else the newest user tab, else the newest agent tab. */
  function tabFor(board: string, tab?: string) {
    const all = live(board)
    if (tab) return all.find(({ info }) => info.tab === tab)
    const newest = (list: typeof all) => list.reduce<(typeof all)[number] | undefined>((best, entry) =>
      !best || entry.info.at > best.info.at ? entry : best, undefined)
    return newest(all.filter(({ info }) => !info.agent)) ?? newest(all)
  }

  function run(board: string, cmd: string, args: Record<string, unknown> = {}, tab?: string): Promise<BridgeResult> {
    const target = tabFor(board, tab)
    if (!target) {
      return Promise.resolve({ ok: false, error: tab ? `Der Slate-Tab ${tab} ist nicht mehr offen.` : `No open Slate tab for board "${board}".` })
    }
    const id = randomUUID()
    return new Promise<BridgeResult>((resolve) => {
      const timeout = cmd === 'taste' ? 200_000 : TIMEOUT_MS
      const timer = setTimeout(() => {
        pending.delete(id)
        resolve({ ok: false, error: `Timed out after ${timeout / 1000}s waiting for the browser tab` })
      }, timeout)
      pending.set(id, { resolve: resolve as (value: unknown) => void, timer })
      target.client.send('slate:cmd', { id, board, cmd, args })
    }).then((result) => ({ ...result, tab: target.info.tab }))
  }

  server.middlewares.use('/api/bridge', async (req, res, next) => {
    const url = new URL(req.url ?? '/', 'http://localhost')
    const [boardRaw, sub] = url.pathname.split('/').filter(Boolean)
    const board = decodeURIComponent(boardRaw ?? '')
    if (!board) return next()

    if (req.method === 'GET' && sub === 'status') {
      const list = live(board).map(({ info }) => ({ tab: info.tab, agent: info.agent, at: info.at }))
      return send(res, 200, { connected: list.length > 0, tabs: list })
    }
    if (req.method !== 'POST' || sub) return next()

    if (req.headers.origin && !['http://127.0.0.1:', 'http://localhost:'].some(prefix =>
      req.headers.origin === prefix + server.config.server.port)) return send(res, 403, { ok: false, error: 'Ungültige Herkunft.' })
    let body: { cmd?: string; args?: Record<string, unknown>; tab?: unknown }
    try {
      body = await readJson(req)
    } catch {
      return send(res, 400, { ok: false, error: 'Invalid JSON body' })
    }
    if (!body.cmd) return send(res, 400, { ok: false, error: 'Missing cmd' })
    const tab = typeof body.tab === 'string' && body.tab ? body.tab : undefined

    if (!tabFor(board, tab)) {
      if (tab) return send(res, 410, { ok: false, error: `Der Slate-Tab, der diesen Auftrag ausführt, ist nicht mehr offen (Board „${board}“).` })
      return send(res, 409, {
        ok: false,
        error: `No open Slate tab for board "${board}". Open http://localhost:${server.config.server.port}/?board=${encodeURIComponent(board)}`,
      })
    }
    const result = await run(board, body.cmd, body.args ?? {}, tab)
    send(res, result.ok ? 200 : 422, result)
    const agent = req.headers['x-slate-agent']
    if (result.ok) onCommand?.(board, body.cmd, body.args ?? {}, result.result, typeof agent === 'string' ? agent : 'Agent')
  })

  return {
    connected: (board) => !!tabFor(board),
    run,
    onHello(listener) {
      helloListeners.add(listener)
      return () => helloListeners.delete(listener)
    },
  }
}
