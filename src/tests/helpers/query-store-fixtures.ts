import { beforeEach, afterEach, vi } from 'vitest'
import { overrideIpcCommands, overrideNamedIpcCommands } from '../ipc-mock'
import type { IpcHandler } from '../fixtures'
import {
  DEFAULT_RESULT_STATE,
  activeQuerySurfaceRef,
  useQueryStore,
  type ResultPatch,
  type SingleResultState,
} from '../../stores/query-store'
import { patchedResult } from '../../stores/query-store/query-tab-reducers'
import { mergeViewPatches } from '../../stores/data-view/data-view-reducers'
import type { DataViewPatch } from '../../stores/data-view/data-view-types'
import { useToastStore, _resetToastTimeoutsForTests } from '../../stores/toast-store'
import { useTableDataStore } from '../../stores/table-data-store'
import type {
  BlobEnvelope,
  ColumnMeta,
  PrimaryKeyInfo,
  QueryTableEditInfo,
  TableDataColumnMeta,
} from '../../types/schema'
import { makeEditTable, makePrimaryKey, makeTableColumnMeta } from './column-meta-fixtures'
import { ID_INT_COLUMNS, firstWindowFor, pendingRowsOf, withPendingRows } from './query-test-utils'
import { TEST_CONNECTION_ID, TEST_DATABASE, TEST_TAB_ID } from './test-constants'
import { resetWorkspaceStore } from './workspace-test-utils'

export const overrideNamedCommands = overrideNamedIpcCommands

export const QUERY_STORE_EDIT_COMMANDS = [
  'analyze_query_for_edit',
  'evict_results',
  'execute_query',
  'insert_table_row',
  'set_result_view',
  'update_result_cell',
  'update_table_row',
] as const

function pendingRowsViewPatch(patch: ResultPatch, rows: unknown[][] | undefined): DataViewPatch {
  const view = patch.view ?? {}
  const hasViewRowCount = view.slot?.viewRowCount !== undefined
  if (!rows) return view
  if (hasViewRowCount) return view
  return mergeViewPatches(view, { slot: { viewRowCount: rows.length } })
}

export function resultWith(
  patch: ResultPatch,
  base: SingleResultState = DEFAULT_RESULT_STATE
): SingleResultState {
  const rows = pendingRowsOf(patch)
  const view = pendingRowsViewPatch(patch, rows)
  return withPendingRows(patchedResult(base, { ...patch, view: view }), rows)
}

export function patchResult(tabId: string, patch: ResultPatch) {
  useQueryStore.setState((prev) => {
    const tab = prev.tabs[tabId]
    const existingResult = tab.results[0] ?? DEFAULT_RESULT_STATE
    return {
      tabs: {
        ...prev.tabs,
        [tabId]: {
          ...tab,
          results: [resultWith(patch, existingResult)],
          activeResultIndex: 0,
        },
      },
    }
  })
}

export const mockTableColumns: TableDataColumnMeta[] = [
  makeTableColumnMeta({
    name: 'id',
    dataType: 'INT',
    isNullable: false,
    isPrimaryKey: true,
    isAutoIncrement: true,
  }),
  makeTableColumnMeta({ name: 'name', dataType: 'VARCHAR' }),
  makeTableColumnMeta({ name: 'email', dataType: 'VARCHAR' }),
]

export const mockBlobEnvelope: BlobEnvelope = {
  __sqllumen_blob__: true,
  kind: 'bytes',
  base64: 'U1FMLUx1bWVu',
}

export const mockPrimaryKey: PrimaryKeyInfo = makePrimaryKey(['id'])

export const mockOrderColumns: TableDataColumnMeta[] = [
  makeTableColumnMeta({
    name: 'id',
    dataType: 'INT',
    isNullable: false,
    isPrimaryKey: true,
    isAutoIncrement: true,
  }),
  makeTableColumnMeta({ name: 'user_id', dataType: 'INT', isNullable: false }),
  makeTableColumnMeta({ name: 'total', dataType: 'DECIMAL', isNullable: false }),
]

export const mockOrderPrimaryKey: PrimaryKeyInfo = makePrimaryKey(['id'])

export const mockAnalyzeResult: QueryTableEditInfo[] = [
  makeEditTable({
    database: TEST_DATABASE,
    table: 'users',
    columns: mockTableColumns,
    primaryKey: mockPrimaryKey,
  }),
]

export const mockNaturalKeyColumns: TableDataColumnMeta[] = [
  makeTableColumnMeta({
    name: 'code',
    dataType: 'VARCHAR',
    isNullable: false,
    isPrimaryKey: true,
  }),
  makeTableColumnMeta({ name: 'name', dataType: 'VARCHAR', isNullable: false }),
]

export const mockNaturalPk: PrimaryKeyInfo = makePrimaryKey(['code'], { hasAutoIncrement: false })

export const mockNaturalAnalyzeResult: QueryTableEditInfo[] = [
  makeEditTable({
    database: TEST_DATABASE,
    table: 'projects',
    columns: mockNaturalKeyColumns,
    primaryKey: mockNaturalPk,
  }),
]

export const mockJoinAnalyzeResult: QueryTableEditInfo[] = [
  ...mockAnalyzeResult,
  makeEditTable({
    database: TEST_DATABASE,
    table: 'orders',
    columns: mockOrderColumns,
    primaryKey: mockOrderPrimaryKey,
  }),
]

