import { TEST_CONNECTION_ID, TEST_DATABASE } from '../../helpers/test-constants'

export const AI_ENDPOINT_KEY = 'ai.endpoint'
export const AI_MODEL_KEY = 'ai.model'
export const AI_TEMPERATURE_KEY = 'ai.temperature'
export const AI_MAX_TOKENS_KEY = 'ai.maxTokens'
export const AI_ENABLE_REASONING_KEY = 'ai.enableReasoning'
export const AI_PREFER_RESPONSES_API_KEY = 'ai.preferResponsesApi'
export const AI_EMBEDDING_MODEL_KEY = 'ai.embeddingModel'
export const AI_HYDE_ENABLED_KEY = 'ai.retrieval.hydeEnabled'
export const AI_EXPANSION_MAX_QUERIES_KEY = 'ai.retrieval.expansionMaxQueries'

export const DEFAULT_AI_ENDPOINT = 'http://localhost:11434/v1'
export const ALT_AI_ENDPOINT = 'http://localhost:8080/v1'
export const PENDING_AI_ENDPOINT = 'http://pending.example/v1'
export const DEFAULT_AI_MODEL = 'llama3'
export const DEFAULT_TEMPERATURE = 0.3
export const DEFAULT_MAX_TOKENS = 2048
export const OVERRIDE_TEMPERATURE = 0.7
export const OVERRIDE_MAX_TOKENS = 4096
export const DEFAULT_SCHEMA_TOKEN_BUDGET = 30000
export const SLOW_SEARCH_DELAY_MS = 50
export const CANCEL_SETTLE_DELAY_MS = 100
export const INDEX_READY_DELAY_MS = 600
export const FIRE_AND_FORGET_DELAY_MS = 10
export const MEDIUM_DDL_LENGTH = 400
export const LARGE_DDL_LENGTH = 50000

export const DEFAULT_AI_SETTINGS: Record<string, string> = {
  [AI_ENDPOINT_KEY]: DEFAULT_AI_ENDPOINT,
  [AI_MODEL_KEY]: DEFAULT_AI_MODEL,
  [AI_TEMPERATURE_KEY]: String(DEFAULT_TEMPERATURE),
  [AI_MAX_TOKENS_KEY]: String(DEFAULT_MAX_TOKENS),
  [AI_ENABLE_REASONING_KEY]: 'true',
  [AI_PREFER_RESPONSES_API_KEY]: 'false',
  [AI_EMBEDDING_MODEL_KEY]: '',
  [AI_HYDE_ENABLED_KEY]: 'true',
  [AI_EXPANSION_MAX_QUERIES_KEY]: '8',
}

export const DEFAULT_QUERY_EXPANSION = {
  text: '{"queries":["search query 1","search query 2","search query 3"],"hypotheticalSql":"SELECT * FROM users","entities":["users","orders"],"joins":["users → orders"],"metrics":["count"]}',
}

export const EXPECTED_DEFAULT_EXPANDED_QUERIES = [
  'Show me all users',
  'search query 1',
  'search query 2',
  'search query 3',
  'SELECT * FROM users',
  'users orders',
  'users → orders',
  'count',
]

export const DEFAULT_SEMANTIC_CHUNKS = [
  {
    chunkId: 1,
    chunkKey: 'testdb.users:table',
    dbName: TEST_DATABASE,
    tableName: 'users',
    chunkType: 'table',
    ddlText: 'CREATE TABLE `testdb`.`users` (`id` INT, `name` VARCHAR(255));',
    refDbName: null,
    refTableName: null,
    score: 0.9,
  },
]

export const ORDERS_SEMANTIC_CHUNK = {
  chunkId: 2,
  chunkKey: 'testdb.orders:table',
  dbName: TEST_DATABASE,
  tableName: 'orders',
  chunkType: 'table',
  ddlText: 'CREATE TABLE `testdb`.`orders` (`id` INT, `user_id` INT);',
  refDbName: null,
  refTableName: null,
  score: 0.91,
}

export const READY_FIXED_INDEX_STATUS = {
  status: 'ready' as const,
  tablesDone: 1,
  tablesTotal: 1,
  lastBuildTimestamp: 1234,
}

