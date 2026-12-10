import type { AgentChoice } from '../../shared/agents'
import { CHAT_HEADER, type ChatThreadDetail, type ChatThreadList } from '../../shared/chat'

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`/api/chat${path}`, {
    ...init,
    headers: { [CHAT_HEADER]: '1', ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body.error ?? `Chat-Fehler (${response.status})`)
  return body as T
}

export const chatApi = {
  threads: (fresh = false) => call<ChatThreadList>(`/threads${fresh ? '?fresh=1' : ''}`),
  thread: (id: string, messages: number) => call<ChatThreadDetail>(`/threads/${encodeURIComponent(id)}?messages=${messages}`),
  send: (id: string, text: string, context: string, { initial = false } = {}) =>
    call<{ ok: true }>(`/threads/${encodeURIComponent(id)}/messages`, { method: 'POST', body: JSON.stringify({ text, context, initial }) }),
  /** `project` '' = Slate; `title` defaults to the message's first line; the server puts „[Slate]“ in front. */
  start: (project: string, text: string, context: string, agent: AgentChoice, title?: string) =>
    call<{ id: string }>('/threads', { method: 'POST', body: JSON.stringify({ project, text, context, agent, title }) }),
}
