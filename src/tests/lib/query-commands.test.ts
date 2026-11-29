import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ipc } from '../ipc-mock'
import { makeEditTable, makePrimaryKey, makeTableColumnMeta } from '../helpers/column-meta-fixtures'
import {
  firstWindowFor,
  ID_INT_COLUMNS,
  viewSpec,
  windowedResponse,
} from '../helpers/query-test-utils'
import { TEST_CONNECTION_ID, TEST_TAB_ID } from '../helpers/test-constants'
import {
  executeQuery,
  evictResults,
  fetchSchemaMetadata,
  readFile,
  writeFile,
  selectDatabase,
  setResultView,
  fetchResultWindow,
  removeResultRows,
  analyzeQueryForEdit,
  updateResultCell,
  executeMultiQuery,
  executeCallQuery,
  reexecuteSingleResult,
  touchResults,
} from '../../lib/query-commands'

const QUERY_TAB = { connectionId: TEST_CONNECTION_ID, tabId: TEST_TAB_ID }
const SECOND_ROW_ID = 2
const REMOVED_BASE_INDICES = [1, SECOND_ROW_ID]
const UPDATED_RESULT_INDEX = 3
const SAMPLE_SQL_PATH = '/path/to/file.sql'

const COMMAND_MOCKS = {
  execute_query: vi.fn(() =>
    windowedResponse({ queryId: 'q1', columns: ID_INT_COLUMNS, rows: [[1]] })
  ),
  evict_results: vi.fn(() => null),
  fetch_schema_metadata: vi.fn(() => ({
    databases: ['mydb'],
    tables: {
      mydb: [{ name: 'users', engine: 'InnoDB', charset: 'utf8mb4', rowCount: 10, dataSize: 1024 }],
    },
    columns: { 'mydb.users': ID_INT_COLUMNS },
    routines: {},
  })),
  read_file: vi.fn(() => 'SELECT 1;'),
  write_file: vi.fn(() => null),
  select_database: vi.fn(() => null),
  analyze_query_for_edit: vi.fn(() => [
    makeEditTable({
      database: 'mydb',
      table: 'users',
      columns: [
        makeTableColumnMeta({
          name: 'id',
          dataType: 'INT',
          isNullable: false,
          isPrimaryKey: true,
          isAutoIncrement: true,
        }),
      ],
      primaryKey: makePrimaryKey(['id']),
    }),
  ]),
  update_result_cell: vi.fn(() => null),
  execute_multi_query: vi.fn(() => ({
    results: [
      {
        queryId: 'mq1',
        sourceSql: 'SELECT 1',
        columns: ID_INT_COLUMNS,
        totalRows: 1,
        executionTimeMs: 5,
        affectedRows: 0,
        firstWindow: firstWindowFor([[1]]),
        autoLimitApplied: false,
        error: null,
        reExecutable: true,
      },
    ],
  })),
  execute_call_query: vi.fn(() => ({
    results: [
      {
        queryId: 'cq1',
        sourceSql: 'CALL sp_test()',
        columns: ID_INT_COLUMNS,
        totalRows: 1,
        executionTimeMs: 10,
        affectedRows: 0,
        firstWindow: firstWindowFor([[1]]),
        autoLimitApplied: false,
        error: null,
        reExecutable: false,
      },
    ],
  })),
  reexecute_single_result: vi.fn(() => ({
    queryId: 'rq1',
    sourceSql: 'SELECT 1',
    columns: ID_INT_COLUMNS,
    totalRows: 1,
    executionTimeMs: 3,
    affectedRows: 0,
    firstWindow: firstWindowFor([[1]]),
    autoLimitApplied: false,
    error: null,
    reExecutable: true,
  })),
  touch_results: vi.fn(() => ({ status: 'available' as const })),
}

beforeEach(() => {
  for (const [commandName, mockFn] of Object.entries(COMMAND_MOCKS)) {
    mockFn.mockClear()
    ipc.override(commandName, () => mockFn())
  }
})

