import { cp, mkdir, readdir, readFile, rename, rm, rmdir, stat, writeFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { BoardInfo, BoardTrashEntry } from '../shared/boards.ts'
import { BOARD_ADMIN_HEADER, PROTECTED_BOARDS } from '../shared/boards.ts'
import type { InspirationItem, InspirationSource } from '../shared/inspiration.ts'
import { isBoardName } from '../shared/slate.ts'
import { boardFileName, boardFromFile } from './boards.ts'
import { guardSlateRequest, HttpError, isMissing, isObject, methodNotAllowed, readBytes, sendJson } from './http.ts'

/**
 * Board management: list with details, rename, duplicate, delete into a trash, restore, purge.
 * A board's images live in `assets/<board>/` and are referenced as `/assets/<board>/<file>` – by the
 * board itself, by brand kits (logos, palette sources) and sometimes by other boards. Renaming
 * moves the folder and rewrites every reference; deleting keeps images that are still used
 * elsewhere; Pinterest sources of the board go into the trash with it.
 */

type Detached = { sources: InspirationSource[]; items: InspirationItem[] }
type TrashMeta = { name: string; deletedAt: string; files: number; kept: string[] } & Detached

export type BoardAdminHooks = {
  /** Runs `operation` while no write to these boards is in flight (writes arriving meanwhile wait). */
  exclusive: <T>(names: string[], operation: () => Promise<T>) => Promise<T>
  inspiration: {
    detachBoard: (name: string) => Promise<Detached>
    attachBoard: (name: string, detached: Detached, from: string) => Promise<void>
    renameBoard: (from: string, to: string) => Promise<void>
    sourceCount: (name: string) => Promise<number>
  }
  /** Open tabs of `name` leave it – to `to` after a rename, else to the default board. */
  removed: (name: string, to?: string) => void
  changed: () => void
}

const TRASH_ID = /^[a-z0-9]{6,12}-[a-z0-9][a-z0-9_-]{0,63}$/
function kitWithTastes(content: string): Record<string, unknown> | undefined {
  try {
    const kit: unknown = JSON.parse(content)
    return isObject(kit) && Array.isArray(kit.tastes) ? kit : undefined
  } catch { return undefined }
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const assetPrefix = (board: string) => `/assets/${board}/`

async function exists(path: string) {
  try {
    await stat(path)
    return true
  } catch (error) {
    if (isMissing(error)) return false
    throw error
  }
}

async function listFiles(directory: string) {
  try {
    const files: string[] = []
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (entry.isFile()) files.push(entry.name)
      if (entry.isDirectory()) {
        for (const child of await listFiles(join(directory, entry.name))) files.push(join(entry.name, child))
      }
    }
    return files
  } catch (error) {
    if (isMissing(error)) return []
    throw error
  }
}

async function folderSize(directory: string) {
  let bytes = 0
  const files = await listFiles(directory)
  for (const file of files) bytes += (await stat(join(directory, file))).size
  return { files: files.length, bytes }
}

/** Atomic write next to the target. */
/** Removes `dir` and its subfolders bottom-up as far as they are empty (no symlinks followed). */
async function removeEmptyFolders(dir: string) {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
  for (const entry of entries) if (entry.isDirectory()) await removeEmptyFolders(join(dir, entry.name))
  await rmdir(dir).catch(() => {})
}

async function writeAtomic(path: string, content: string) {
  const temporary = `${path}.${randomUUID()}.tmp`
  try {
    await writeFile(temporary, content, { flag: 'wx' })
    await rename(temporary, path)
  } finally {
    await rm(temporary, { force: true })
  }
}

/** Board JSON for `to`: asset URLs rewritten, document named after the board. */
function rewriteBoard(content: string, from: string, to: string, { copy = false } = {}) {
  const document: unknown = JSON.parse(content.split(assetPrefix(from)).join(assetPrefix(to)))
  if (!isObject(document) || !isObject(document.store)) throw new HttpError(422, 'Ungültige Board-Datei.')
  for (const record of Object.values(document.store)) {
    if (!isObject(record)) continue
    if (record.typeName === 'document' && (record.name === from || !record.name)) record.name = to
    if (!copy || record.typeName !== 'shape') continue
    // A copy neither receives Pinterest pins nor continues the cards' T3 conversations or their
    // generation sessions („Gedächtnis“) – results and run history stay.
    if (isObject(record.meta) && 'inspirationSource' in record.meta) delete record.meta.inspirationSource
    if (record.type === 'pipeline-node' && isObject(record.props)) {
      if (record.props.briefing) record.props.briefing = null
      if (record.props.session) record.props.session = null
    }
  }
  return `${JSON.stringify(document, null, 2)}\n`
}

export function createBoardAdmin(root: string, boardsDirectory: string, assetsDirectory: string, brandsDirectory: string, hooks: BoardAdminHooks) {
  const trashDirectory = join(root, '.trash', 'boards')
  let busy = Promise.resolve()

  /** One management operation at a time. */
  function serial<T>(operation: () => Promise<T>) {
    const next = busy.then(operation)
    busy = next.then(() => undefined, () => undefined)
    return next
  }

  const boardFile = (name: string) => join(boardsDirectory, boardFileName(name))
  const assetFolder = (name: string) => join(assetsDirectory, name)

  async function boardNames() {
    return (await readdir(boardsDirectory, { withFileTypes: true }))
      .flatMap((entry) => entry.isFile() && boardFromFile(entry.name) ? [boardFromFile(entry.name)!] : []).sort()
  }

  /** JSON files that may reference a board's images: the other boards and all brand kits. */
  async function referencingFiles(except: string) {
    const boards = (await boardNames()).filter((name) => name !== except).map(boardFile)
    const kits = (await listFiles(brandsDirectory)).filter((file) => file.endsWith('.json')).map((file) => join(brandsDirectory, file))
    return [...boards, ...kits]
  }

  /** Files of `assets/<name>/` that other boards or brand kits still use. */
  async function usedElsewhere(name: string) {
    const pattern = new RegExp(`${escape(assetPrefix(name))}(taste/[a-z0-9-]+/|[A-Za-z0-9_.-]+)`, 'g')
    const used = new Map<string, Set<string>>()
    for (const path of await referencingFiles(name)) {
      const text = await readFile(path, 'utf8').catch(() => '')
      if (path.startsWith(brandsDirectory) && text) {
        const tastes = kitWithTastes(text)?.tastes
        if (Array.isArray(tastes)) for (const entry of tastes) {
          if (isObject(entry) && entry.board === name) used.set(`taste/${entry.slug}/`, new Set([path]))
        }
      }
      for (const match of text.matchAll(pattern)) {
        const label = path.startsWith(brandsDirectory) ? `Marken-Kit „${path.slice(brandsDirectory.length + 1, -5)}“` : `Board „${path.slice(boardsDirectory.length + 1, -5)}“`
        used.set(match[1], (used.get(match[1]) ?? new Set()).add(label))
      }
    }
    return used
  }

  async function requireBoard(name: unknown) {
    if (typeof name !== 'string' || !isBoardName(name)) throw new HttpError(400, 'Ungültiger Board-Name.')
    if (!(await exists(boardFile(name)))) throw new HttpError(404, `Board „${name}“ gibt es nicht.`)
    return name
  }

  async function requireFree(name: unknown) {
    if (typeof name !== 'string' || !isBoardName(name)) {
      throw new HttpError(400, 'Name: Kleinbuchstaben, Ziffern, - und _ (höchstens 64 Zeichen).')
    }
    if (await exists(boardFile(name))) throw new HttpError(409, `Board „${name}“ gibt es schon.`)
    if ((await listFiles(assetFolder(name))).length) throw new HttpError(409, `Der Bilderordner „assets/${name}“ ist noch belegt – bitte einen anderen Namen wählen.`)
    return name
  }

  function protect(name: string, action: string) {
    if (PROTECTED_BOARDS.includes(name)) throw new HttpError(403, `Das Board „${name}“ ist geschützt und lässt sich nicht ${action}.`)
  }

  async function info(name: string): Promise<BoardInfo> {
    const file = await stat(boardFile(name))
    const assets = await folderSize(assetFolder(name))
    return {
      name, updatedAt: file.mtime.toISOString(), bytes: file.size + assets.bytes, images: assets.files,
      sources: await hooks.inspiration.sourceCount(name), protected: PROTECTED_BOARDS.includes(name),
    }
  }

  async function trash(): Promise<BoardTrashEntry[]> {
    const entries = await readdir(trashDirectory, { withFileTypes: true }).catch((error: unknown) => {
      if (isMissing(error)) return []
      throw error
    })
    const list: BoardTrashEntry[] = []
    for (const entry of entries) {
      if (!entry.isDirectory() || !TRASH_ID.test(entry.name)) continue
      try {
        const meta = JSON.parse(await readFile(join(trashDirectory, entry.name, 'meta.json'), 'utf8')) as TrashMeta
        list.push({ id: entry.name, name: meta.name, deletedAt: meta.deletedAt, images: meta.files, sources: meta.sources.length })
      } catch { /* An incomplete entry is left for the user to inspect. */ }
    }
    return list.sort((a, b) => b.deletedAt.localeCompare(a.deletedAt))
  }

  /** Rewrites `/assets/<from>/` to `/assets/<to>/` in other boards and brand kits. */
  async function rewriteReferences(from: string, to: string) {
    let changed = 0
    for (const path of await referencingFiles(from)) {
      if (path === boardFile(to)) continue
      const text = await readFile(path, 'utf8').catch(() => null)
      if (!text) continue
      let updated = text.split(assetPrefix(from)).join(assetPrefix(to))
      if (path.startsWith(brandsDirectory)) {
        const kit = kitWithTastes(updated)
        if (kit && Array.isArray(kit.tastes) && kit.tastes.some((entry: unknown) => isObject(entry) && entry.board === from)) {
          for (const entry of kit.tastes) if (isObject(entry) && entry.board === from) entry.board = to
          updated = JSON.stringify(kit, null, 2) + '\n'
        }
      }
      if (updated === text) continue
      await writeAtomic(path, updated)
      changed++
    }
    return changed
  }

  /**
   * Taste folders of board `name` follow a rename or copy: taste.json, the built index.html and the
   * sources it is rebuilt from (own page fragments in pages/, marks/ SVGs), so a rebuild keeps the new URLs.
   */
  async function rewriteGuides(name: string, from: string, to: string) {
    const walk = async (dir: string): Promise<void> => {
      for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
        const path = join(dir, entry.name)
        // Dirents of symlinks are neither files nor directories here – they are never followed.
        if (entry.isDirectory()) await walk(path)
        else if (entry.isFile() && /\.(json|html?|svg|css)$/i.test(entry.name)) {
          const text = await readFile(path, 'utf8')
          const updated = text.split(assetPrefix(from)).join(assetPrefix(to))
          if (updated !== text) await writeAtomic(path, updated)
        }
      }
    }
    await walk(join(assetFolder(name), 'taste'))
  }

  async function renameBoard(from: string, to: string) {
    protect(from, 'umbenennen')
    await requireFree(to)
    await hooks.exclusive([from, to], async () => {
      const content = await readFile(boardFile(from), 'utf8')
      if (await exists(assetFolder(from))) await rename(assetFolder(from), assetFolder(to))
      await writeAtomic(boardFile(to), rewriteBoard(content, from, to))
      await rm(boardFile(from), { force: true })
      await rewriteGuides(to, from, to)
      await rewriteReferences(from, to)
      await hooks.inspiration.renameBoard(from, to)
    })
    hooks.removed(from, to)
    hooks.changed()
    return info(to)
  }

  async function duplicateBoard(from: string, to: string) {
    await requireFree(to)
    await hooks.exclusive([from, to], async () => {
      const content = await readFile(boardFile(from), 'utf8')
      if (await exists(assetFolder(from))) await cp(assetFolder(from), assetFolder(to), { recursive: true, errorOnExist: true, force: false })
      await writeAtomic(boardFile(to), rewriteBoard(content, from, to, { copy: true }))
      await rewriteGuides(to, from, to)
    })
    hooks.changed()
    return info(to)
  }

  async function deleteBoard(name: string) {
    protect(name, 'löschen')
    const id = `${Date.now().toString(36)}-${name}`
    const target = join(trashDirectory, id)
    // Tabs leave the board first, so none of them saves it again.
    hooks.removed(name)
    const meta = await hooks.exclusive([name], async () => {
      const used = await usedElsewhere(name)
      const detached = await hooks.inspiration.detachBoard(name)
      await mkdir(join(target, 'assets'), { recursive: true })
      await rename(boardFile(name), join(target, 'board.json'))
      const kept: string[] = []
      let files = 0
      for (const file of await listFiles(assetFolder(name))) {
        if (used.has(file) || used.has(file.split('/').slice(0, 2).join('/') + '/')) {
          kept.push(file)
          continue
        }
        await mkdir(dirname(join(target, 'assets', file)), { recursive: true })
        await rename(join(assetFolder(name), file), join(target, 'assets', file))
        const folder = dirname(join(assetFolder(name), file))
        if (folder !== assetFolder(name)) await rmdir(folder).catch(() => {})
        files++
      }
      // Taste folders keep empty subfolders (marks/, pages/): remove whatever is empty now.
      await removeEmptyFolders(join(assetFolder(name), 'taste'))
      if (!kept.length) await rmdir(assetFolder(name)).catch(() => {})
      const entry: TrashMeta = { name, deletedAt: new Date().toISOString(), files, kept, ...detached }
      await writeAtomic(join(target, 'meta.json'), `${JSON.stringify(entry, null, 2)}\n`)
      return entry
    })
    hooks.changed()
    return { id, name, images: meta.files, kept: meta.kept, sources: meta.sources.length }
  }

  /** The old name while no board uses it (its folder may still hold the kept images), else „<name>-2“ … */
  async function restoreName(meta: TrashMeta, as?: string) {
    if (as) return requireFree(as)
    if (!(await exists(boardFile(meta.name)))) return meta.name
    for (let n = 2; n < 100; n++) {
      const name = `${meta.name.slice(0, 60)}-${n}`
      if (!(await exists(boardFile(name))) && !(await listFiles(assetFolder(name))).length) return name
    }
    throw new HttpError(409, 'Kein freier Name zum Wiederherstellen.')
  }

  async function restoreBoard(id: string, as?: string) {
    if (!TRASH_ID.test(id) || !(await exists(join(trashDirectory, id, 'meta.json')))) throw new HttpError(404, 'Nicht im Papierkorb.')
    const source = join(trashDirectory, id)
    const meta = JSON.parse(await readFile(join(source, 'meta.json'), 'utf8')) as TrashMeta
    const name = await restoreName(meta, as)
    await hooks.exclusive([name], async () => {
      await mkdir(assetFolder(name), { recursive: true })
      for (const file of await listFiles(join(source, 'assets'))) {
        const destination = join(assetFolder(name), file)
        if (await exists(destination)) continue
        await mkdir(dirname(destination), { recursive: true })
        await rename(join(source, 'assets', file), destination)
      }
      // Images that stayed behind for other boards: copied along when the name changed.
      if (name !== meta.name) {
        for (const file of meta.kept) {
          await mkdir(dirname(join(assetFolder(name), file)), { recursive: true })
          await cp(join(assetFolder(meta.name), file), join(assetFolder(name), file), { force: false }).catch(() => {})
        }
      }
      const content = await readFile(join(source, 'board.json'), 'utf8')
      await writeAtomic(boardFile(name), name === meta.name ? content : rewriteBoard(content, meta.name, name))
      if (name !== meta.name) await rewriteGuides(name, meta.name, name)
      await hooks.inspiration.attachBoard(name, { sources: meta.sources, items: meta.items }, meta.name)
      await rm(source, { recursive: true, force: true })
    })
    hooks.changed()
    return info(name)
  }

  async function purge(id: string | 'all') {
    const ids = id === 'all' ? (await trash()).map((entry) => entry.id) : [id]
    for (const entry of ids) {
      if (!TRASH_ID.test(entry)) throw new HttpError(400, 'Ungültiger Papierkorb-Eintrag.')
      await rm(join(trashDirectory, entry), { recursive: true, force: true })
    }
    hooks.changed()
    return { purged: ids.length }
  }

  async function readBody(request: IncomingMessage) {
    try {
      const body: unknown = JSON.parse((await readBytes(request, 16 * 1024)).toString('utf8') || '{}')
      if (!isObject(body)) throw new Error('object expected')
      return body
    } catch {
      throw new HttpError(400, 'Ungültige Anfrage.')
    }
  }

  async function handle(request: IncomingMessage, response: ServerResponse, path: string) {
    guardSlateRequest(request, BOARD_ADMIN_HEADER, 'Board-Verwaltung nur aus Slate oder der Slate-CLI.')
    const action = path.replace(/^\/+/, '')
    if (action === '') {
      if (request.method !== 'GET') return methodNotAllowed(response, 'GET')
      const names = await boardNames()
      const boards = await Promise.all(names.map((name) => info(name).catch(() => null)))
      return sendJson(response, 200, { boards: boards.filter(Boolean), trash: await trash() })
    }
    if (request.method !== 'POST') return methodNotAllowed(response, 'POST')
    const body = await readBody(request)
    const result = await serial(async () => {
      switch (action) {
        case 'rename': return renameBoard(await requireBoard(body.from), String(body.to ?? ''))
        case 'duplicate': return duplicateBoard(await requireBoard(body.from), String(body.to ?? ''))
        case 'delete': return deleteBoard(await requireBoard(body.name))
        case 'restore': return restoreBoard(String(body.id ?? ''), typeof body.as === 'string' && body.as ? body.as : undefined)
        case 'purge': return purge(body.id === 'all' ? 'all' : String(body.id ?? ''))
        default: throw new HttpError(404, 'Unbekannte Aktion.')
      }
    })
    return sendJson(response, 200, result)
  }

  return { handle }
}
