import type { ConnectionIndexState } from '../../../../stores/schema-index-store'

export const LOCAL_AI_ENDPOINT = 'http://localhost:11434/v1'
export const CHANGED_AI_ENDPOINT = 'http://localhost:9999/v1'
export const EMBED_URL = 'http://embeddings.local:8080/v1'

export const CONNECTION_PAGE = 'ai-connection'
export const FIELDS = {
  enabled: 'settings-ai-enabled',
  access: 'settings-ai-access',
  timeout: 'settings-ai-read-timeout',
  maxTimeout: 'settings-ai-max-read-timeout',
  steps: 'settings-ai-steps-per-answer',
  reasoning: 'settings-ai-reasoning-level',
  budget: 'settings-ai-reasoning-budget',
  endpoint: 'settings-ai-endpoint',
  model: 'settings-ai-model',
  temperature: 'settings-ai-temperature',
  context: 'settings-ai-context-window',
  embeddingEndpoint: 'settings-ai-embedding-endpoint',
  embeddingModel: 'settings-ai-embedding-model',
  rebuild: 'ai-force-reindex-btn',
}

export const STATUS = {
  off: 'Off · Shows the assistant pane in every connection when turned on.',
  setup: 'Set up needed',
  connect: 'Set up connection',
  choose: 'Choose a chat model',
  ready: 'Ready · llama3 on localhost:11434 · Schema index not built',
  loading: 'Loading models from localhost:11434',
  failed: 'Can’t load models from localhost:11434',
  loadingOption: 'Loading models…',
  refused: 'Connection refused',
  empty: 'No models found at this endpoint.',
  embeddingFailed: 'Embedding endpoint unreachable',
}

export const ENABLED = { 'ai.enabled': 'true' }
export const DISABLED = { 'ai.enabled': 'false' }
export const CHAT_SERVER = { ...ENABLED, 'ai.endpoint': LOCAL_AI_ENDPOINT }
export const EMBEDDING_SERVER = { 'ai.embeddingEndpoint': EMBED_URL }
export const CHAT_SELECTION = { 'ai.model': 'llama3' }
export const EMBEDDING_SELECTION = { 'ai.embeddingModel': 'nomic-embed-text' }
export const BOTH_SELECTIONS = { ...CHAT_SELECTION, ...EMBEDDING_SELECTION }
export const PARAMETERS = { 'ai.temperature': '0.7', 'ai.contextWindow': '65536' }
export const CONNECTION_CHANGES = { ...PARAMETERS, 'ai.endpoint': CHANGED_AI_ENDPOINT }
export const REASONING = { 'ai.reasoningLevel': 'high', 'ai.reasoningBudgetTokens': '8192' }
export const DEFAULTS = {
  temperature: '0.3',
  context: '32768',
  timeout: '1',
  maxTimeout: '5',
  reasoning: 'Medium',
}
export const INVALID_BUDGET = '500'
export const STEP_LIMIT = {
  defaultValue: '25',
  invalidValue: '101',
  validValue: '45',
  error: 'Enter a whole number from 5 to 100.',
}
export const READ_LIMITS = {
  invalidTimeout: '11',
  validTimeout: '10',
  committedTimeout: '3',
  conflictingCap: '2',
}
export const ASK_ACCESS = {
  'ai.assistant.allowSelect': 'true',
  'ai.assistant.requireApproval': 'true',
}
export const AUTO_ACCESS = {
  'ai.assistant.allowSelect': 'true',
  'ai.assistant.requireApproval': 'false',
}
export const ACCESS_REQUESTS = [{ allowSelect: true, requireApproval: false }]
export const ACCESS_LABELS = {
  off: 'No database reads',
  ask: 'Ask before each read',
  auto: 'Read without asking',
}

export const MODEL_RESPONSE = {
  models: [
    { id: 'llama3', name: 'llama3:latest', category: 'chat' },
    { id: 'uncategorized', name: 'Uncategorized Model' },
    { id: 'nomic-embed-text', name: 'nomic-embed-text', category: 'embedding' },
  ],
}
export const EMBEDDING_RESPONSE = {
  models: [
    { id: 'bge-large-en', name: 'bge-large-en', category: 'embedding' },
    { id: 'uncategorised-embed', name: 'Uncategorised Embed' },
    { id: 'chat-only', name: 'Chat only', category: 'chat' },
  ],
}
export const EMPTY_RESPONSE = { models: [] }
export const CHAT_REQUESTS = [{ endpoint: LOCAL_AI_ENDPOINT }]
export const CHANGED_REQUESTS = [...CHAT_REQUESTS, { endpoint: CHANGED_AI_ENDPOINT }]
export const EMBEDDING_REQUESTS = [{ endpoint: EMBED_URL }]
export const BOTH_REQUESTS = [...EMBEDDING_REQUESTS, ...CHAT_REQUESTS]
export const SESSIONS = { 'session-1': 'profile-1', 'session-2': 'profile-2' }
export const REBUILD_CALLS = [['session-1'], ['session-2']]

export const REINDEX_CONNECTION_STATES: Record<string, Record<string, ConnectionIndexState>> = {
  embeddingProgress: {
    'session-1': {
      status: 'building',
      phase: 'embedding',
      tablesDone: 7,
      tablesTotal: 20,
      lastBuildTimestamp: 0,
    },
  },
  loadingSchemaTwoConnections: {
    'session-1': {
      status: 'building',
      phase: 'loading_schema',
      tablesDone: 5,
      tablesTotal: 0,
      lastBuildTimestamp: 0,
    },
    'session-2': {
      status: 'building',
      phase: 'loading_schema',
      tablesDone: 5,
      tablesTotal: 0,
      lastBuildTimestamp: 0,
    },
  },
  finalizingProgress: {
    'session-1': {
      status: 'building',
      phase: 'finalizing',
      tablesDone: 20,
      tablesTotal: 20,
      lastBuildTimestamp: 0,
    },
  },
  readyConnection: {
    'session-1': {
      status: 'ready',
      phase: null,
      tablesDone: 10,
      tablesTotal: 10,
      lastBuildTimestamp: 0,
    },
  },
}

export const REINDEX_PROGRESS = [
  {
    phase: 'schema loading',
    connections: REINDEX_CONNECTION_STATES.loadingSchemaTwoConnections,
    progress: 'Reading schema (5 tables, 2 connections)',
  },
  {
    phase: 'embedding',
    connections: REINDEX_CONNECTION_STATES.embeddingProgress,
    progress: 'Indexing 7/20 tables (1 connection)',
  },
  {
    phase: 'finalization',
    connections: REINDEX_CONNECTION_STATES.finalizingProgress,
    progress: 'Finalizing 20/20 steps (1 connection)',
  },
]
