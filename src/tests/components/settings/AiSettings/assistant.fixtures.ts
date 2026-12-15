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

export const NEW_SERVER_DESTINATION = BEARER_SERVER.destination

export const PREREGISTERED_OAUTH_DESTINATION = {
  name: 'Forge gateway',
  endpoint: 'https://gateway.example.org/mcp',
  authentication: { kind: 'oAuth' as const, issuer: null, clientId: 'gateway-client' },
}

export const MCP_TEXT = {
  server: /Operations handbook/,
  enable: 'Enable Operations handbook',
  trust: 'Trust Operations handbook?',
  confirm: 'Enable server',
  allowSearch: 'Allow search_documents',
  connected: 'Connected · 1 of 2 tools on',
  toolsOff: 'Connected · 0 of 2 tools on',
  refresh: 'Refresh tools',
  signIn: 'Sign in with browser',
  denied: 'The MCP authorization request was denied.',
  deniedHint: 'Sign-in was denied. Try signing in again.',
  dismiss: 'Dismiss',
  empty: 'No servers added yet.',
  add: 'Add server',
  addDialog: 'Add MCP server',
  edit: 'Edit…',
  editDialog: 'Edit Operations handbook',
  save: 'Save',
  name: 'Name',
  endpoint: 'HTTPS endpoint',
  authentication: 'Authentication',
  bearer: 'Bearer token',
  secret: 'secret-token-value',
  saveSecret: 'Save bearer token',
  signOut: 'Sign out',
  remove: 'Remove',
  options: /Sign-in options/,
  automatic: 'Automatic',
  custom: 'Custom',
  client: 'Client ID',
  issuer: 'Authorization server',
  blank: '   ',
  registrationError:
    'The MCP sign-in server refused automatic client registration. Add a client ID.',
  needsClient: 'Needs a client ID',
  warning: 'Sign-in needs a client ID',
  addClient: 'Add client ID',
  invalid: 'MCP requires a trusted HTTPS destination without credentials, query or fragment.',
  editNote: 'Changing the endpoint or sign-in turns the server off and signs you out.',
}

export const ALL_TOOLS_OFF: McpServerSnapshot = {
  ...CONNECTED_OAUTH_SERVER,
  tools: CONNECTED_OAUTH_SERVER.tools.map((tool) => ({ ...tool, enabled: false })),
}

export const SIGNED_IN_BEARER = { ...BEARER_SERVER, hasCredential: true }
export const REGISTRATION_FAILED: McpServerSnapshot = {
  ...OAUTH_SERVER,
  error: 'registrationUnavailable',
}
export const EDITED_SERVER = {
  ...OAUTH_SERVER,
  destination: {
    ...OAUTH_SERVER.destination,
    authentication: {
      ...PREREGISTERED_OAUTH_DESTINATION.authentication,
      issuer: 'https://auth.example.org',
    },
  },
}

export const MCP_REQUESTS = {
  enable: [{ serverId: OAUTH_SERVER.id, enabled: true }],
  select: [{ serverId: OAUTH_SERVER.id, name: 'search_documents', enabled: false }],
  oauth: [{ serverId: OAUTH_SERVER.id }],
  bearer: [{ serverId: BEARER_SERVER.id }],
  addBearer: [{ serverId: null, destination: NEW_SERVER_DESTINATION }],
  authenticate: [{ serverId: BEARER_SERVER.id, secret: MCP_TEXT.secret }],
  addOAuth: [{ serverId: null, destination: PREREGISTERED_OAUTH_DESTINATION }],
  edit: [{ serverId: OAUTH_SERVER.id, destination: EDITED_SERVER.destination }],
}
