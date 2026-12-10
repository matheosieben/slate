import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { constants, existsSync } from 'node:fs'
import { appendFile, lstat, open, readdir, readFile, realpath, stat } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { homedir } from 'node:os'
import { join, relative, sep } from 'node:path'
import { agentModel, effortLabel, isAgentEffort } from '../shared/agents.ts'
import { HISTORY_COMMANDS, type HistoryEntry, type HistorySection } from '../shared/history.ts'
import { imageGeneratorLabel, isAssetUrl } from '../shared/pipeline.ts'
import { isBoardName } from '../shared/slate.ts'
import { tasteUrl } from '../shared/taste.ts'
import { guardSlateRequest, HttpError, isObject, methodNotAllowed, readBytes, sendJson } from './http.ts'

/**
 * GET  /api/history/<board>?limit=n → HistoryEntry[] (newest first)
 * POST /api/history/<board>/reveal { path } → shows a file of the board in Finder
 *
 * Sources: sidecars of generate runs (`assets/<board>/gen-<stamp>-<i>.json`), taste folders
 * (`assets/<board>/taste/<slug>/`) and the agent log (`assets/<board>/.history.jsonl`, written by the bridge).
 */

const LOG = '.history.jsonl'
const ASPECTS: Record<string, string> = { square: 'Quadrat 1:1', landscape: 'Quer 3:2', portrait: 'Hoch 2:3' }
const MAX_LOG_TEXT = 600

type AgentRecord = { id: string; at: number; cmd: string; by: string; args: Record<string, unknown>; result: unknown }

const text = (value: unknown) => typeof value === 'string' ? value : value === undefined ? '' : JSON.stringify(value, null, 2)

/** Short values for the log: long strings (inline HTML, prompts) are cut. */
function trim(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return value.length > MAX_LOG_TEXT ? `${value.slice(0, MAX_LOG_TEXT)} … (${value.length} Zeichen)` : value
  if (Array.isArray(value)) return value.slice(0, 20).map((item) => trim(item, depth + 1))
  if (isObject(value) && depth < 3) return Object.fromEntries(Object.entries(value).slice(0, 30).map(([key, item]) => [key, trim(item, depth + 1)]))
  return depth >= 3 && isObject(value) ? '…' : value
}

function agentLabel(agent: unknown, legacy?: unknown) {
  if (isObject(agent) && typeof agent.model === 'string') {
    const model = agentModel(agent.model)?.label ?? agent.model
    return isAgentEffort(agent.effort) ? `${model} · ${effortLabel(agent.effort)}` : model
  }
  if (isObject(legacy) && typeof legacy.model === 'string') return agentModel(legacy.model)?.label ?? legacy.model
  return 'Codex'
}

/** One line from a (possibly list-shaped) prompt: „Visuals:\n- Blau\n- Braun“ → „Visuals: Blau · Braun“. */
function promptTitle(prompt: string) {
  const lines = prompt.split('\n').map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim()).filter(Boolean)
  const title = lines.reduce((text, line) => !text ? line : /:$/.test(text) ? `${text} ${line}` : `${text} · ${line}`, '')
  return title.slice(0, 160) || 'Ohne Prompt'
}

function seconds(ms: unknown) {
  if (typeof ms !== 'number') return ''
  const s = Math.round(ms / 1000)
  return s >= 60 ? `${Math.floor(s / 60)} Min. ${s % 60} s` : `${s} s`
}

