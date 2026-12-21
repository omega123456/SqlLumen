export type McpAuthentication =
  | { kind: 'bearer' }
  | { kind: 'apiKey' }
  | { kind: 'oAuth'; issuer: string | null; clientId: string | null }

export interface McpDestination {
  name: string
  endpoint: string
  authentication: McpAuthentication
}

export type McpErrorCode =
  | 'invalidDestination'
  | 'storage'
  | 'authentication'
  | 'authorizationDenied'
  | 'invalidCallback'
  | 'invalidMetadata'
  | 'registrationUnavailable'
  | 'unavailable'
  | 'incompleteDiscovery'
  | 'invalidArguments'
  | 'invalidated'
  | 'timedOut'
  | 'unconfirmed'
  | 'sessionExpired'
  | 'remote'
  | 'cancelled'

export interface McpToolSummary {
  name: string
  description: string
  enabled: boolean
}

export interface McpServerSnapshot {
  id: string
  destination: McpDestination
  enabled: boolean
  hasCredential: boolean
  connected: boolean
  tools: McpToolSummary[]
  error: McpErrorCode | null
}

export interface ConfigureMcpServerRequest {
  serverId: string | null
  destination: McpDestination
}

export interface EnableMcpServerRequest {
  serverId: string
  enabled: boolean
}

export interface AuthenticateMcpServerRequest {
  serverId: string
  secret: string
}

export interface SelectMcpToolsRequest {
  serverId: string
  names: string[]
  enabled: boolean
}
