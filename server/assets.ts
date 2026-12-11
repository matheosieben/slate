import { randomUUID } from 'node:crypto'
import { constants, createReadStream } from 'node:fs'
import { mkdir, open, stat, writeFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { extname, join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { isBoardName } from '../shared/slate.ts'
import { assetDirectory, assetParts } from './assetPaths.ts'
import { thumbnail } from './thumbs.ts'
import { HttpError, isMissing, methodNotAllowed, readBytes, sendJson } from './http.ts'

const assetBodyLimit = 32 * 1024 * 1024
const fallbackMime = 'application/octet-stream'
const mimeTypes: Record<string, string> = {
  '.apng': 'image/apng',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.mov': 'video/quicktime',
  '.mp4': 'video/mp4',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webm': 'video/webm',
  '.webp': 'image/webp',
}

function safeFileName(header: string, mime: string | undefined) {
  let name = header
  try {
    name = decodeURIComponent(header)
  } catch {
    // Raw HTTP clients can send a literal percent sign.
  }
  name = name.normalize('NFKD').replace(/\p{M}/gu, '').split(/[\\/]/).at(-1) ?? ''
  const originalExtension = extname(name)
  const extension = originalExtension.toLowerCase().replace(/[^.a-z0-9]/g, '').slice(0, 12)
  const suppliedMime = mime?.split(';')[0].trim().toLowerCase()
  const knownExtension = Object.entries(mimeTypes).find(([, type]) => type.split(';')[0] === suppliedMime)?.[0]
  const suffix = mimeTypes[extension] ? extension : knownExtension ?? extension
  const stem = name.slice(0, name.length - originalExtension.length)
    .replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 100)
  return `${stem || 'asset'}${suffix}`
}

export function createAssets(directory: string) {
  async function upload(request: IncomingMessage, response: ServerResponse, board: string) {
    if (!isBoardName(board)) throw new HttpError(400, 'Invalid board name')
    if (request.method !== 'POST') return methodNotAllowed(response, 'POST')

    const header = request.headers['x-filename']
    if (typeof header !== 'string' || !header.trim()) {
      throw new HttpError(400, 'The x-filename header is required')
    }

    const bytes = await readBytes(request, assetBodyLimit)
    if (bytes.length === 0) throw new HttpError(400, 'The uploaded file is empty')

    const file = `${randomUUID()}-${safeFileName(header, request.headers['content-type'])}`
    const boardDirectory = join(directory, board)
    await mkdir(boardDirectory, { recursive: true })
    await writeFile(join(boardDirectory, file), bytes, { flag: 'wx' })
    sendJson(response, 201, { src: `/assets/${board}/${file}` })
  }

  async function serve(request: IncomingMessage, response: ServerResponse, path: string) {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return methodNotAllowed(response, 'GET, HEAD')
    }

    const { board, slug, file } = assetParts(path)
    const folder = await assetDirectory(directory, board, slug)
    const handle = await open(join(folder, file), constants.O_RDONLY | constants.O_NOFOLLOW)
      .catch((error: unknown) => {
        if (isMissing(error)) throw new HttpError(404, 'Asset does not exist')
        throw error
      })
    try {
      const info = await handle.stat()
      if (!info.isFile()) throw new HttpError(404, 'Asset does not exist')

      const isHtml = /\.html?$/i.test(file)
      // `?w=<px>`: the canvas asks for a downscaled copy when an image is shown smaller than its
      // native size (see `boardAssets`). Falls back to the original when none is needed.
      const width = Number(new URL(request.url ?? '/', 'http://slate').searchParams.get('w'))
      const thumb = width && !isHtml ? await thumbnail(join(folder, file), width, info.size, info.mtimeMs) : null
      const thumbInfo = thumb ? await stat(thumb).catch(() => null) : null
      const served = thumb && thumbInfo ? { path: thumb, size: thumbInfo.size } : undefined
      const etag = `W/"${info.size.toString(36)}-${Math.round(info.mtimeMs).toString(36)}${served ? `-w${width}` : ''}"`
      const headers = {
        'Content-Type': served
          ? (thumb!.endsWith('.png') ? 'image/png' : 'image/jpeg')
          : mimeTypes[extname(file).toLowerCase()] ?? fallbackMime,
        // HTML artefacts may run their own scripts, but always in an opaque origin.
        // Non-HTML media gets ACAO:* so sandboxed HTML canvas effects (origin: null) can read pixels safely.
        'Content-Security-Policy': isHtml ? 'sandbox allow-scripts' : 'sandbox',
        ...(isHtml ? {} : { 'Access-Control-Allow-Origin': '*' }),
        // Revalidate every time (files can be rewritten in place), but answer unchanged ones with
        // a bodiless 304 instead of streaming megabytes again.
        'Cache-Control': 'no-cache',
        ETag: etag,
        'Last-Modified': info.mtime.toUTCString(),
        'X-Content-Type-Options': 'nosniff',
      }
      if (request.headers['if-none-match'] === etag) {
        response.writeHead(304, headers)
        response.end()
        return
      }
      response.writeHead(200, { ...headers, 'Content-Length': served ? served.size : info.size })
      if (request.method === 'HEAD') response.end()
      else if (served) await pipeline(createReadStream(served.path), response)
      else await pipeline(handle.createReadStream({ autoClose: false }), response)
    } finally {
      await handle.close()
    }
  }

  return { upload, serve }
}
