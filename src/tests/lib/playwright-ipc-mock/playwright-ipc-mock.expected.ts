import {
  COPY_TO_HOST_START_JOB_ID,
  DEFAULT_ROW_CEILING,
  FIRST_WINDOW_ROWS,
} from '../../helpers/shared-ipc-fixtures'
import { CUSTOM_COPY_JOB_ID } from './playwright-ipc-mock.fixtures'

export const EXPECTED_USERS_TABLE_ROWS = [
  [1, 'Alice', 'alice@example.com'],
  [2, 'Bob', 'bob@example.com'],
  [3, 'Charlie', 'charlie@example.com'],
]

export const EXPECTED_CUSTOM_COPY_PROGRESS = {
  jobId: CUSTOM_COPY_JOB_ID,
  status: 'completed',
  objectsDone: 2,
  objectsTotal: 2,
}

export const EXPECTED_DEFAULT_COPY_PROGRESS = {
  jobId: COPY_TO_HOST_START_JOB_ID,
  status: 'completed',
  objectsDone: 4,
  objectsTotal: 4,
}

export const EXPECTED_DEFAULT_RESULT_EXPORT_PROGRESS = {
  status: 'completed',
  rowsWritten: 250_000,
  error: null,
}

export const EXPECTED_CUSTOM_RESULT_EXPORT_RUNNING = {
  status: 'running',
  rowsWritten: 7,
}

export const EXPECTED_CUSTOM_RESULT_EXPORT_FAILED = {
  status: 'failed',
  error: 'boom',
}

export const EXPECTED_DESIGNER_PROPERTIES = {
  engine: 'InnoDB',
  charset: 'utf8mb4',
  collation: 'utf8mb4_unicode_ci',
  autoIncrement: 1,
  rowFormat: 'DYNAMIC',
  comment: 'User accounts table',
}

export const EXPECTED_DESIGNER_COLUMN_NAMES = ['id', 'username', 'email', 'status', 'created_at']

export const EXPECTED_DESIGNER_ID_COLUMN = {
  name: 'id',
  type: 'BIGINT',
  typeModifier: 'UNSIGNED',
  isPrimaryKey: true,
  isAutoIncrement: true,
}

export const EXPECTED_DESIGNER_STATUS_COLUMN = {
  name: 'status',
  type: 'VARCHAR',
  defaultValue: { tag: 'LITERAL', value: 'active' },
}

export const EXPECTED_DESIGNER_CREATED_AT_COLUMN = {
  name: 'created_at',
  type: 'DATETIME',
  defaultValue: { tag: 'EXPRESSION', value: 'CURRENT_TIMESTAMP' },
}

export const EXPECTED_DESIGNER_FK_COMPOSITE_FLAGS = [false, true]

export const EXPECTED_UPDATER_DOWNLOAD_EVENTS = [
  { event: 'Started', data: { contentLength: 100 } },
  { event: 'Progress', data: { chunkLength: 50 } },
  { event: 'Progress', data: { chunkLength: 50 } },
  { event: 'Finished' },
]

export const EXPECTED_MULTI_QUERY_RESULTS = [
  {
    queryId: 'mock-multi-q1',
    sourceSql: 'SELECT id, name FROM users',
    columns: [
      { name: 'id', dataType: 'BIGINT' },
      { name: 'name', dataType: 'VARCHAR' },
    ],
    executionTimeMs: 15,
    totalTimeMs: 19,
    totalRows: 2,
    viewRowCount: 2,
    viewVersion: 1,
    truncated: false,
    rowCeiling: DEFAULT_ROW_CEILING,
    appliedRowLimit: null,
    fullExportBlockedReason: null,
    autoLimitApplied: false,
    firstWindow: {
      offset: 0,
      rows: [
        [1, 'Alice'],
        [2, 'Bob'],
      ],
      baseIndices: [0, 1],
    },
    error: null,
    reExecutable: true,
    affectedRows: 0,
  },
  {
    queryId: 'mock-multi-q2',
    sourceSql: 'SELECT product_id, price FROM products',
    columns: [
      { name: 'product_id', dataType: 'INT' },
      { name: 'price', dataType: 'DECIMAL' },
    ],
    executionTimeMs: 8,
    totalTimeMs: 11,
    totalRows: 2,
    viewRowCount: 2,
    viewVersion: 1,
    truncated: false,
    rowCeiling: DEFAULT_ROW_CEILING,
    appliedRowLimit: null,
    fullExportBlockedReason: null,
    autoLimitApplied: false,
    firstWindow: {
      offset: 0,
      rows: [
        [101, '29.99'],
        [102, '49.99'],
      ],
      baseIndices: [0, 1],
    },
    error: null,
    reExecutable: true,
    affectedRows: 0,
  },
  {
    queryId: 'mock-multi-q3',
    sourceSql: "UPDATE users SET status = 'active' WHERE id = 1",
    columns: [],
    executionTimeMs: 3,
    totalTimeMs: 3,
    totalRows: 0,
    viewRowCount: 0,
    viewVersion: 1,
    truncated: false,
    rowCeiling: DEFAULT_ROW_CEILING,
    appliedRowLimit: null,
    fullExportBlockedReason: null,
    autoLimitApplied: false,
    firstWindow: {
      offset: 0,
      rows: [],
      baseIndices: [],
    },
    error: null,
    reExecutable: true,
    affectedRows: 1,
  },
]

