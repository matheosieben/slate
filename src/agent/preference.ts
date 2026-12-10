import { agentChoice, type AgentChoice } from '../../shared/agents'

const KEY = 'slate:last-agent'

/** The model chosen last (agent card or new chat); new cards and chats start with it. */
export function preferredAgent(): AgentChoice {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return agentChoice(null)
    try { return agentChoice(JSON.parse(raw)) } catch { return agentChoice(raw) }
  } catch { return agentChoice(null) }
}

export function rememberAgent(choice: AgentChoice) {
  try { localStorage.setItem(KEY, JSON.stringify(choice)) } catch { /* Storage may be disabled. */ }
}
