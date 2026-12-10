import { useCallback, useEffect, useState } from 'react'
import { CHAT_CONTEXT_MARK, type ChatMessage, type ChatThreadDetail } from '../../shared/chat'
import { Icon } from '../ui/Icon'
import { chatApi } from './api'
import { Markdown } from './Markdown'

/**
 * Pieces shared by the chat panel and the agent card on the canvas: message rendering, status
 * labels and the polling of one T3 thread.
 */

export const STATUS: Record<string, string> = {
  running: 'Arbeitet …', completed: 'Bereit', failed: 'Fehlgeschlagen', interrupted: 'Unterbrochen', cancelled: 'Abgebrochen',
  idle: 'Bereit', ready: 'Bereit', waiting: 'Wartet', new: 'Neu', unknown: 'Status offen',
}

/** First context line of a briefing (older threads) and of every message from an agent card. */
export const BRIEFING_MARK = 'Briefing „Erst besprechen“'
export const AGENT_MARK = 'Agent-Karte'
export const AGENT_UPDATE_MARK = 'Kontext-Update:'
export const PANEL_UPDATE_MARK = 'Slate-Update:'

export const errorText = (error: unknown) => error instanceof Error ? error.message : String(error)

export function relative(iso: string) {
  const ms = Date.now() - Date.parse(iso)
  if (!Number.isFinite(ms)) return ''
  const minutes = Math.round(ms / 60_000)
  if (minutes < 1) return 'gerade eben'
  if (minutes < 60) return `vor ${minutes} Min.`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `vor ${hours} Std.`
  return new Date(iso).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' })
}

/** Splits the `[Slate]` context lines off a message sent from Slate. */
export function splitContext(text: string) {
  const lines = text.split('\n')
  let i = 0
  while (i < lines.length && lines[i].startsWith(CHAT_CONTEXT_MARK)) i++
  if (!i) return { context: '', body: text }
  return {
    context: lines.slice(0, i).map((line) => line.slice(CHAT_CONTEXT_MARK.length).trim()).join('\n'),
    body: lines.slice(i).join('\n').trim(),
  }
}

function contextLabel(context: string) {
  if (context.startsWith(AGENT_MARK) || context.startsWith('Claude-Karte')) {
    if (context.includes(AGENT_UPDATE_MARK)) return { icon: 'wire' as const, label: 'Kontext aktualisiert' }
    return { icon: 'wire' as const, label: 'Kontext der verbundenen Karten' }
  }
  if (context.includes(BRIEFING_MARK)) return { icon: 'sparkles' as const, label: 'Briefing einer Generator-Karte' }
  if (context.startsWith(PANEL_UPDATE_MARK)) return { icon: 'frame' as const, label: 'Slate-Kontext aktualisiert' }
  return { icon: 'frame' as const, label: 'Mit Slate-Kontext' }
}

export function ChatMessageView({ entry, grouped }: { entry: ChatMessage; grouped: boolean }) {
  if (entry.role === 'user') {
    const { context, body } = splitContext(entry.text)
    const chip = context ? contextLabel(context) : null
    return <div className="slate-chat-msg" data-role="user">
      {chip && <span className="slate-chat-context-chip" data-tooltip={context.slice(0, 1200)}>
        <Icon name={chip.icon} size={11} />{chip.label}
      </span>}
      <div className="slate-chat-bubble">{body}</div>
    </div>
  }
  return <div className="slate-chat-msg" data-role="assistant" data-grouped={grouped || undefined}>
    <div className="slate-chat-md"><Markdown source={entry.text} /></div>
  </div>
}

/** A message sent from Slate that the thread does not show yet. */
export type Outgoing = { thread: string; text: string; at: number; queued: boolean }

/**
 * Polls a T3 thread while `enabled`: every 2.5 s while the agent works or a sent message has not
 * arrived yet, otherwise every `idleMs`. `status` is the thread status known from elsewhere
 * (the thread list) until the first answer arrives.
 */
export function useThread(id: string | undefined, { enabled, count, status, idleMs = 8000 }: {
  enabled: boolean; count: number; status?: string; idleMs?: number
}) {
  const [detail, setDetail] = useState<ChatThreadDetail | null>(null)
  const [error, setError] = useState('')
  const [outbox, setOutbox] = useState<Outgoing[]>([])
  const [nonce, setNonce] = useState(0)
  const shown = detail && detail.thread.id === id ? detail : null
  const working = (shown?.thread.status ?? status) === 'running'
  const pending = outbox.filter((item) => item.thread === id)
  const fast = working || pending.length > 0

  useEffect(() => {
    if (!enabled || !id) return
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const tick = async () => {
      if (!document.hidden) {
        try {
          const next = await chatApi.thread(id, count)
          if (stopped) return
          setDetail(next)
          setError('')
          const arrived = (item: Outgoing) => next.messages.some((entry) =>
            entry.role === 'user' && splitContext(entry.text).body.trim() === item.text.trim())
          setOutbox((items) => items.filter((item) => Date.now() - item.at < 180_000 && (item.thread !== id || !arrived(item))))
        } catch (error) {
          if (!stopped) setError(errorText(error))
        }
      }
      if (!stopped) timer = setTimeout(tick, fast ? 2500 : idleMs)
    }
    void tick()
    return () => { stopped = true; clearTimeout(timer) }
  }, [enabled, id, count, fast, idleMs, nonce])

  const push = useCallback((item: Outgoing) => setOutbox((items) => [...items, item]), [])
  const refresh = useCallback(() => setNonce((value) => value + 1), [])
  return { detail: shown, working, pending, error, setError, push, refresh }
}

/** Messages of a thread plus the ones still on their way, grouped like in T3. */
export function ThreadLog({ messages, pending }: { messages: ChatMessage[]; pending: Outgoing[] }) {
  return <>
    {messages.map((entry, i) => <ChatMessageView key={`${i}:${entry.runId}`} entry={entry}
      grouped={i > 0 && messages[i - 1].role !== 'user' && messages[i - 1].runId === entry.runId} />)}
    {pending.map((item) => <div key={item.at} className="slate-chat-msg" data-role="user" data-pending>
      <div className="slate-chat-bubble">{item.text}</div>
      <small>{item.queued ? 'Wird nach dem aktuellen Schritt zugestellt' : 'Gesendet'}</small>
    </div>)}
  </>
}
