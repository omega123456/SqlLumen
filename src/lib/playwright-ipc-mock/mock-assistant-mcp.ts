import type {
  AuthenticateMcpServerRequest,
  ConfigureMcpServerRequest,
  EnableMcpServerRequest,
  McpServerSnapshot,
  SelectMcpToolsRequest,
} from '../ai-commands'
import { getStaticFixture } from '../../tests/playwright-fixtures'
import { readMockWindowFlag } from './mock-session-state'

const MOCK_SERVER_ID_PREFIX = '00000000-0000-4000-8000-'
const MOCK_SERVER_ID_DIGITS = 12

let mockServers: McpServerSnapshot[] | null = null
let configuredCount = 0

function servers(): McpServerSnapshot[] {
  mockServers ??= structuredClone(getStaticFixture('aiChat').mcpServers)
  return mockServers
}

function updateServer(serverId: string, change: Partial<McpServerSnapshot>): McpServerSnapshot[] {
  mockServers = servers().map((server) =>
    server.id === serverId ? { ...server, ...change } : server
  )
  return mockServers
}

function serverById(serverId: string): McpServerSnapshot {
  const server = servers().find((candidate) => candidate.id === serverId)
  if (!server) throw new Error('The MCP tool or its permissions changed. Search again.')
  return server
}

export function mockMcpServers(): McpServerSnapshot[] {
  return servers()
}

export function mockConfigureMcpServer(request: ConfigureMcpServerRequest): McpServerSnapshot[] {
  if (request.serverId) {
    return updateServer(request.serverId, { destination: request.destination })
  }
  configuredCount += 1
  const serverId = `${MOCK_SERVER_ID_PREFIX}${String(configuredCount + 1).padStart(MOCK_SERVER_ID_DIGITS, '0')}`
  mockServers = [
    ...servers(),
    {
      id: serverId,
      destination: request.destination,
      enabled: false,
      hasCredential: false,
      connected: false,
      tools: [],
      error: null,
    },
  ]
  return mockServers
}

export function mockRemoveMcpServer(serverId: string): McpServerSnapshot[] {
  mockServers = servers().filter((server) => server.id !== serverId)
  return mockServers
}

export function mockEnableMcpServer(request: EnableMcpServerRequest): McpServerSnapshot[] {
  const server = serverById(request.serverId)
  return updateServer(request.serverId, {
    enabled: request.enabled,
    connected: request.enabled && server.hasCredential,
  })
}

export function mockAuthenticateMcpServer(
  request: AuthenticateMcpServerRequest
): McpServerSnapshot[] {
  serverById(request.serverId)
  return updateServer(request.serverId, { hasCredential: true, error: null })
}

export function mockSignInMcpServer(serverId: string): McpServerSnapshot[] {
  serverById(serverId)
  if (readMockWindowFlag('__mockMcpSignInFails__')) {
    updateServer(serverId, { hasCredential: false, connected: false, error: 'authorizationDenied' })
    throw new Error(getStaticFixture('aiChat').signInError)
  }
  const server = serverById(serverId)
  return updateServer(serverId, { hasCredential: true, connected: server.enabled, error: null })
}

export function mockSignOutMcpServer(serverId: string): McpServerSnapshot[] {
  return updateServer(serverId, { hasCredential: false, connected: false })
}

export function mockSelectMcpTools(request: SelectMcpToolsRequest): McpServerSnapshot[] {
  const server = serverById(request.serverId)
  const knownNames = new Set(server.tools.map((tool) => tool.name))
  const allKnown = request.names.every((name) => knownNames.has(name))
  if (!allKnown) throw new Error('The MCP tool or its permissions changed. Search again.')
  const selectedNames = new Set(request.names)
  const tools = server.tools.map((tool) =>
    selectedNames.has(tool.name) ? { ...tool, enabled: request.enabled } : tool
  )
  return updateServer(request.serverId, { tools: tools })
}

export function resetMockMcp(): void {
  mockServers = null
  configuredCount = 0
}