export const HEADER_TEST_SEMANTIC_CHUNKS = [
  {
    chunkId: 1,
    chunkKey: 'testdb.users:table',
    dbName: TEST_DATABASE,
    tableName: 'users',
    chunkType: 'table',
    ddlText: 'CREATE TABLE `testdb`.`users` (id INT);',
    refDbName: null,
    refTableName: null,
    score: 0.91,
  },
  {
    chunkId: 2,
    chunkKey: 'testdb.orders_view:view',
    dbName: TEST_DATABASE,
    tableName: 'orders_view',
    chunkType: 'view',
    ddlText: 'CREATE VIEW orders_view AS SELECT 1;',
    refDbName: null,
    refTableName: null,
    score: 0.72,
  },
]

export const SORT_ORDER_SEMANTIC_CHUNKS = [
  {
    chunkId: 3,
    chunkKey: 'db.proc1:procedure',
    dbName: 'db',
    tableName: 'proc1',
    chunkType: 'procedure',
    ddlText: 'PROCEDURE proc1',
    refDbName: null,
    refTableName: null,
    score: 0.95,
  },
  {
    chunkId: 1,
    chunkKey: 'db.users:table',
    dbName: 'db',
    tableName: 'users',
    chunkType: 'table',
    ddlText: 'TABLE users',
    refDbName: null,
    refTableName: null,
    score: 0.7,
  },
  {
    chunkId: 2,
    chunkKey: 'db.vw:view',
    dbName: 'db',
    tableName: 'vw',
    chunkType: 'view',
    ddlText: 'VIEW vw',
    refDbName: null,
    refTableName: null,
    score: 0.99,
  },
]

export const DEDUP_MEMORIES = [
  {
    id: 1,
    scope: 'connection',
    connectionId: TEST_CONNECTION_ID,
    groupId: null,
    content: 'Note 1',
    createdAt: 1000,
    source: 'manual',
  },
  {
    id: 2,
    scope: 'connection',
    connectionId: TEST_CONNECTION_ID,
    groupId: null,
    content: 'Note 2',
    createdAt: 2000,
    source: 'manual',
  },
  {
    id: 3,
    scope: 'connection',
    connectionId: TEST_CONNECTION_ID,
    groupId: null,
    content: 'Note 3',
    createdAt: 3000,
    source: 'manual',
  },
]

export const NOVEL_DEDUP_MEMORY = {
  id: 4,
  scope: 'connection',
  connectionId: TEST_CONNECTION_ID,
  groupId: null,
  content: 'Note 4',
  createdAt: 4000,
  source: 'manual',
}

export const MULTI_SCOPE_MEMORIES = [
  {
    id: 1,
    scope: 'connection',
    connectionId: TEST_CONNECTION_ID,
    groupId: null,
    content: 'Connection note',
    createdAt: 1000,
    source: 'manual',
  },
  {
    id: 2,
    scope: 'global',
    connectionId: null,
    groupId: null,
    content: 'Global note',
    createdAt: 2000,
    source: 'manual',
  },
  {
    id: 3,
    scope: 'group',
    connectionId: null,
    groupId: 'grp-1',
    content: 'Group note',
    createdAt: 3000,
    source: 'manual',
  },
]

export const COMPOSITE_DEDUP_MEMORIES = [
  {
    id: 1,
    scope: 'global',
    connectionId: null,
    groupId: null,
    content: 'Global one',
    createdAt: 1000,
    source: 'manual',
  },
  {
    id: 1,
    scope: 'connection',
    connectionId: TEST_CONNECTION_ID,
    groupId: null,
    content: 'Connection one',
    createdAt: 2000,
    source: 'manual',
  },
]

export const MEMORY_SEARCH_LIMIT = 5
export const DEDUP_MEMORY_IDS = ['connection-1', 'connection-2', 'connection-3']
export const NOVEL_DEDUP_MEMORY_IDS = ['connection-4']

export const ATTACHED_USERS_RANGE = {
  startLineNumber: 1,
  endLineNumber: 1,
  startColumn: 1,
  endColumn: 20,
}

export const ATTACHED_USERS_CONTEXT = {
  sql: 'SELECT * FROM users',
  range: ATTACHED_USERS_RANGE,
}
