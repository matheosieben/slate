import { CLIPBOARD_HEADER, type ClipboardImport, type ClipboardState } from '../../shared/clipboard'
import type { InspirationImage, InspirationSourceState, InspirationSyncResult, PinterestDiscovery } from '../../shared/inspiration'

async function call<T>(url: string, init: RequestInit = {}, slateOnly = false): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: { ...(slateOnly ? { [CLIPBOARD_HEADER]: '1' } : {}), ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body.error ?? `Fehler ${response.status}`)
  return body as T
}

/** Clipboard history (server/clipboard.ts) and downloaded Pinterest pins (server/inspiration.ts). */
export const libraryApi = {
  clipboard: () => call<ClipboardState>('/api/clipboard', {}, true),
  setWatching: (enabled: boolean) => call<ClipboardState>('/api/clipboard', { method: 'PATCH', body: JSON.stringify({ enabled }) }, true),
  clear: () => call<ClipboardState>('/api/clipboard', { method: 'DELETE' }, true),
  remove: (id: string) => call<{ removed: string }>(`/api/clipboard/${encodeURIComponent(id)}`, { method: 'DELETE' }, true),
  importClip: (id: string, board: string) =>
    call<ClipboardImport>(`/api/clipboard/${encodeURIComponent(id)}/import`, { method: 'POST', body: JSON.stringify({ board }) }, true),
  pins: () => call<InspirationImage[]>('/api/inspiration/images'),
  sources: () => call<InspirationSourceState[]>('/api/inspiration'),
  connect: (url: string, board: string) => call<InspirationSourceState & { result?: InspirationSyncResult }>(
    '/api/inspiration/sources', { method: 'POST', body: JSON.stringify({ url, board }) },
  ),
  /** `url` relinks the source to another board address (renamed board); `enabled: false` pauses it. */
  updateSource: (id: string, patch: { url?: string; enabled?: boolean }) => call<InspirationSourceState & { result?: InspirationSyncResult }>(
    `/api/inspiration/sources/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) },
  ),
  removeSource: (id: string) => call<{ removed: string }>(`/api/inspiration/sources/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  sync: (id?: string) => call<(InspirationSyncResult & { id: string })[]>(
    `/api/inspiration/sync${id ? `/${encodeURIComponent(id)}` : ''}`, { method: 'POST' },
  ),
  discover: (user: string) => call<PinterestDiscovery>(`/api/inspiration/discover?user=${encodeURIComponent(user)}`),
}
