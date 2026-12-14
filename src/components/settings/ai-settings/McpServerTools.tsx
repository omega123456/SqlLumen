import type { McpServerSnapshot } from '../../../lib/ai-commands'
import {
  ASSISTANT_BAND,
  ASSISTANT_SETTING_HINT,
  ASSISTANT_SETTING_ROW,
  ASSISTANT_SUBTLE_TEXT,
} from '../../../lib/class-names-assistant'
import { Switch } from '../../common/Switch'

export interface ToolChange {
  name: string
  enabled: boolean
}

export interface McpServerToolsProps {
  server: McpServerSnapshot
  disabled: boolean
  onChange: (change: ToolChange) => void
}

export function McpServerTools({ server, disabled, onChange }: McpServerToolsProps) {
  const hasTools = server.tools.length > 0
  if (!hasTools) {
    return (
      <p className={ASSISTANT_SUBTLE_TEXT} data-testid="mcp-tools-empty">
        {server.connected
          ? 'This server has not listed any tools yet.'
          : 'Sign in and enable the server to list its tools.'}
      </p>
    )
  }
  return (
    <ul className={ASSISTANT_BAND} aria-label={`${server.destination.name} tools`}>
      {server.tools.map((tool) => (
        <li key={tool.name}>
          <label className={ASSISTANT_SETTING_ROW} data-testid="mcp-tool-row">
            <span className="min-w-0">
              {tool.name}
              <small className={ASSISTANT_SETTING_HINT}>{tool.description}</small>
            </span>
            <Switch
              checked={tool.enabled}
              disabled={disabled}
              aria-label={`Allow ${tool.name}`}
              onChange={(event) => onChange({ name: tool.name, enabled: event.target.checked })}
            />
          </label>
        </li>
      ))}
    </ul>
  )
}
