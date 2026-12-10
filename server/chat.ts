import { agentFlags, DEFAULT_AGENT, parseAgentChoice } from '../shared/agents.ts'
import { execFile } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import {
  CHAT_CONTEXT_MARK, CHAT_HEADER, MAX_CHAT_MESSAGE, THREAD_TITLE_MARK,
  type ChatMessage, type ChatProject, type ChatThread, type ChatThreadDetail, type ChatThreadList,
} from '../shared/chat.ts'
import { guardSlateRequest, HttpError, isObject, methodNotAllowed, readBytes, sendJson } from './http.ts'

/**
 * Chat panel backend: lists, reads and messages T3 Code threads with the `t3` CLI of the
 * T3 Code desktop app, so a conversation started in T3 can go on inside Slate. No model API is
 * involved – the agents keep running in T3 on the user's subscriptions.
 */

// T3 ids are UUIDs, threads started over MCP carry a prefix (`mcp:<uuid>`).
const THREAD_ID = /^[A-Za-z0-9][A-Za-z0-9:._-]{7,120}$/
const MAX_TITLE = 70
const LIST_TTL_MS = 3000
const DISCOVER_TTL_MS = 60_000

type RawThread = {
  threadId?: unknown; projectId?: unknown; title?: unknown; status?: unknown; model?: unknown; updatedAt?: unknown
  providerInstanceId?: unknown; pendingRequestCount?: unknown; link?: unknown
}

const text = (value: unknown, fallback = '') => typeof value === 'string' ? value : fallback

function findCli() {
  const candidates = [process.env.SLATE_T3_CLI, process.env.T3CODE_CLI_PATH, join(homedir(), '.t3/bin/t3')]
  return candidates.find((path): path is string => !!path && existsSync(path))
}

/** Candidate folders to check for T3 projects: SLATE_CHAT_PROJECTS (comma-separated, in order), else Slate + sibling repos. */
function candidateProjects(root: string): ChatProject[] {
  const configured = process.env.SLATE_CHAT_PROJECTS?.split(',').map((path) => path.trim()).filter(Boolean)
  const slateRoot = resolve(root)
  const paths: string[] = configured?.length ? configured : [slateRoot]
  if (!configured?.length) {
    const parent = dirname(slateRoot)
    try {
      for (const entry of readdirSync(parent, { withFileTypes: true })) {
        if (entry.isDirectory() && !entry.name.startsWith('.')) paths.push(join(parent, entry.name))
      }
    } catch { /* Parent directory may be unreadable. */ }
  }
  const unique = [...new Set(paths.map((path) => resolve(path)))].filter((path) => existsSync(path))
  return unique.map((path) => ({ path, name: path === slateRoot ? 'Slate' : basename(path) }))
}

function sortProjects(root: string, list: ChatProject[]) {
  const slateRoot = resolve(root)
  // Slate first, then the projects listed in SLATE_CHAT_PROJECTS in their given order, then the rest.
  const preferred = (process.env.SLATE_CHAT_PROJECTS ?? '').split(',').map((path) => path.trim()).filter(Boolean).map((path) => resolve(path))
  const rank = (path: string) => path === slateRoot ? -1 : preferred.includes(path) ? preferred.indexOf(path) : preferred.length
  return [...list].sort((a, b) => rank(a.path) - rank(b.path) || a.name.localeCompare(b.name, 'de', { sensitivity: 'base' }))
}

/** Requests must come from Slate itself: no foreign Origin, plus the custom header (forces a CORS preflight). */
const guard = (request: IncomingMessage) => guardSlateRequest(request, CHAT_HEADER, 'Chat-Anfragen nur aus Slate.')

