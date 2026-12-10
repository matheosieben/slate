import { useCallback, useEffect, useState } from 'react'
import type { Editor } from 'tldraw'
import type { ChatProject, ChatThreadList } from '../../shared/chat'
import { chatApi } from './api'
import { errorText } from './thread'

/**
 * Shared client cache of T3 Code projects and threads, plus per-board T3 project linkage
 * (`documentSettings.meta.t3Project`). All agent cards, the chat panel and the design inspector
 * share one fetch so multiple cards on a board never spam `/api/chat/threads`.
 */

const CACHE_TTL_MS = 10_000
const META_KEY = 't3Project'

let current: ChatThreadList | null = null
let fetchedAt = 0
let inflight: Promise<ChatThreadList> | undefined
const listeners = new Set<(list: ChatThreadList) => void>()

function publish(list: ChatThreadList) {
  current = list
  fetchedAt = Date.now()
  for (const listener of listeners) listener(list)
}

export function loadChatList(fresh = false): Promise<ChatThreadList> {
  if (!fresh && current && Date.now() - fetchedAt < CACHE_TTL_MS) return Promise.resolve(current)
  if (fresh || !inflight) {
    const request = chatApi.threads(fresh)
      .catch((error): ChatThreadList => ({ available: false, error: errorText(error), projects: [], threads: [] }))
      .then((list) => {
        publish(list)
        if (inflight === request) inflight = undefined
        return list
      })
    inflight = request
  }
  return inflight
}

export function useChatList(enabled = true) {
  const [list, setList] = useState<ChatThreadList | null>(current)

  useEffect(() => {
    listeners.add(setList)
    if (current) setList(current)
    return () => { listeners.delete(setList) }
  }, [])

  useEffect(() => {
    if (!enabled) return
    void loadChatList(false)
  }, [enabled])

  const refresh = useCallback((fresh = false) => loadChatList(fresh), [])
  return {
    list,
    projects: list?.projects ?? [],
    threads: list?.threads ?? [],
    available: list?.available ?? true,
    refresh,
  }
}

export function boardProjectMeta(editor: Editor): string {
  const raw = editor.getDocumentSettings().meta[META_KEY]
  return typeof raw === 'string' ? raw.trim() : ''
}

export function setBoardProject(editor: Editor, path: string) {
  const meta = { ...editor.getDocumentSettings().meta }
  if (path.trim()) meta[META_KEY] = path.trim()
  else delete meta[META_KEY]
  editor.updateDocumentSettings({ meta })
}

export function matchProject(projects: ChatProject[], query: string): ChatProject | undefined {
  const trimmed = query.trim()
  if (!trimmed) return undefined
  const lower = trimmed.toLowerCase()
  return projects.find((entry) => entry.path === trimmed || entry.name.toLowerCase() === lower)
}

const stripTld = (name: string) => name.toLowerCase().replace(/\.(com|de|ai|io|dev|org|net)$/, '')

/**
 * Resolves the effective T3 project path for a board or card:
 * 1) explicit path/name (card override or board `meta.t3Project`)
 * 2) smart match by board name (e.g. board „acme“ → „acme.com“)
 * 3) first discovered T3 project (Slate).
 */
export function resolveProjectPath(board: string, projects: ChatProject[], ...explicit: (string | undefined)[]): string {
  for (const candidate of explicit) {
    if (!candidate?.trim()) continue
    const found = matchProject(projects, candidate)
    if (found) return found.path
    if (!projects.length && candidate.startsWith('/')) return candidate
  }
  const key = stripTld(board)
  const byBoard = projects.find((entry) => stripTld(entry.name) === key)
  return byBoard?.path ?? projects[0]?.path ?? ''
}

/** Puts the preferred project first while preserving the rest of the order. */
export function orderedProjects(projects: ChatProject[], preferredPath: string): ChatProject[] {
  if (!preferredPath) return projects
  const index = projects.findIndex((entry) => entry.path === preferredPath)
  if (index <= 0) return projects
  return [projects[index], ...projects.slice(0, index), ...projects.slice(index + 1)]
}
