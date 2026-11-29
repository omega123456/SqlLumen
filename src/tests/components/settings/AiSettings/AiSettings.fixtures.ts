import type { ConnectionIndexState } from '../../../../stores/schema-index-store'

export const LOCAL_AI_ENDPOINT = 'http://localhost:11434/v1'
export const CHANGED_AI_ENDPOINT = 'http://localhost:9999/v1'
export const EMBED_URL = 'http://embeddings.local:8080/v1'

export const MOCK_MODELS_WITH_CATEGORIES = [
  { id: 'llama3', name: 'llama3:latest', category: 'chat' },
  { id: 'mistral', name: 'mistral:latest', category: 'chat' },
  { id: 'nomic-embed-text', name: 'nomic-embed-text', category: 'embedding' },
]

export const CHAT_ONLY_MODELS = [
  { id: 'llama3', name: 'llama3:latest', category: 'chat' },
  { id: 'mistral', name: 'mistral:latest', category: 'chat' },
]

export const EMBEDDING_ONLY_MODELS = [
  { id: 'nomic-embed-text', name: 'nomic-embed-text', category: 'embedding' },
]

export const UNCATEGORIZED_AND_EMBED_MODELS = [
  { id: 'uncategorized', name: 'Uncategorized Model' },
  { id: 'embed', name: 'Embed Model', category: 'embedding' },
]

export const CHAT_FETCH_MODELS = [
  { id: 'llama3', name: 'llama3:latest', category: 'chat' },
  { id: 'nomic-embed-text', name: 'nomic-embed-text', category: 'embedding' },
]

export const EMBED_FETCH_MODELS = [
  { id: 'bge-large-en', name: 'bge-large-en', category: 'embedding' },
  { id: 'uncategorised-embed', name: 'Uncategorised Embed' },
]

export const REINDEX_CONNECTION_STATES: Record<string, Record<string, ConnectionIndexState>> = {
  buildingDefault: {
    'session-1': {
      status: 'building',
      phase: 'embedding',
      tablesDone: 3,
      tablesTotal: 25,
      lastBuildTimestamp: 0,
    },
  },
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