async function readMessage(request: IncomingMessage) {
  let body: unknown
  try {
    body = JSON.parse((await readBytes(request, MAX_CHAT_MESSAGE * 4 + 4096)).toString('utf8'))
  } catch {
    throw new HttpError(400, 'Ungültige Anfrage.')
  }
  if (!isObject(body) || typeof body.text !== 'string' || !body.text.trim()) throw new HttpError(400, 'Nachricht fehlt.')
  if (body.text.length > MAX_CHAT_MESSAGE) throw new HttpError(413, `Nachricht ist länger als ${MAX_CHAT_MESSAGE} Zeichen.`)
  // Briefings carry reference paths, preset and palette – more than the plain board context.
  const context = typeof body.context === 'string' ? body.context.slice(0, 12_000).trim() : ''
  const title = typeof body.title === 'string' ? oneLine(body.title).slice(0, MAX_TITLE) : ''
  const agent = body.agent === undefined ? DEFAULT_AGENT : parseAgentChoice(body.agent)
  if (!agent) throw new HttpError(400, 'Unbekanntes Modell.')
  return { agent, text: body.text, context, title, project: typeof body.project === 'string' ? body.project : '', initial: body.initial === true }
}

// Leading dashes would read as a CLI flag.
const oneLine = (value: string) => value.replace(/\s+/g, ' ').trim().replace(/^[-–—\s]+/, '')

/** Thread title from the user's own words – never from the `[Slate]` context lines. */
function titleOf(message: string) {
  const line = message.split('\n').map(oneLine).find(Boolean) ?? 'Slate'
  return line.length > MAX_TITLE ? `${line.slice(0, MAX_TITLE - 1)}…` : line
}

/** „[Slate] …“ in T3's list; T3 shows titles as plain text, so a bracketed mark is what stands out. */
function markedTitle(title: string) {
  const plain = title.startsWith(THREAD_TITLE_MARK) ? title.slice(THREAD_TITLE_MARK.length).trim() : title
  const room = MAX_TITLE - THREAD_TITLE_MARK.length - 1
  return `${THREAD_TITLE_MARK} ${plain.length > room ? `${plain.slice(0, room - 1)}…` : plain}`
}

/**
 * Inside Slate every listed thread is Slate's, so the mark is dropped; older Slate threads were
 * titled after their first context line – show something readable instead.
 */
function readableTitle(title: string) {
  if (!title.startsWith(CHAT_CONTEXT_MARK)) return title
  const rest = title.slice(CHAT_CONTEXT_MARK.length).trim()
  const board = /Board „([^“]+)“/.exec(rest)?.[1]
  if (/^Gesendet aus Slate/.test(rest)) return board ? `Slate-Chat · Board „${board}“` : 'Slate-Chat'
  if (/^Briefing/.test(rest)) return board ? `Briefing · Board „${board}“` : 'Briefing'
  return rest || 'Slate-Chat'
}

