import { randomUUID } from 'node:crypto'
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import { isBoardName } from '../shared/slate.ts'
import { HttpError, methodNotAllowed, readBytes, sendJson } from './http.ts'

const FILE_PATTERN = /^[\p{L}\p{N}_-]{1,64}@[123]x\.(png|svg)$/u
const MAX_EXPORT_BYTES = 64 * 1024 * 1024

export function createExports(directory: string) {
  return async (request: IncomingMessage, response: ServerResponse, path: string) => {
    if (request.method !== 'POST') return methodNotAllowed(response, 'POST')
    const parts = path.split('/')
    const [board, filename] = parts
    if (parts.length !== 2 || !isBoardName(board)) throw new HttpError(400, 'Invalid board or export filename')
    let name: string
    try {
      name = decodeURIComponent(filename)
    } catch {
      throw new HttpError(400, 'Invalid export filename')
    }
    const match = FILE_PATTERN.exec(name)
    if (!match) throw new HttpError(400, 'Invalid export filename')
    const mime = match[1] === 'svg' ? 'image/svg+xml' : 'image/png'
    if (request.headers['content-type'] !== mime) throw new HttpError(415, 'Invalid export type')
    const bytes = await readBytes(request, MAX_EXPORT_BYTES)
    if (!bytes.length) throw new HttpError(400, 'Empty export')
    const folder = join(directory, board)
    await mkdir(folder, { recursive: true })
    const staging = join(folder, `.${randomUUID()}.tmp`)
    try {
      await writeFile(staging, bytes, { flag: 'wx' })
      await rename(staging, join(folder, name))
    } finally {
      await rm(staging, { force: true })
    }
    sendJson(response, 201, { path: `exports/${board}/${name}` })
  }
}