async function generations(board: string, dir: string, names: string[]): Promise<HistoryEntry[]> {
  const runs = new Map<string, string[]>()
  for (const name of names) {
    const match = /^gen-(\d+)-(\d+)\.json$/.exec(name)
    if (match) runs.set(match[1], [...runs.get(match[1]) ?? [], name])
  }
  const entries = await Promise.all([...runs].map(async ([stamp, sidecars]): Promise<HistoryEntry | undefined> => {
    sidecars.sort()
    let record: Record<string, unknown>
    try {
      const parsed: unknown = JSON.parse(await readFile(join(dir, sidecars[0]), 'utf8'))
      if (!isObject(parsed)) return
      record = parsed
    } catch {
      return
    }
    const outputs = sidecars.map((sidecar) => sidecar.replace(/\.json$/, record.mode === 'svg' ? '.svg' : '.png'))
      .filter((file) => names.includes(file))
    const prompt = text(record.prompt).trim()
    const brief = Array.isArray(record.brief) ? record.brief.filter((item): item is string => typeof item === 'string') : []
    const svg = record.mode === 'svg'
    const generator = !svg ? imageGeneratorLabel(typeof record.engine === 'string' ? record.engine : 'codex') : ''
    const settings = [
      `Ausgabe: ${svg ? 'SVG' : `Bild (PNG · ${generator})`}`,
      `Modell: ${agentLabel(record.agent, record.codexAgent)}`,
      `Format: ${ASPECTS[text(record.aspect)] ?? text(record.aspect)} · ${outputs.length} ${outputs.length === 1 ? 'Variante' : 'Varianten'}`,
      record.transparent ? 'Transparenter Hintergrund' : '',
      record.briefingMode === 'direct' ? 'Briefing: Direkt (wörtlich)' : '',
      record.selfCheck ? 'Selbstkontrolle an' : '',
      typeof record.sessionRun === 'number' && record.sessionRun > 1 ? `Gedächtnis: Lauf ${record.sessionRun} derselben Sitzung` : '',
      Array.isArray(record.colors) && record.colors.length ? `Farben: ${record.colors.join(', ')}` : '',
      record.durationMs ? `Dauer: ${seconds(record.durationMs)}` : '',
      record.agentVersion || record.codexVersion ? `Version: ${text(record.agentVersion || record.codexVersion)}` : '',
      record.session ? `Sitzung: ${text(record.session)}` : '',
      typeof record.alpha === 'string' ? `Transparenz: ${record.alpha}${record.alphaNote ? ` (${text(record.alphaNote)})` : ''}` : '',
    ].filter(Boolean).join('\n')
    const sections: HistorySection[] = [
      { label: 'Prompt', text: prompt },
      ...(brief.length ? [{ label: svg ? 'Designnotizen' : brief.length > 1 ? `Briefing an das Bildtool (${brief.length} Aufrufe)` : 'Briefing an das Bildtool', text: brief.join('\n\n———\n\n') }] : []),
      { label: 'Einstellungen', text: settings },
    ]
    return {
      id: `gen-${stamp}`, at: Number(stamp), kind: 'generate', title: promptTitle(prompt),
      by: agentLabel(record.agent, record.codexAgent),
      images: outputs.map((file) => `/assets/${board}/${file}`),
      refs: Array.isArray(record.refs) ? record.refs.filter(isAssetUrl) : [],
      ...(typeof record.card === 'string' ? { shapes: [record.card] } : {}),
      sections,
      files: [...outputs, ...sidecars].map((file) => join(dir, file)),
    }
  }))
  return entries.filter((entry): entry is HistoryEntry => !!entry)
}

/** taste.json of a guide: no symlinks, at most 4 MB, undefined when missing or broken. */
async function readJson(file: string): Promise<unknown> {
  const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW).catch(() => undefined)
  if (!handle) return undefined
  try {
    const info = await handle.stat()
    if (!info.isFile() || info.size > 4 * 1024 * 1024) return undefined
    return JSON.parse((await handle.readFile()).toString())
  } catch { return undefined } finally { await handle.close() }
}

async function tastes(board: string, dir: string): Promise<HistoryEntry[]> {
  const root = join(dir, 'taste')
  const slugs = await readdir(root).catch(() => [] as string[])
  const entries = await Promise.all(slugs.filter((slug) => /^[a-z0-9-]+$/.test(slug)).map(async (slug): Promise<HistoryEntry | undefined> => {
    const folder = join(root, slug)
    if (!(await lstat(folder).then((entry) => entry.isDirectory(), () => false))) return
    const index = join(folder, 'index.html')
    const info = await stat(index).catch(() => undefined)
    if (!info) return
    const files = await readdir(folder).catch(() => [] as string[])
    const handle = await open(index, 'r')
    let head = ''
    try {
      const buffer = Buffer.alloc(4096)
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0)
      head = buffer.toString('utf8', 0, bytesRead)
    } finally {
      await handle.close()
    }
    // Version 2 (taste.json → Guidelines card) names its title and references there.
    const guide = await readJson(join(folder, 'taste.json'))
    const v2 = isObject(guide) && guide.version === 2 ? guide : undefined
    const refs = v2 && Array.isArray(v2.references) ? v2.references.flatMap((ref: unknown) => isObject(ref) && isAssetUrl(ref.src) ? [ref.src] : []) : []
    const title = (v2 ? text(v2.title) : /<title>Taste · ([^<]*)<\/title>/.exec(head)?.[1]?.trim()) || slug
    const source = files.find((file) => /^source\.(png|jpe?g|webp|gif|avif)$/i.test(file))
    const created = (await stat(folder).catch(() => info)).birthtimeMs || info.mtimeMs
    const isCompact = v2 && (!Array.isArray(v2.purpose) || (!v2.purpose.includes('marke') && !v2.purpose.includes('website')))
    return {
      id: `taste-${slug}`, at: Math.round(created), kind: 'taste', title: v2 && !isCompact ? `Guidelines: ${title}` : `Taste: ${title}`, by: 'Taste',
      images: v2 ? refs.slice(0, 4) : source ? [`/assets/${board}/taste/${slug}/${source}`] : [],
      sections: [{ label: 'Ordner', text: `assets/${board}/taste/${slug}/ – zuletzt geändert ${new Date(info.mtimeMs).toLocaleString('de-DE')}` }],
      files: [folder], link: tasteUrl(board, slug),
    }
  }))
  return entries.filter((entry): entry is HistoryEntry => !!entry)
}

