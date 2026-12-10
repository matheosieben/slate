/** Slate's chat panel talks to T3 Code threads through the local `t3` CLI (see server/chat.ts). */

/** Every chat request carries this header; with the origin check it keeps other sites out. */
export const CHAT_HEADER = 'x-slate-chat'
export const MAX_CHAT_MESSAGE = 20_000
/** Prefix of the context lines Slate puts before a message; the panel folds them into a chip. */
export const CHAT_CONTEXT_MARK = '[Slate]'
/** Threads Slate starts carry this in front of their title, so they stand out in T3's thread list. */
export const THREAD_TITLE_MARK = '[Slate]'

export type ChatProject = { name: string; path: string }

export type ChatThread = {
  id: string
  title: string
  /** T3 status, e.g. running, completed, failed, interrupted. */
  status: string
  project: string
  /** Absolute workspace path of the T3 project this thread belongs to. */
  projectPath: string
  /** T3 provider instance, e.g. claudeAgent or codex. */
  provider: string
  model: string
  updatedAt: string
  /** Open questions or approvals the agent waits for (answer them in T3). */
  pending: number
  link: string
}

export type ChatMessage = { role: string; runId: string | null; text: string }

export type ChatThreadList = { available: boolean; error?: string; projects: ChatProject[]; threads: ChatThread[] }
export type ChatThreadDetail = { thread: ChatThread; messages: ChatMessage[] }
