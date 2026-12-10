import { createHash, randomUUID } from 'node:crypto'
import { watch } from 'node:fs'
import { readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import { brandBriefMarkdown, brandTokensCss, emptyBrandKit, isBrandKitName, parseBrandKit, type BrandKit } from '../shared/brand.ts'
import { exportBrandBundle } from './brandExport.ts'
import { HttpError, isMissing, methodNotAllowed, readBytes, sendJson } from './http.ts'

/**
 * Brand kits: GET /api/brands → names, GET /api/brands/:name → kit (+ ETag; a missing kit returns
 * an empty one without ETag), PUT /api/brands/:name with If-Match / If-None-Match: * → save,
 * GET /api/brands/:name/tokens.css → CSS custom properties,
 * GET /api/brands/:name/brief.md → Brand Brain Markdown,
 * POST /api/brands/:name/export → exports bundle to exports/<name>-kit/.
 */
export function createBrands(directory: string, notify: (name: string) => void, paths?: { assetsDir: string; exportsDir: string }) {
  const revisionFor = (content: string) => `"${createHash('sha256').update(content).digest('hex')}"`
  const file = (name: string) => join(directory, `${name}.json`)
  const ownWrites = new Map<string, string>()
  let queue = Promise.resolve()

  async function read(name: string): Promise<{ kit: BrandKit; revision: string | null }> {
    try {
      const content = await readFile(file(name), 'utf8')
      let kit: BrandKit
      try {
        kit = parseBrandKit(JSON.parse(content))
      } catch {
        throw new HttpError(422, `brands/${name}.json ist kein gültiges Brand-Kit.`)
      }
      return { kit, revision: revisionFor(content) }
    } catch (error) {
      if (!isMissing(error)) throw error
      return { kit: emptyBrandKit(), revision: null }
    }
  }

  function write(name: string, kit: BrandKit, request: IncomingMessage) {
    const operation = queue.then(async () => {
      const current = await read(name)
      const match = request.headers['if-match']
      const noneMatch = request.headers['if-none-match']
      if ((match && current.revision !== match) || (noneMatch === '*' && current.revision)) {
        throw new HttpError(412, 'Das Brand-Kit wurde inzwischen geändert.')
      }
      const content = `${JSON.stringify(kit, null, 2)}\n`
      const temporary = join(directory, `.${name}-${randomUUID()}.tmp`)
      try {
        await writeFile(temporary, content, { flag: 'wx' })
        await rename(temporary, file(name))
      } finally {
        await rm(temporary, { force: true })
      }
      const revision = revisionFor(content)
      ownWrites.set(name, revision)
      notify(name)
      return revision
    })
    queue = operation.then(() => undefined, () => undefined)
    return operation
  }

  async function handle(request: IncomingMessage, response: ServerResponse, path: string) {
    if (path === '') {
      if (request.method !== 'GET') return methodNotAllowed(response, 'GET')
      const files = await readdir(directory)
      return sendJson(response, 200, files.flatMap((entry) => {
        const name = entry.endsWith('.json') ? entry.slice(0, -5) : ''
        return isBrandKitName(name) ? [name] : []
      }).sort())
    }
    const [name, extra, rest] = path.split('/')
    if (!name || !isBrandKitName(name) || rest !== undefined) throw new HttpError(400, 'Ungültiger Brand-Kit-Name.')
    if (extra === 'tokens.css') {
      if (request.method !== 'GET') return methodNotAllowed(response, 'GET')
      const { kit } = await read(name)
      response.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8', 'Cache-Control': 'no-store' })
      return response.end(brandTokensCss(kit))
    }
    if (extra === 'brief.md') {
      if (request.method !== 'GET') return methodNotAllowed(response, 'GET')
      const { kit } = await read(name)
      response.writeHead(200, { 'Content-Type': 'text/markdown; charset=utf-8', 'Cache-Control': 'no-store' })
      return response.end(brandBriefMarkdown(kit))
    }
    if (extra === 'export') {
      if (request.method !== 'POST') return methodNotAllowed(response, 'POST')
      if (!paths) throw new HttpError(500, 'Export-Pfade fehlen.')
      let target: string | undefined
      if (request.headers['content-type']?.split(';')[0].trim() === 'application/json') {
        try {
          const body = JSON.parse((await readBytes(request, 64 * 1024)).toString('utf8'))
          if (body && typeof body.target === 'string' && body.target.trim()) target = body.target.trim()
        } catch {
          throw new HttpError(400, 'Ungültige Export-Parameter.')
        }
      }
      const { kit } = await read(name)
      return sendJson(response, 200, await exportBrandBundle(name, kit, paths.assetsDir, paths.exportsDir, target))
    }
    if (extra !== undefined) throw new HttpError(404, 'Unbekannte Brand-Kit-Ressource.')
    if (request.method === 'GET') {
      const { kit, revision } = await read(name)
      if (revision) response.setHeader('ETag', revision)
      return sendJson(response, 200, kit)
    }
    if (request.method === 'PUT') {
      if (request.headers['content-type']?.split(';')[0].trim() !== 'application/json') {
        throw new HttpError(415, 'Erwartet application/json.')
      }
      let kit: BrandKit
      try {
        kit = parseBrandKit(JSON.parse((await readBytes(request, 1024 * 1024)).toString('utf8')))
      } catch (error) {
        throw new HttpError(400, error instanceof Error ? error.message : 'Ungültiges Brand-Kit.')
      }
      const revision = await write(name, kit, request)
      response.setHeader('ETag', revision)
      return sendJson(response, 200, kit)
    }
    methodNotAllowed(response, 'GET, PUT')
  }

  // External edits (agents writing the JSON file directly) reach open tabs as well.
  const timers = new Map<string, ReturnType<typeof setTimeout>>()
  const watcher = watch(directory, { persistent: false }, (_event, entry) => {
    const name = entry?.endsWith('.json') ? entry.slice(0, -5) : ''
    if (!isBrandKitName(name)) return
    clearTimeout(timers.get(name))
    timers.set(name, setTimeout(() => {
      timers.delete(name)
      void readFile(file(name), 'utf8').then((content) => {
        if (ownWrites.get(name) === revisionFor(content)) return
        ownWrites.set(name, revisionFor(content))
        notify(name)
      }, () => notify(name))
    }, 100))
  })
  watcher.on('error', () => {})

  return { handle, close: () => { watcher.close(); for (const timer of timers.values()) clearTimeout(timer) } }
}
