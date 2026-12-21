export const STAGING_PROFILE = {
  id: 'conn-playwright-2',
  name: 'Staging MySQL',
  host: '10.0.0.5',
  port: 3307,
  username: 'staging',
  hasPassword: true,
  defaultDatabase: null,
  sslMode: 'disabled',
  lastConnectedAt: null,
  sslCaPath: null,
  sslCertPath: null,
  sslKeyPath: null,
  color: '#d97706',
  groupId: null,
  readOnly: false,
  sortOrder: 1,
  connectTimeoutSecs: 10,
  keepaliveIntervalSecs: 60,
  createdAt: '2025-01-01T00:00:00.000Z',
  updatedAt: '2025-01-01T00:00:00.000Z',
}

export const COPY_TO_HOST_TARGET_CONNECTIONS = [
  {
    id: 'conn-playwright-2',
    name: 'Warehouse Replica',
    host: '10.20.30.40',
    port: 3306,
    username: 'replica_user',
    hasPassword: true,
    defaultDatabase: 'warehouse_db',
    sslMode: 'disabled',
    lastConnectedAt: null,
    sslCaPath: null,
    sslCertPath: null,
    sslKeyPath: null,
    color: '#0f766e',
    groupId: null,
    readOnly: false,
    sortOrder: 1,
    connectTimeoutSecs: 10,
    keepaliveIntervalSecs: 60,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
  },
  {
    id: 'conn-playwright-3',
    name: 'Readonly Archive',
    host: '10.20.30.50',
    port: 3306,
    username: 'archive_user',
    hasPassword: true,
    defaultDatabase: 'archive_db',
    sslMode: 'disabled',
    lastConnectedAt: null,
    sslCaPath: null,
    sslCertPath: null,
    sslKeyPath: null,
    color: '#7c3aed',
    groupId: null,
    readOnly: true,
    sortOrder: 2,
    connectTimeoutSecs: 10,
    keepaliveIntervalSecs: 60,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
  },
]

export const COPY_TO_HOST_PROGRESS_FIXTURE = {
  jobId: 'copy-job-progress',
  status: 'running',
  objectsTotal: 4,
  objectsDone: 2,
  currentObject: 'orders',
  currentObjectType: 'table',
  rowsTotal: 5820,
  rowsDone: 2140,
  errorMessage: null,
  cancelRequested: false,
}

export const SCHEMA_INDEX_BUILDING_SNAPSHOT = {
  status: 'building',
  phase: 'embedding',
  tablesDone: 7,
  tablesTotal: 15,
  lastBuildTimestamp: 0,
}

export const DIFF_ATTACHED_CONTEXT = {
  sql: 'SELECT * FROM users',
  range: {
    startLineNumber: 1,
    endLineNumber: 1,
    startColumn: 1,
    endColumn: 20,
  },
}

export const AI_PANEL_NEW_CHAT = 'New chat'
export const AI_PANEL_ASK_FIRST_OPTION = 'Ask before each read'
export const AI_PANEL_READ_QUESTION = 'Count failures by reason.'

const ACTIVITY_STAGING_CONNECTION = 'conn-staging'

function activityIdentity(connectionId: string, chat: string, call: string) {
  return {
    session: `session-${connectionId}`,
    connectionId: connectionId,
    chat: chat,
    turn: `turn-${call}`,
    call: call,
    poolGeneration: 1,
  }
}

const DELIVERIES_STATEMENT =
  'SELECT reason, COUNT(*) AS failures\nFROM shop.deliveries\nWHERE status = ?\n  AND created_at >= NOW() - INTERVAL 30 DAY\nGROUP BY reason\nORDER BY failures DESC\nLIMIT 50'

function readDetails(target: string, statement: string) {
  return {
    kind: 'query',
    label: 'Read data',
    target: target,
    statement: statement,
    boundValues: [],
    timeLimitSeconds: 60,
  }
}

function activityDirectory(connectionId: string) {
  return [
    {
      session: `session-${connectionId}`,
      info: { connectionId: connectionId, profileId: 'prof-commerce', label: 'Commerce' },
      chats: [
        { chat: 'chat-deliveries', title: 'Why are deliveries failing?', activeTurn: 'turn' },
        { chat: 'chat-revenue', title: 'Monthly revenue by region', activeTurn: 'turn' },
      ],
    },
    {
      session: `session-${ACTIVITY_STAGING_CONNECTION}`,
      info: {
        connectionId: ACTIVITY_STAGING_CONNECTION,
        profileId: 'prof-staging',
        label: 'Staging · reporting',
      },
      chats: [{ chat: 'chat-orphans', title: 'Find orphaned order items', activeTurn: 'turn' }],
    },
  ]
}

export function assistantActivityScenario(connectionId: string, nowMs: number) {
  const approvalIdentity = activityIdentity(connectionId, 'chat-deliveries', 'call-approve')
  const approval = {
    approvalId: 'approval-deliveries',
    fingerprint: 'fp-deliveries',
    request: {
      identity: approvalIdentity,
      target: 'shop.deliveries',
      statement: DELIVERIES_STATEMENT,
      boundValues: [{ typeName: 'VARCHAR', value: 'failed' }],
      limits: '1000 rows · 64 KiB · 1 min',
      extension: null,
    },
  }
  return {
    approvals: { [approval.approvalId]: approval },
    operations: {
      'op-approve': {
        operationId: 'op-approve',
        identity: approvalIdentity,
        details: readDetails('shop.deliveries', DELIVERIES_STATEMENT),
        state: { state: 'awaitingApproval' },
      },
      'op-revenue': {
        operationId: 'op-revenue',
        identity: activityIdentity(connectionId, 'chat-revenue', 'call-revenue'),
        details: readDetails(
          'shop.orders',
          "SELECT r.name AS region,\n       DATE_FORMAT(o.placed_at, '%Y-%m') AS month,\n       SUM(o.total) AS revenue\nFROM shop.orders o\nJOIN shop.regions r ON r.id = o.region_id\nGROUP BY region, month"
        ),
        state: { state: 'running' },
      },
      'op-orphans': {
        operationId: 'op-orphans',
        identity: activityIdentity(ACTIVITY_STAGING_CONNECTION, 'chat-orphans', 'call-orphans'),
        details: readDetails(
          'reporting.order_items',
          'SELECT oi.id, oi.order_id\nFROM reporting.order_items oi\nLEFT JOIN reporting.orders o ON o.id = oi.order_id\nWHERE o.id IS NULL'
        ),
        state: { state: 'running' },
      },
      'op-sessions': {
        operationId: 'op-sessions',
        identity: activityIdentity(ACTIVITY_STAGING_CONNECTION, 'chat-orphans', 'call-sessions'),
        details: readDetails(
          'reporting.sessions',
          'SELECT COUNT(*) FROM reporting.sessions WHERE ended_at IS NULL'
        ),
        state: { state: 'queued', position: 1 },
      },
    },
    directory: activityDirectory(connectionId),
    operationsSince: {
      'op-approve': { state: 'awaitingApproval', since: nowMs - 4_000 },
      'op-revenue': { state: 'running', since: nowMs - 23_000 },
      'op-orphans': { state: 'running', since: nowMs - 49_000 },
      'op-sessions': { state: 'queued', since: nowMs - 5_000 },
    },
  }
}
