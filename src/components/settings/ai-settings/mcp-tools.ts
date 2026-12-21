import type { McpServerSnapshot } from '../../../types/assistant-mcp'

export function allowedToolCount(server: McpServerSnapshot): number {
  return server.tools.filter((tool) => tool.enabled).length
}