describe('query-commands', () => {
  it('executeQuery invokes execute_query command', async () => {
    const result = await executeQuery({ ...QUERY_TAB, sql: 'SELECT 1', rowLimit: 1000 })
    expect(result.queryId).toBe('q1')
    expect(result.columns).toEqual(ID_INT_COLUMNS)
    expect(result.firstWindow.rows).toEqual([[1]])
    expect(result.firstWindow.baseIndices).toEqual([0])
    expect('rows' in result).toBe(false)
  })

  it('executeQuery omits viewSpec by default and sends it when given', async () => {
    await executeQuery({ ...QUERY_TAB, sql: 'SELECT 1', rowLimit: 1000 })
    expect('viewSpec' in ipc.requirePayload<Record<string, unknown>>('execute_query')).toBe(false)

    const spec = viewSpec({ column: 'id', direction: 'desc' })
    await executeQuery({ ...QUERY_TAB, sql: 'SELECT 1', rowLimit: 500, viewSpec: spec })
    expect(ipc.payloadOf<Record<string, unknown>>('execute_query', 1)).toMatchObject({
      rowLimit: 500,
      viewSpec: spec,
    })
  })

  it('evictResults invokes evict_results command', async () => {
    await evictResults(TEST_CONNECTION_ID, TEST_TAB_ID)
    expect(COMMAND_MOCKS.evict_results).toHaveBeenCalled()
  })

  it('fetchSchemaMetadata invokes fetch_schema_metadata command', async () => {
    const result = await fetchSchemaMetadata(TEST_CONNECTION_ID)
    expect(result.databases).toEqual(['mydb'])
    expect(result.tables['mydb']).toEqual([
      { name: 'users', engine: 'InnoDB', charset: 'utf8mb4', rowCount: 10, dataSize: 1024 },
    ])
  })

  it('readFile invokes read_file command', async () => {
    const content = await readFile(SAMPLE_SQL_PATH)
    expect(content).toBe('SELECT 1;')
  })

  it('writeFile invokes write_file command', async () => {
    await writeFile(SAMPLE_SQL_PATH, 'SELECT 1;')
    expect(COMMAND_MOCKS.write_file).toHaveBeenCalled()
  })

  const slot = { ...QUERY_TAB, resultIndex: 1, queryId: 'q1' }

  it('setResultView sends the slot, base view version and spec', async () => {
    const response = {
      viewVersion: 4,
      viewRowCount: 2,
      totalRows: 3,
      firstWindow: { offset: 0, rows: [[SECOND_ROW_ID], [1]], baseIndices: [1, 0] },
    }
    ipc.override('set_result_view', () => response)
    const spec = viewSpec({ column: 'id', direction: 'desc' })
    await expect(setResultView({ ...slot, baseViewVersion: 3, viewSpec: spec })).resolves.toEqual(
      response
    )
    expect(ipc.payloadOf('set_result_view')).toEqual({
      ...slot,
      baseViewVersion: 3,
      viewSpec: spec,
    })
  })

  it('fetchResultWindow sends the slot, view version, offset and limit', async () => {
    await fetchResultWindow({ ...slot, viewVersion: 2, offset: 500, limit: 500 })
    expect(ipc.payloadOf('fetch_result_window')).toEqual({
      ...slot,
      viewVersion: 2,
      offset: 500,
      limit: 500,
    })
  })

  it('removeResultRows sends the base view version and base indices', async () => {
    await removeResultRows({ ...slot, baseViewVersion: 5, baseIndices: REMOVED_BASE_INDICES })
    expect(ipc.payloadOf('remove_result_rows')).toEqual({
      ...slot,
      baseViewVersion: 5,
      baseIndices: REMOVED_BASE_INDICES,
    })
  })

  it('selectDatabase invokes select_database command', async () => {
    await selectDatabase(TEST_CONNECTION_ID, 'analytics_db')
    expect(COMMAND_MOCKS.select_database).toHaveBeenCalled()
  })

  it('analyzeQueryForEdit invokes analyze_query_for_edit command', async () => {
    const result = await analyzeQueryForEdit(TEST_CONNECTION_ID, 'SELECT * FROM users')
    expect(result).toEqual([
      expect.objectContaining({
        database: 'mydb',
        table: 'users',
        primaryKey: makePrimaryKey(['id']),
      }),
    ])
    expect(COMMAND_MOCKS.analyze_query_for_edit).toHaveBeenCalled()
  })

  it('updateResultCell invokes update_result_cell command', async () => {
    await updateResultCell({
      ...QUERY_TAB,
      rowIndex: 0,
      updates: { 1: 'updated value' },
      queryId: 'q-1',
    })
    expect(COMMAND_MOCKS.update_result_cell).toHaveBeenCalled()
    expect(ipc.payloadOf('update_result_cell')).toMatchObject({ rowIndex: 0, queryId: 'q-1' })
  })

  it('executeMultiQuery invokes execute_multi_query command', async () => {
    const result = await executeMultiQuery({
      ...QUERY_TAB,
      statements: ['SELECT 1', 'SELECT 2'],
      rowLimit: 1000,
    })
    expect(result.results).toEqual([
      expect.objectContaining({
        queryId: 'mq1',
        sourceSql: 'SELECT 1',
        reExecutable: true,
      }),
    ])
    expect(COMMAND_MOCKS.execute_multi_query).toHaveBeenCalled()
    expect(ipc.payloadOf('execute_multi_query')).toMatchObject({
      ...QUERY_TAB,
      statements: ['SELECT 1', 'SELECT 2'],
      rowLimit: 1000,
    })
  })

  it('passes rowLimit to executeQuery IPC', async () => {
    await executeQuery({ ...QUERY_TAB, sql: 'SELECT 1', rowLimit: 250 })
    expect(COMMAND_MOCKS.execute_query).toHaveBeenCalled()
    expect(ipc.payloadOf('execute_query')).toMatchObject({
      ...QUERY_TAB,
      sql: 'SELECT 1',
      rowLimit: 250,
    })
  })

  it('executeCallQuery invokes execute_call_query command', async () => {
    const result = await executeCallQuery({ ...QUERY_TAB, sql: 'CALL sp_test()', rowLimit: 1000 })
    expect(result.results).toEqual([
      expect.objectContaining({
        queryId: 'cq1',
        sourceSql: 'CALL sp_test()',
        reExecutable: false,
      }),
    ])
    expect(COMMAND_MOCKS.execute_call_query).toHaveBeenCalled()
    expect(ipc.payloadOf('execute_call_query')).toMatchObject({
      ...QUERY_TAB,
      sql: 'CALL sp_test()',
      rowLimit: 1000,
    })
  })

  it('reexecuteSingleResult invokes reexecute_single_result command', async () => {
    const result = await reexecuteSingleResult({
      ...QUERY_TAB,
      resultIndex: 0,
      sql: 'SELECT 1',
      rowLimit: 1000,
    })
    expect(result.queryId).toBe('rq1')
    expect(result.sourceSql).toBe('SELECT 1')
    expect(result.reExecutable).toBe(true)
    expect(COMMAND_MOCKS.reexecute_single_result).toHaveBeenCalled()
    expect(ipc.payloadOf('reexecute_single_result')).toMatchObject({
      ...QUERY_TAB,
      resultIndex: 0,
      sql: 'SELECT 1',
      rowLimit: 1000,
    })
  })

  it('touchResults invokes touch_results command', async () => {
    const result = await touchResults(TEST_CONNECTION_ID, TEST_TAB_ID)
    expect(result).toEqual({ status: 'available' })
    expect(COMMAND_MOCKS.touch_results).toHaveBeenCalled()
  })

  it('reexecuteSingleResult sends a view spec when given', async () => {
    const spec = viewSpec(null, [{ column: 'id', operator: '==', value: '1' }])
    await reexecuteSingleResult({
      ...QUERY_TAB,
      resultIndex: 0,
      sql: 'SELECT 1',
      rowLimit: 1000,
      viewSpec: spec,
    })
    expect(ipc.payloadOf('reexecute_single_result')).toMatchObject({ viewSpec: spec })
  })

  it('updateResultCell does not include resultIndex when omitted', async () => {
    await updateResultCell({ ...QUERY_TAB, rowIndex: 0, updates: { 1: 'val' }, queryId: 'q-1' })
    const args = ipc.requirePayload<Record<string, unknown>>('update_result_cell')
    expect('resultIndex' in args).toBe(false)
  })

  it('updateResultCell includes resultIndex when provided', async () => {
    await updateResultCell({
      ...QUERY_TAB,
      rowIndex: 0,
      updates: { 1: 'val' },
      queryId: 'q-1',
      resultIndex: UPDATED_RESULT_INDEX,
    })
    expect(ipc.payloadOf<Record<string, unknown>>('update_result_cell')?.resultIndex).toBe(
      UPDATED_RESULT_INDEX
    )
  })
})