export const ALICE_BOB_COLUMNS: ColumnMeta[] = [
  { name: 'id', dataType: 'INT' },
  { name: 'name', dataType: 'VARCHAR' },
  { name: 'email', dataType: 'VARCHAR' },
]

export const ALICE_BOB_ROWS: unknown[][] = [
  [1, 'Alice', 'alice@test.com'],
  [2, 'Bob', 'bob@test.com'],
]

export function aliceBobWindow() {
  return firstWindowFor(ALICE_BOB_ROWS.map((row) => [...row]))
}

export interface AliceBobQueryOverrides {
  queryId?: string
  columns?: ColumnMeta[]
  rows?: unknown[][]
  totalRows?: number
  executionTimeMs?: number
  affectedRows?: number
  autoLimitApplied?: boolean
}

export function aliceBobExecuteQueryResult(overrides: AliceBobQueryOverrides = {}) {
  const rows = overrides.rows ?? ALICE_BOB_ROWS.map((row) => [...row])
  return {
    queryId: overrides.queryId ?? 'q-mock',
    columns: overrides.columns ?? ALICE_BOB_COLUMNS,
    totalRows: overrides.totalRows ?? rows.length,
    executionTimeMs: overrides.executionTimeMs ?? 10,
    affectedRows: overrides.affectedRows ?? 0,
    firstWindow: firstWindowFor(rows),
    autoLimitApplied: overrides.autoLimitApplied ?? false,
  }
}

export function aliceBobViewResponse(overrides: { viewVersion?: number; rows?: unknown[][] } = {}) {
  const rows = overrides.rows ?? ALICE_BOB_ROWS.map((row) => [...row])
  return {
    viewVersion: overrides.viewVersion ?? 2,
    viewRowCount: rows.length,
    totalRows: rows.length,
    firstWindow: firstWindowFor(rows),
  }
}

export function flushPendingCallbacks(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

export async function executeAndAnalyze(connId = TEST_CONNECTION_ID, tabId = TEST_TAB_ID) {
  await useQueryStore.getState().executeQuery(connId, tabId, 'SELECT * FROM users')
  await flushPendingCallbacks()
}

export interface BeginEditingFirstRowOptions {
  connectionId?: string
  tabId?: string
  tableName?: string
  columnIndex?: number
  value?: unknown
}

export async function beginEditingFirstRow(
  options: BeginEditingFirstRowOptions = {}
): Promise<void> {
  const connectionId = options.connectionId ?? TEST_CONNECTION_ID
  const tabId = options.tabId ?? TEST_TAB_ID
  const tableName = options.tableName ?? `${TEST_DATABASE}.users`
  await executeAndAnalyze(connectionId, tabId)
  const surface = activeQuerySurfaceRef(tabId)
  await useQueryStore.getState().setEditMode(surface, tableName)
  useQueryStore.getState().startEditingRow(surface, 0)
  if (options.columnIndex !== undefined) {
    useQueryStore.getState().updateCellValue(surface, options.columnIndex, options.value)
  }
}

export const overrideCommands = overrideIpcCommands

export const QUERY_STORE_COMMANDS = [
  'analyze_query_for_edit',
  'cancel_query',
  'evict_results',
  'execute_multi_query',
  'execute_query',
] as const

export const BOOLEAN_ALIAS_COLUMNS = [
  { name: 'is_active', dataType: 'BOOLEAN' },
  { name: 'is_archived', dataType: 'BOOL' },
  { name: 'label', dataType: 'VARCHAR' },
]

export function registerQueryEditStoreSetup() {
  beforeEach(() => {
    useQueryStore.setState({ tabs: {} })
    useToastStore.setState({ toasts: [] })
    _resetToastTimeoutsForTests()

    overrideIpcCommands({
      execute_query: () => aliceBobExecuteQueryResult(),
      analyze_query_for_edit: () => mockAnalyzeResult,
      update_table_row: () => null,
      insert_table_row: () => null,
      update_result_cell: () => null,
      evict_results: () => null,
      set_result_view: () => aliceBobViewResponse(),
    })
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })
}

export function overrideQueryResultCommands(overrides: Record<string, IpcHandler> = {}): void {
  overrideIpcCommands({
    execute_query: () => ({
      queryId: 'q1',
      columns: [],
      totalRows: 0,
      executionTimeMs: 0,
      affectedRows: 0,
      autoLimitApplied: false,
      rows: [],
    }),
    fetch_cached_rows: () => ({ rows: [], columns: [] }),
    evict_results: () => undefined,
    sort_results: () => ({ rows: [] }),
    export_results: () => ({ bytesWritten: 1024, rowsExported: 5 }),
    fetch_table_data: () => ({
      columns: [],
      rows: [],
      currentPage: 1,
      pageSize: 100,
      primaryKey: null,
      executionTimeMs: 0,
    }),
    update_table_row: () => undefined,
    insert_table_row: () => [],
    delete_table_row: () => undefined,
    export_table_data: () => undefined,
    ...overrides,
  })
}

export function registerQueryStoreSetup() {
  beforeEach(() => {
    useQueryStore.setState({ tabs: {} })
    resetWorkspaceStore()
    useTableDataStore.setState({ tabs: {} })
    overrideIpcCommands({
      execute_query: () => ({
        queryId: 'q-mock',
        columns: ID_INT_COLUMNS,
        totalRows: 3,
        executionTimeMs: 10,
        affectedRows: 0,
        firstWindow: firstWindowFor([[1], [2], [3]]),
        autoLimitApplied: false,
      }),
      evict_results: () => null,
    })
  })
}