export function createChat(root: string) {
  const cli = findCli()
  let discovered: { at: number; projects: ChatProject[] } | undefined
  let cache: { at: number; data: Promise<{ projects: ChatProject[]; threads: ChatThread[] }> } | undefined

  /**
   * Message as the agent receives it; the optional Slate context comes first, each line marked
   * `[Slate]`. Asset URLs become absolute file paths, so the agent can open the images directly.
   */
  function compose({ text: message, context }: { text: string; context: string }, includeTools = true) {
    if (!context) return message
    const local = context.replace(/(^|[\s(„"'])\/assets\/([a-z0-9][a-z0-9_-]{0,63})\/([A-Za-z0-9_-]+(?:\.[A-Za-z0-9]+)?)/g,
      (_match, before: string, board: string, file: string) => `${before}${join(root, 'assets', board, file)}`)
    const lines = local.split('\n')
    const note = includeTools
      ? [...lines, `Werkzeuge: Slate-MCP-Server „slate“ (list, node, shot, node_set, run …) oder CLI: cd ${JSON.stringify(root)} && npm run slate -- help (Board ansehen: slate shot <frame> --real)`]
      : lines
    return `${note.map((line) => `${CHAT_CONTEXT_MARK} ${line}`).join('\n')}\n\n${message}`
  }

  function run(args: string[], input?: string, timeout = 20_000) {
    return new Promise<string>((resolvePromise, reject) => {
      if (!cli) return reject(new HttpError(503, 'T3 Code ist nicht installiert (t3-CLI fehlt).'))
      const child = execFile(cli, args, { cwd: root, timeout, maxBuffer: 16 * 1024 * 1024, env: process.env },
        (error, stdout, stderr) => {
          if (!error) return resolvePromise(stdout)
          const message = `${stderr}`.trim() || `${stdout}`.trim() || error.message
          reject(new HttpError(502, message.split('\n').slice(0, 3).join(' ').slice(0, 400)))
        })
      child.stdin?.end(input ?? '')
    })
  }

  function slim(raw: RawThread, project: ChatProject): ChatThread {
    return {
      id: text(raw.threadId), title: readableTitle(text(raw.title, 'Ohne Titel')), status: text(raw.status, 'unknown'),
      project: project.name, projectPath: project.path,
      provider: text(raw.providerInstanceId),
      model: text(raw.model), updatedAt: text(raw.updatedAt), link: text(raw.link),
      pending: typeof raw.pendingRequestCount === 'number' ? raw.pendingRequestCount : 0,
    }
  }

  async function loadAll(rediscover = false) {
    const candidates = !rediscover && discovered && Date.now() - discovered.at < DISCOVER_TTL_MS
      ? discovered.projects
      : candidateProjects(root)
    const lists = await Promise.allSettled(candidates.map(async (project) => {
      const raw: unknown = JSON.parse(await run(['thread', 'list', '--project', project.path, '--json']))
      const rows = Array.isArray(raw) ? raw.filter(isObject) as RawThread[] : []
      const projectId = rows.map((row) => text(row.projectId)).find(Boolean) ?? ''
      return { project, projectId, threads: rows.map((entry) => slim(entry, project)).filter((thread) => thread.id) }
    }))
    const fulfilled = lists.filter((list): list is PromiseFulfilledResult<{ project: ChatProject; projectId: string; threads: ChatThread[] }> =>
      list.status === 'fulfilled').map((list) => list.value)
    if (!fulfilled.length) {
      const failed = lists.find((list) => list.status === 'rejected')
      if (failed) throw failed.reason
    }
    // Deduplicate worktree folders that resolve to the same T3 projectId (keep the shortest path).
    const byProjectId = new Map<string, { project: ChatProject; threads: ChatThread[] }>()
    const withoutId: { project: ChatProject; threads: ChatThread[] }[] = []
    for (const item of fulfilled) {
      if (!item.projectId) {
        withoutId.push(item)
        continue
      }
      const existing = byProjectId.get(item.projectId)
      if (!existing || item.project.path.length < existing.project.path.length) byProjectId.set(item.projectId, item)
    }
    const kept = [...byProjectId.values(), ...withoutId]
    const projects = sortProjects(root, kept.map((item) => item.project))
    discovered = { at: Date.now(), projects }
    const threads = kept.flatMap((item) => item.threads).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    return { projects, threads }
  }

  function snapshot(fresh = false) {
    if (fresh || !cache || Date.now() - cache.at > LIST_TTL_MS) {
      const pending = loadAll(fresh)
      cache = { at: Date.now(), data: pending }
      pending.catch(() => { if (cache?.data === pending) cache = undefined })
    }
    return cache.data
  }

  /** Only threads of the configured/discovered T3 projects can be read or messaged from Slate. */
  async function owned(id: string) {
    if (!THREAD_ID.test(id)) throw new HttpError(400, 'Ungültige Thread-ID.')
    const thread = (await snapshot()).threads.find((entry) => entry.id === id)
      ?? (await snapshot(true)).threads.find((entry) => entry.id === id)
    if (!thread) throw new HttpError(404, 'Thread nicht gefunden.')
    return thread
  }

  async function detail(id: string, count: number): Promise<ChatThreadDetail> {
    const known = await owned(id)
    const raw: unknown = JSON.parse(await run(['thread', 'show', id, '--messages', String(count), '--json']))
    if (!isObject(raw)) throw new HttpError(502, 'Unerwartete Antwort von T3.')
    const thread = isObject(raw.thread) ? { ...known, ...slim(raw.thread, { name: known.project, path: known.projectPath }) } : known
    const messages: ChatMessage[] = (Array.isArray(raw.messages) ? raw.messages : []).filter(isObject).map((message) => ({
      role: text(message.role, 'assistant'), runId: typeof message.runId === 'string' ? message.runId : null, text: text(message.text),
    })).filter((message) => message.text.trim())
    return { thread, messages }
  }

  async function resolveProject(wanted: string) {
    const { projects } = await snapshot()
    const query = wanted.trim()
    if (!query) return projects[0]
    const lower = query.toLowerCase()
    const found = projects.find((entry) => entry.path === query || entry.name.toLowerCase() === lower)
    if (found) return found
    const resolved = resolve(query)
    if (existsSync(resolved)) {
      // Allow an explicit T3 project folder outside the scanned directory if T3 recognizes it.
      await run(['thread', 'list', '--project', resolved, '--json'])
      discovered = undefined
      return { path: resolved, name: resolved === resolve(root) ? 'Slate' : basename(resolved) }
    }
    return projects[0]
  }

  async function handle(request: IncomingMessage, response: ServerResponse, path: string) {
    guard(request)
    const url = new URL(path, 'http://slate.local')
    const parts = url.pathname.split('/').filter(Boolean)
    if (parts[0] !== 'threads') throw new HttpError(404, 'Unbekannter Chat-Pfad.')

    if (parts.length === 1) {
      if (request.method === 'GET') {
        if (!cli) return sendJson(response, 200, { available: false, error: 'T3 Code ist nicht installiert (t3-CLI fehlt).', projects: [], threads: [] } satisfies ChatThreadList)
        try {
          const { projects, threads } = await snapshot(url.searchParams.has('fresh'))
          return sendJson(response, 200, { available: true, projects, threads } satisfies ChatThreadList)
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          return sendJson(response, 200, { available: false, error: message, projects: [], threads: [] } satisfies ChatThreadList)
        }
      }
      if (request.method === 'POST') {
        const body = await readMessage(request)
        const project = await resolveProject(body.project)
        if (!project) throw new HttpError(400, 'Kein T3-Projekt gefunden.')
        // No --generate-title: T3's generated title would replace the „[Slate]“ mark.
        const title = markedTitle(body.title || titleOf(body.text))
        const output = await run(['thread', 'start', project.path, '-', ...agentFlags(body.agent), '--title', title, '--json'], compose(body, true), 60_000)
        let started: unknown
        try { started = JSON.parse(output) } catch { started = {} }
        const id = isObject(started) ? text(started.threadId) || text(started.id) : ''
        cache = undefined
        return sendJson(response, 201, { id })
      }
      return methodNotAllowed(response, 'GET, POST')
    }

    let id: string
    try { id = decodeURIComponent(parts[1]) } catch { throw new HttpError(400, 'Ungültige Thread-ID.') }
    if (parts.length === 2) {
      if (request.method !== 'GET') return methodNotAllowed(response, 'GET')
      const count = Math.max(1, Math.min(200, Number(url.searchParams.get('messages')) || 80))
      return sendJson(response, 200, await detail(id, count))
    }
    if (parts.length === 3 && parts[2] === 'messages') {
      if (request.method !== 'POST') return methodNotAllowed(response, 'POST')
      await owned(id)
      const body = await readMessage(request)
      await run(['thread', 'send', id, '-', '--json'], compose(body, body.initial), 60_000)
      cache = undefined
      return sendJson(response, 202, { ok: true })
    }
    throw new HttpError(404, 'Unbekannter Chat-Pfad.')
  }

  return { handle }
}
