import { BOARD_ADMIN_HEADER, type BoardAdminState, type BoardDeleted, type BoardInfo } from '../../shared/boards'

async function call<T>(action: string, body?: Record<string, unknown>): Promise<T> {
  const response = await fetch(`/api/board-admin${action ? `/${action}` : ''}`, {
    method: body ? 'POST' : 'GET',
    headers: { [BOARD_ADMIN_HEADER]: '1', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  const result = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(result.error ?? `Board-Verwaltung: Fehler ${response.status}`)
  return result as T
}

/** Board management (server/boardAdmin.ts). */
export const boardAdmin = {
  state: () => call<BoardAdminState>(''),
  rename: (from: string, to: string) => call<BoardInfo>('rename', { from, to }),
  duplicate: (from: string, to: string) => call<BoardInfo>('duplicate', { from, to }),
  remove: (name: string) => call<BoardDeleted>('delete', { name }),
  restore: (id: string, as?: string) => call<BoardInfo>('restore', { id, ...(as ? { as } : {}) }),
  purge: (id: string | 'all') => call<{ purged: number }>('purge', { id }),
}
