import {
  AGENT_MODELS, AGENT_PROVIDERS, agentEfforts, agentModel, clampAgentEffort,
  type AgentChoice, type AgentEffort, type AgentProvider,
} from '../../shared/agents'
import { Icon } from '../ui/Icon'

const PROVIDERS = Object.keys(AGENT_PROVIDERS) as AgentProvider[]

/** Model and reasoning effort for a new T3 thread – grouped like T3's own model picker. */
export function AgentPicker({ value, onChange, disabled, compact }: {
  value: AgentChoice; onChange: (choice: AgentChoice) => void; disabled?: boolean; compact?: boolean
}) {
  const model = agentModel(value.model)
  const efforts = agentEfforts(model?.provider)
  const effort = model ? clampAgentEffort(model.provider, value.effort) : value.effort
  return <div className="agent-picker" data-compact={compact || undefined}>
    <label className="pipeline-select agent-picker-model" data-tooltip="Modell für den neuen Thread">
      <select value={value.model} disabled={disabled} aria-label="Modell"
        onChange={(event) => {
          const next = agentModel(event.target.value)
          onChange({ ...value, model: event.target.value, effort: next ? clampAgentEffort(next.provider, value.effort) : value.effort })
        }}>
        {PROVIDERS.map((provider) => <optgroup key={provider} label={AGENT_PROVIDERS[provider].label}>
          {AGENT_MODELS.filter((entry) => entry.provider === provider).map((entry) =>
            <option key={entry.id} value={entry.id}>{compact ? entry.label.replace(/^Claude /, '') : entry.label}</option>)}
        </optgroup>)}
      </select>
      <Icon name="chevron" size={12} className="pipeline-select-chevron" />
    </label>
    <label className="pipeline-select agent-picker-effort" data-tooltip={`Denkaufwand${model ? ` (${AGENT_PROVIDERS[model.provider].label})` : ''}`}>
      <select value={effort} disabled={disabled} aria-label="Denkaufwand"
        onChange={(event) => onChange({ ...value, effort: event.target.value as AgentEffort })}>
        {efforts.map((entry) => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
      </select>
      <Icon name="chevron" size={12} className="pipeline-select-chevron" />
    </label>
  </div>
}