export const EXPECTED_CALL_QUERY_RESULTS = [
  {
    queryId: 'mock-call-q1',
    sourceSql: 'CALL sp_get_orders()',
    columns: [
      { name: 'order_id', dataType: 'INT' },
      { name: 'total', dataType: 'DECIMAL' },
    ],
    executionTimeMs: 20,
    totalTimeMs: 26,
    totalRows: 2,
    viewRowCount: 2,
    viewVersion: 1,
    truncated: false,
    rowCeiling: DEFAULT_ROW_CEILING,
    appliedRowLimit: null,
    fullExportBlockedReason: 'call',
    autoLimitApplied: false,
    firstWindow: {
      offset: 0,
      rows: [
        [1, '150.00'],
        [2, '230.50'],
      ],
      baseIndices: [0, 1],
    },
    error: null,
    reExecutable: false,
    affectedRows: 0,
  },
  {
    queryId: 'mock-call-q2',
    sourceSql: 'CALL sp_get_orders()',
    columns: [
      { name: 'summary_key', dataType: 'VARCHAR' },
      { name: 'summary_value', dataType: 'INT' },
    ],
    executionTimeMs: 5,
    totalTimeMs: 7,
    totalRows: 1,
    viewRowCount: 1,
    viewVersion: 1,
    truncated: false,
    rowCeiling: DEFAULT_ROW_CEILING,
    appliedRowLimit: null,
    fullExportBlockedReason: 'call',
    autoLimitApplied: false,
    firstWindow: {
      offset: 0,
      rows: [['total_orders', 42]],
      baseIndices: [0],
    },
    error: null,
    reExecutable: false,
    affectedRows: 0,
  },
]

export const EXPECTED_REEXECUTE_USERS_RESULT = {
  queryId: 'mock-reexec-q1',
  sourceSql: 'SELECT id, name FROM users',
  columns: [
    { name: 'id', dataType: 'BIGINT' },
    { name: 'name', dataType: 'VARCHAR' },
  ],
  executionTimeMs: 10,
  totalTimeMs: 13,
  totalRows: 2,
  viewRowCount: 2,
  viewVersion: 1,
  truncated: false,
  rowCeiling: DEFAULT_ROW_CEILING,
  appliedRowLimit: null,
  fullExportBlockedReason: null,
  autoLimitApplied: false,
  firstWindow: {
    offset: 0,
    rows: [
      [1, 'Alice'],
      [2, 'Bob'],
    ],
    baseIndices: [0, 1],
  },
  error: null,
  reExecutable: true,
  affectedRows: 0,
}

export const EXPECTED_FIRST_WINDOW_BASE_INDICES = Array.from(
  { length: FIRST_WINDOW_ROWS },
  (_, index) => index
)

export const EXPECTED_LARGE_RESULT_FIRST_WINDOW_ROWS = Array.from(
  { length: FIRST_WINDOW_ROWS },
  (_, index) => [
    index + 1,
    `Large user ${String(index + 1).padStart(5, '0')}`,
    index % 3 === 0 ? 'inactive' : 'active',
  ]
)

export const EXPECTED_TAIL_WINDOW_BASE_INDICES = [3, 4]

export const EXPECTED_SORTED_USER_NAMES = [
  'Alex Chen',
  'Elena Vance',
  'Julian Thorne',
  'Marcus Reed',
  'Sarah Kim',
]

export const EXPECTED_FILTERED_USER_COUNTS = { viewRowCount: 3, totalRows: 5 }

export const EXPECTED_REMOVED_ROWS_RESPONSE = { viewVersion: 2, viewRowCount: 3, totalRows: 3 }

export const EXPECTED_TRUNCATED_CALL_RESULT = {
  truncated: true,
  rowCeiling: DEFAULT_ROW_CEILING,
  fullExportBlockedReason: 'call',
  reExecutable: false,
}
