import type {
  AccessDefaults,
  ActivitySnapshot,
  ApprovalDecisionInput,
  AssistantEvent,
  AuthenticateMcpServerRequest,
  ChatAccessRequest,
  ChatAccessSnapshot,
  ChatKey,
  ConfigureMcpServerRequest,
  CreateChatRequest,
  EnableMcpServerRequest,
  McpServerSnapshot,
  SelectMcpToolsRequest,
  SendTurnRequest,
  SentTurn,
  SessionSnapshot,
} from '../../lib/ai-commands'
import { EMPTY_CHAT_CONTEXT } from '../../lib/ai-commands'

export const OLLAMA_ENDPOINT = 'http://localhost:11434/v1'
export const UNREACHABLE_ENDPOINT = 'http://localhost:9999/v1'
export const SERVER_ID = '00000000-0000-4000-8000-000000000001'

export const SAMPLE_MODELS = [
  { id: 'codellama', name: null, category: 'chat' },
  { id: 'deepseek-coder', name: null, category: 'chat' },
]

export const SAMPLE_ACCESS_SNAPSHOT: ChatAccessSnapshot = {
  overrides: { allowSelect: 'on', requireApproval: 'inherit' },
  defaults: { allowSelect: false, requireApproval: true },
  effective: { schemaInspection: true, allowSelect: true, requireApproval: true },
  revision: { global: 1, chat: 2 },
}

export const SAMPLE_SESSION_SNAPSHOT: SessionSnapshot = {
  session: 'session-1',
  info: { connectionId: 'conn-1', profileId: 'profile-1', label: 'Commerce' },
  lastSequence: 3,
  chats: [
    {
      chat: 'chat-1',
      title: 'Failed deliveries',
      createdAt: '2026-12-14T10:00:00.000000+00:00',
      access: SAMPLE_ACCESS_SNAPSHOT,
      activeTurn: null,
      attachment: null,
      transcript: { exchanges: [] },
      summary: null,
      context: EMPTY_CHAT_CONTEXT,
      results: [],
    },
  ],
  pendingApprovals: [],
  operations: [],
}

export const SAMPLE_CHAT_KEY: ChatKey = { session: 'session-1', chat: 'chat-1' }

export const SAMPLE_CREATE_CHAT_REQUEST: CreateChatRequest = {
  session: 'session-1',
  title: 'Order volume',
}

export const SAMPLE_SEND_TURN_REQUEST: SendTurnRequest = {
  session: 'session-1',
  chat: 'chat-1',
  question: 'Count failed deliveries',
  attachment: { tabId: 'tab-1', sql: 'SELECT * FROM deliveries' },
  skill: null,
}

export const SAMPLE_SENT_TURN: SentTurn = {
  turn: 'turn-1',
  snapshot: SAMPLE_SESSION_SNAPSHOT,
}

export const SAMPLE_CHAT_ACCESS_REQUEST: ChatAccessRequest = {
  session: 'session-1',
  chat: 'chat-1',
  overrides: { allowSelect: 'on', requireApproval: 'inherit' },
}

export const SAMPLE_APPROVAL_DECISION: ApprovalDecisionInput = {
  approvalId: 'approval-1',
  session: 'session-1',
  chat: 'chat-1',
  fingerprint: 'fp-1',
  decision: 'approve',
}

export const SAMPLE_ACCESS_DEFAULTS: AccessDefaults = {
  allowSelect: true,
  requireApproval: true,
}

export const SAMPLE_ACTIVITY_SNAPSHOT: ActivitySnapshot = {
  lastSequence: 4,
  sessions: [
    {
      session: 'session-1',
      info: { connectionId: 'conn-1', profileId: 'profile-1', label: 'Commerce' },
      chats: [{ chat: 'chat-1', title: 'Failed deliveries', activeTurn: 'turn-1' }],
    },
  ],
  pendingApprovals: [],
  operations: [],
}

export const SAMPLE_MCP_SERVER: McpServerSnapshot = {
  id: SERVER_ID,
  destination: {
    name: 'Operations handbook',
    endpoint: 'https://docs.example.org/mcp',
    authentication: { kind: 'oAuth', issuer: null, clientId: null },
  },
  enabled: true,
  hasCredential: true,
  connected: true,
  tools: [{ name: 'read_document', description: 'Read handbook', enabled: true }],
  error: null,
}

export const SAMPLE_CONFIGURE_MCP_REQUEST: ConfigureMcpServerRequest = {
  serverId: null,
  destination: SAMPLE_MCP_SERVER.destination,
}

export const SAMPLE_ENABLE_MCP_REQUEST: EnableMcpServerRequest = {
  serverId: SERVER_ID,
  enabled: true,
}

export const SAMPLE_AUTHENTICATE_MCP_REQUEST: AuthenticateMcpServerRequest = {
  serverId: SERVER_ID,
  secret: 'token-value',
}

export const SAMPLE_SELECT_MCP_TOOLS_REQUEST: SelectMcpToolsRequest = {
  serverId: SERVER_ID,
  names: ['read_document', 'search_documents'],
  enabled: false,
}

export const SAMPLE_ASSISTANT_EVENT: AssistantEvent = {
  sequence: 5,
  session: 'session-1',
  chat: 'chat-1',
  turn: 'turn-1',
  payload: { kind: 'textDelta', round: 1, text: 'hello' },
}
