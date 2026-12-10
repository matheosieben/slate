import type { IncomingMessage, ServerResponse } from 'node:http'

export class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message)
  }
}

export function sendJson(response: ServerResponse, status: number, body: unknown) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  response.end(JSON.stringify(body))
}

export function methodNotAllowed(response: ServerResponse, allowed: string) {
  response.setHeader('Allow', allowed)
  sendJson(response, 405, { error: 'Method not allowed' })
}

export async function readBytes(request: IncomingMessage, limit: number) {
  const chunks: Buffer[] = []
  let length = 0

  for await (const chunk of request.iterator({ destroyOnReturn: false }) as AsyncIterable<Buffer>) {
    length += chunk.length
    if (length > limit) {
      request.resume()
      throw new HttpError(413, 'Request body is too large')
    }
    chunks.push(chunk)
  }

  return Buffer.concat(chunks, length)
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function isMissing(error: unknown) {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT'
}

/**
 * Requests that must come from Slate itself: the custom header forces a CORS preflight (which
 * Slate never answers) and a foreign Origin is refused.
 */
export function guardSlateRequest(request: IncomingMessage, header: string, message: string) {
  if (request.headers[header] !== '1') throw new HttpError(403, message)
  const origin = request.headers.origin
  if (!origin) return
  let url: URL
  try {
    url = new URL(origin)
  } catch {
    throw new HttpError(403, 'Ungültige Herkunft.')
  }
  const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
  if (!loopback || url.host !== request.headers.host) throw new HttpError(403, message)
}
