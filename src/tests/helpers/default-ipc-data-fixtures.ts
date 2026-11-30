import { COPY_TO_HOST_START_JOB_ID } from './shared-ipc-fixtures'

export const DEFAULT_LOG_PAGE = {
  entries: [
    {
      id: 101,
      timestamp: '2026-06-06T12:00:00.000Z',
      level: 'ERROR',
      target: 'sqllumen::tests',
      message: 'Primary log fixture entry',
    },
    {
      id: 102,
      timestamp: '2026-06-06T11:58:30.000Z',
      level: 'INFO',
      target: 'sqllumen::tests',
      message: 'Background refresh fixture entry',
    },
  ],
  total: 2,
  page: 1,
  pageSize: 20,
}

export const MOCK_CONNECTION_PROFILE = {
  id: 'conn-mock-1',
  name: 'Mock Connection',
  host: '127.0.0.1',
  port: 3306,
  username: 'root',
  hasPassword: false,
  defaultDatabase: null,
  sslMode: 'disabled',
  lastConnectedAt: null,
  sslCaPath: null,
  sslCertPath: null,
  sslKeyPath: null,
  color: '#2563eb',
  groupId: null,
  readOnly: false,
  sortOrder: 0,
  connectTimeoutSecs: 10,
  keepaliveIntervalSecs: 60,
  createdAt: '2025-01-01T00:00:00.000Z',
  updatedAt: '2025-01-01T00:00:00.000Z',
}

export const MOCK_CONNECTION_TEST_RESULT = {
  success: true,
  serverVersion: '8.0.33-mock',
  authMethod: 'caching_sha2_password',
  sslStatus: 'Disabled',
  connectionTimeMs: 12,
  errorMessage: null,
}

export const DEFAULT_COPYABLE_OBJECTS = {
  tables: [
    { name: 'users', estimatedRows: 100 },
    { name: 'orders', estimatedRows: 500 },
  ],
  procedures: ['sp_recalc'],
  functions: ['fn_total'],
  triggers: ['trg_audit'],
  events: [],
}

export const COMPLETED_COPY_PROGRESS = {
  jobId: COPY_TO_HOST_START_JOB_ID,
  status: 'completed',
  objectsTotal: 5,
  objectsDone: 5,
  currentObject: null,
  currentObjectType: null,
  rowsTotal: null,
  rowsDone: null,
  errorMessage: null,
  cancelRequested: false,
}

export const EMPTY_HISTORY_PAGE = { entries: [], total: 0, page: 1, pageSize: 50 }

export const DEFAULT_SESSION_SNAPSHOT_SUMMARIES = [
  {
    id: 2,
    createdAt: '2026-06-05T14:32:00.000Z',
    triggerType: 'manual',
    connectionCount: 2,
    tabCount: 5,
    connections: [
      { name: 'ProdDB', tabCount: 3 },
      { name: 'Staging', tabCount: 2 },
    ],
  },
  {
    id: 1,
    createdAt: '2026-06-04T18:11:00.000Z',
    triggerType: 'onClose',
    connectionCount: 1,
    tabCount: 2,
    connections: [{ name: 'ProdDB', tabCount: 2 }],
  },
]
