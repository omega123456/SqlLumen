import type { ReactNode } from 'react'
import type { McpServerSnapshot, SelectMcpToolRequest } from '../../../lib/ai-commands'
import { Switch } from '../../common/Switch'
import { SettingsRow } from '../SettingsRow'

interface McpRowProps {
  title: string
  description: string
  children: ReactNode
  testId?: string
}

export function McpRow({ title, description, children, testId }: McpRowProps) {
  return (
    <div data-testid={testId}>
      <SettingsRow title={title} description={description}>
        <div className="flex max-w-full flex-wrap items-center gap-2">{children}</div>
      </SettingsRow>
    </div>
  )
}

interface McpServerToolsProps {
  server: McpServerSnapshot
  onChange: (change: SelectMcpToolRequest) => void
}

export function McpServerTools({ server, onChange }: McpServerToolsProps) {
  const awaitingDiscovery = !server.tools.length && !server.connected
  if (awaitingDiscovery) return null
  if (!server.tools.length) {
    return (
      <p
        className="py-3 pr-4 pl-13 text-caption text-light-on-surface-variant dark:text-dark-on-surface-variant"
        data-testid="mcp-tools-empty"
      >
        This server has not listed any tools yet.
      </p>
    )
  }
  return (
    <div role="group" aria-label={`${server.destination.name} tools`}>
      {server.tools.map((tool) => (
        <McpRow
          key={tool.name}
          title={tool.name}
          description={
            server.enabled ? tool.description : 'Enable this server to change tool access.'
          }
          testId="mcp-tool-row"
        >
          <Switch
            checked={tool.enabled}
            disabled={!server.enabled}
            aria-label={`Allow ${tool.name}`}
            onChange={(event) =>
              onChange({ serverId: server.id, name: tool.name, enabled: event.target.checked })
            }
          />
        </McpRow>
      ))}
    </div>
  )
}
