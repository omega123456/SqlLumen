import type { McpServerSnapshot } from '../../../../lib/ai-commands'
import { makeMcpServerSnapshot } from '../../../helpers/ai-test-utils'

export const OAUTH_SERVER: McpServerSnapshot = makeMcpServerSnapshot({
  id: '00000000-0000-4000-8000-000000000001',
  destination: {
    name: 'Operations handbook',
    endpoint: 'https://docs.example.org/mcp',
    authentication: { kind: 'oAuth', issuer: null, clientId: null },
  },
  enabled: false,
  hasCredential: false,
  connected: false,
  tools: [],
  error: null,
})

export const CONNECTED_OAUTH_SERVER: McpServerSnapshot = {
  ...OAUTH_SERVER,
  enabled: true,
  hasCredential: true,
  connected: true,
  tools: [
    { name: 'search_documents', description: 'Search handbook pages', enabled: true },
    { name: 'create_note', description: 'Add a note', enabled: false },
  ],
}

export const FAILED_SIGN_IN_SERVER: McpServerSnapshot = {
  ...OAUTH_SERVER,
  error: 'authorizationDenied',
}

export const BEARER_SERVER: McpServerSnapshot = makeMcpServerSnapshot({
  id: '00000000-0000-4000-8000-000000000002',
  destination: {
    name: 'Incident runbooks',
    endpoint: 'https://runbooks.example.org/mcp',
    authentication: { kind: 'bearer' },
  },
  enabled: false,
  hasCredential: false,
  connected: false,
  tools: [],
  error: null,
})

export const NEW_SERVER_DESTINATION = {
  name: 'Incident runbooks',
  endpoint: 'https://runbooks.example.org/mcp',
  authentication: { kind: 'bearer' as const },
}

export const PREREGISTERED_OAUTH_DESTINATION = {
  name: 'Forge gateway',
  endpoint: 'https://gateway.example.org/mcp',
  authentication: { kind: 'oAuth' as const, issuer: null, clientId: 'gateway-client' },
}
