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