function agentEntry(board: string, record: AgentRecord): HistoryEntry {
  const { args, result } = record
  const resultObject = isObject(result) ? result : {}
  const action = record.cmd === 'taste' ? text(args.action) : ''
  const label = HISTORY_COMMANDS[record.cmd] ?? record.cmd
  const name = text(args.title || args.name || args.slug || args.text || args.prompt).split('\n')[0].slice(0, 120)
  const images = [args.src, resultObject.src].filter((src): src is string => isAssetUrl(src))
  const shapes = [resultObject.id, resultObject.card].filter((id): id is string => typeof id === 'string' && id.startsWith('shape:'))
  const link = typeof args.src === 'string' && /\.html$/.test(args.src) ? args.src : undefined
  return {
    id: record.id, at: record.at, kind: 'agent',
    title: `${action ? `${label} ${action}` : label}${name ? `: ${name}` : ''}`,
    by: record.by, images, ...(shapes.length ? { shapes } : {}),
    sections: [
      { label: 'Befehl', text: `${record.cmd}\n${JSON.stringify(args, null, 2)}`, mono: true },
      ...(result !== undefined ? [{ label: 'Ergebnis', text: JSON.stringify(result, null, 2), mono: true }] : []),
    ],
    files: [], ...(link ? { link } : {}),
  }
}

async function agentLog(board: string, dir: string): Promise<HistoryEntry[]> {
  const content = await readFile(join(dir, LOG), 'utf8').catch(() => '')
  const entries: HistoryEntry[] = []
  for (const line of content.split('\n')) {
    if (!line) continue
    try {
      const record: unknown = JSON.parse(line)
      if (isObject(record) && typeof record.cmd === 'string' && typeof record.at === 'number') {
        entries.push(agentEntry(board, record as AgentRecord))
      }
    } catch { /* skip a broken line */ }
  }
  return entries
}

export function createHistory(assetsDirectory: string, changed: (board: string) => void) {
  const codexImages = join(process.env.CODEX_HOME || join(homedir(), '.codex'), 'generated_images')

  async function list(board: string, limit: number) {
    const dir = join(assetsDirectory, board)
    const names = await readdir(dir).catch(() => [] as string[])
    const all = (await Promise.all([generations(board, dir, names), tastes(board, dir), agentLog(board, dir)])).flat()
    return all.sort((a, b) => b.at - a.at).slice(0, limit)
  }

  /** Logs a bridge command an agent ran (only the ones in HISTORY_COMMANDS). */
  async function record(board: string, cmd: string, args: Record<string, unknown>, result: unknown, by: string) {
    if (!isBoardName(board) || !Object.hasOwn(HISTORY_COMMANDS, cmd)) return
    if (cmd === 'taste' && !['new', 'place', 'kit'].includes(text(args.action))) return
    const dir = join(assetsDirectory, board)
    if (!existsSync(dir)) return
    const line: AgentRecord = { id: randomUUID(), at: Date.now(), cmd, by: by.slice(0, 40) || 'Agent', args: trim(args) as Record<string, unknown>, result: trim(result) }
    await appendFile(join(dir, LOG), `${JSON.stringify(line)}\n`)
    changed(board)
  }

  async function reveal(board: string, path: string) {
    const roots = [await realpath(join(assetsDirectory, board)).catch(() => ''), await realpath(codexImages).catch(() => '')].filter(Boolean)
    const target = await realpath(path).catch(() => '')
    const inside = (root: string) => {
      const rel = relative(root, target)
      return rel === '' || (!rel.startsWith(`..${sep}`) && rel !== '..')
    }
    if (!target || !roots.some(inside)) {
      throw new HttpError(400, 'Nur Dateien dieses Boards lassen sich zeigen.')
    }
    await new Promise<void>((resolve, reject) => execFile('/usr/bin/open', ['-R', target], (error) => error ? reject(error) : resolve()))
  }

  async function handle(request: IncomingMessage, response: ServerResponse, path: string) {
    const [board, action, extra] = path.replace(/^\//, '').split('?')[0].split('/')
    if (!isBoardName(board) || extra !== undefined) throw new HttpError(400, 'Ungültiger Board-Name.')
    if (!action) {
      if (request.method !== 'GET') return methodNotAllowed(response, 'GET')
      const limit = Math.min(500, Math.max(1, Number(new URL(request.url ?? '/', 'http://x').searchParams.get('limit')) || 200))
      return sendJson(response, 200, await list(board, limit))
    }
    if (action === 'reveal') {
      if (request.method !== 'POST') return methodNotAllowed(response, 'POST')
      guardSlateRequest(request, 'x-slate-history', 'Nur Slate darf Dateien zeigen.')
      let body: unknown
      try { body = JSON.parse((await readBytes(request, 8192)).toString('utf8')) } catch { throw new HttpError(400, 'Ungültiges JSON.') }
      if (!isObject(body) || typeof body.path !== 'string') throw new HttpError(400, 'path fehlt.')
      await reveal(board, body.path)
      return sendJson(response, 200, { ok: true })
    }
    throw new HttpError(404, 'Unbekannte Aktion.')
  }

  return { handle, list, record, changed }
}
