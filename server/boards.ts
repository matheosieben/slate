import { createHash, randomUUID } from 'node:crypto'
import { readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import { isBoardName } from '../shared/slate.ts'
import { HttpError, isMissing, isObject, methodNotAllowed, readBytes, sendJson } from './http.ts'

const boardBodyLimit = 16 * 1024 * 1024
const documentTypes = new Set(['document', 'page', 'shape', 'binding', 'asset', 'user'])
const inlineMedia = /data:(?:image|video)\/[a-z\d.+-]+(?:;[^,\s]*)?,/i

export function boardFileName(name: string) {
  return `${name}.json`
}

export function boardFromFile(file: string) {
  const name = file.slice(0, -5)
  return file.endsWith('.json') && isBoardName(name) ? name : undefined
}

function revisionFor(content: string) {
  return `"${createHash('sha256').update(content).digest('hex')}"`
}

function validateDocument(document: unknown) {
  if (
    !isObject(document) ||
    !isObject(document.store) ||
    !isObject(document.schema) ||
    typeof document.schema.schemaVersion !== 'number'
  ) {
    throw new HttpError(400, 'Expected a tldraw document snapshot')
  }

  const { store, schema } = document
  for (const [id, record] of Object.entries(store)) {
    if (
      !isObject(record) ||
      record.id !== id ||
      typeof record.typeName !== 'string' ||
      !documentTypes.has(record.typeName)
    ) {
      throw new HttpError(400, 'The snapshot must contain document records only')
    }
  }

  const values: unknown[] = [store, schema]
  while (values.length > 0) {
    const value = values.pop()
    if (typeof value === 'string' && inlineMedia.test(value)) {
      throw new HttpError(400, 'Upload images and videos as assets before saving the board')
    }
    if (Array.isArray(value) || isObject(value)) {
      for (const entry of Object.values(value)) values.push(entry)
    }
  }

  return { store, schema }
}

export function createBoards(directory: string) {
  const lastServerWrites = new Map<string, string>()
  const pendingWrites = new Map<string, Promise<string>>()

  async function read(name: string) {
    try {
      const content = await readFile(join(directory, boardFileName(name)), 'utf8')
      return { content, revision: revisionFor(content) }
    } catch (error) {
      if (!isMissing(error)) throw error
      return null
    }
  }

  async function write(name: string, content: string, request: IncomingMessage) {
    const previous = pendingWrites.get(name)
    const operation = (async () => {
      await previous?.catch(() => undefined)
      const revision = revisionFor(content)
      const destination = join(directory, boardFileName(name))
      const temporary = join(directory, `.${name}-${randomUUID()}.tmp`)
      try {
        await writeFile(temporary, content, { flag: 'wx' })
        const match = request.headers['if-match']
        const noneMatch = request.headers['if-none-match']
        if (match || noneMatch === '*') {
          const current = await read(name)
          if ((match && current?.revision !== match) || (noneMatch === '*' && current)) {
            throw new HttpError(412, 'The board changed on disk')
          }
        }
        await rename(temporary, destination)
        lastServerWrites.set(name, revision)
        return revision
      } finally {
        await rm(temporary, { force: true })
      }
    })()

    pendingWrites.set(name, operation)
    try {
      return await operation
    } finally {
      if (pendingWrites.get(name) === operation) pendingWrites.delete(name)
    }
  }

  /**
   * Runs `operation` (board management: rename, delete …) once no write to these boards is in
   * flight; writes that arrive meanwhile wait for it and then meet the new state on disk.
   */
  async function exclusive<T>(names: string[], operation: () => Promise<T>): Promise<T> {
    const previous = names.map((name) => pendingWrites.get(name))
    const run = (async () => {
      await Promise.all(previous.map((pending) => pending?.catch(() => undefined)))
      return operation()
    })()
    const marker = run.then(() => '', () => '')
    for (const name of names) pendingWrites.set(name, marker)
    try {
      return await run
    } finally {
      for (const name of names) if (pendingWrites.get(name) === marker) pendingWrites.delete(name)
      for (const name of names) lastServerWrites.delete(name)
    }
  }

  async function externalRevision(name: string): Promise<string | null | undefined> {
    await pendingWrites.get(name)?.catch(() => undefined)
    const revision = (await read(name))?.revision ?? null
    if (revision === lastServerWrites.get(name)) return undefined
    lastServerWrites.delete(name)
    return revision
  }

  async function handle(request: IncomingMessage, response: ServerResponse, path: string) {
    if (path === '/api/boards') {
      if (request.method !== 'GET') return methodNotAllowed(response, 'GET')
      const files = await readdir(directory, { withFileTypes: true })
      const names = files.flatMap((file) => {
        const name = file.isFile() && boardFromFile(file.name)
        return name ? [name] : []
      })
      return sendJson(response, 200, names.sort())
    }

    const name = path.slice('/api/boards/'.length)
    if (!isBoardName(name)) throw new HttpError(400, 'Invalid board name')

    if (request.method === 'GET') {
      const board = await read(name)
      if (!board) throw new HttpError(404, 'Board does not exist')
      let document: unknown
      try {
        document = JSON.parse(board.content)
      } catch {
        throw new HttpError(422, 'Invalid board JSON on disk')
      }
      response.setHeader('ETag', board.revision)
      return sendJson(response, 200, document)
    }

    if (request.method === 'PUT') {
      const bytes = await readBytes(request, boardBodyLimit)
      let body: unknown
      try {
        body = JSON.parse(bytes.toString('utf8'))
      } catch {
        throw new HttpError(400, 'Invalid JSON body')
      }
      if (!isObject(body) || typeof body.clientId !== 'string' || !body.clientId.trim()) {
        throw new HttpError(400, 'Expected a document and a clientId')
      }
      const document = validateDocument(body.document)
      const revision = await write(name, `${JSON.stringify(document, null, 2)}\n`, request)
      response.setHeader('ETag', revision)
      response.writeHead(204).end()
      return
    }

    methodNotAllowed(response, 'GET, PUT')
  }

  return { handle, externalRevision, exclusive }
}
