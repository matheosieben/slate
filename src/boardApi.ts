import type { TLStoreSnapshot } from 'tldraw'

const clientId = crypto.randomUUID()

export async function listBoards(signal: AbortSignal): Promise<string[]> {
  const response = await fetch('/api/boards', { signal })
  if (!response.ok) throw new Error('Boards konnten nicht geladen werden.')
  return response.json()
}

export async function readBoard(name: string, signal: AbortSignal) {
  const response = await fetch(`/api/boards/${name}`, { signal })
  if (response.status === 404) return null
  if (!response.ok) throw new Error(`Board konnte nicht geladen werden (${response.status}).`)
  const document: TLStoreSnapshot = await response.json()
  return { document, revision: response.headers.get('ETag') }
}

export function putBoard(
  name: string,
  document: TLStoreSnapshot,
  revision: string | null,
  keepalive = false,
) {
  const body = JSON.stringify({ document, clientId })
  return fetch(`/api/boards/${name}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      ...(revision === null ? { 'If-None-Match': '*' } : { 'If-Match': revision }),
    },
    body,
    keepalive: keepalive && new Blob([body]).size < 60 * 1024,
  })
}
